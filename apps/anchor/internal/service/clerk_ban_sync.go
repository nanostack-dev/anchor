package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"time"

	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/nanostack-dev/pgkit/pglock"
	"github.com/nanostack-dev/pgkit/queue"

	domainintegration "anchor/internal/domain/integration"
	"anchor/internal/domain/product/user"
	"anchor/internal/events"
	"anchor/internal/integration/provider"
	"anchor/internal/integration/provider/clerk"
	"anchor/internal/repository"
)

const (
	// ClerkBanSyncQueueName is the queue of the clerk_ban_sync job, which
	// keeps a product user's Clerk ban in step with its Anchor status.
	ClerkBanSyncQueueName = "clerk-ban-sync"
	// clerkBanSyncRetryBudget is how long a transient Clerk failure is
	// retried before the job gives up with an error audit entry.
	clerkBanSyncRetryBudget = 24 * time.Hour
	// clerkBanSyncMaxAttempts outlasts the retry budget: the integration
	// worker backs off from 1 s to at most 5 min, so about 300 attempts fill
	// a day. The budget, not this cap, ends the retries.
	clerkBanSyncMaxAttempts = 400
	clerkBanSyncLockPrefix  = "clerk-ban-sync:"
	// clerkBanSyncDuplicateScan bounds the pending copies one run removes.
	clerkBanSyncDuplicateScan = 100
	// clerkBanSyncAuditAction marks every audit entry of the job.
	clerkBanSyncAuditAction = domainintegration.AuditActionBanSync
)

// errClerkBanSyncBusy retries a run that found another run of the same user
// holding the lock: the other run may have read a status that has changed
// since, so this one must still run.
var errClerkBanSyncBusy = errors.New("another clerk ban sync of this product user is running")

// clerkBanSyncPayload names the product user only: the job reads the current
// status when it runs, so a quick suspend then reactivate ends unbanned
// whatever the order of the attempts.
type clerkBanSyncPayload struct {
	ProductID     string    `json:"product_id"`
	ProductUserID string    `json:"product_user_id"`
	EnqueuedAt    time.Time `json:"enqueued_at"`
}

// EnqueueClerkBanSync queues the clerk_ban_sync job of a product user inside
// tx, the transaction that changes its status, so the job exists exactly when
// the change commits.
func EnqueueClerkBanSync(
	ctx context.Context,
	tx *sql.Tx,
	queueClient *queue.Client,
	productID, productUserID string,
) error {
	payload, err := json.Marshal(clerkBanSyncPayload{
		ProductID: productID, ProductUserID: productUserID, EnqueuedAt: time.Now().UTC(),
	})
	if err != nil {
		return err
	}
	_, err = queueClient.EnqueueTx(ctx, tx, queue.EnqueueParams{
		QueueName:   ClerkBanSyncQueueName,
		Payload:     payload,
		MaxAttempts: clerkBanSyncMaxAttempts,
	})
	return err
}

// ClerkBanSync runs the clerk_ban_sync job: it bans a suspended product user in
// the product's Clerk instance and lifts the ban of any other, so Clerk's ban
// converges to Anchor's status (design I7). A product without a Clerk
// integration or API key, or a user without an external ID, has nothing to
// sync.
type ClerkBanSync struct {
	productUsers repository.ProductUserRepository
	instances    repository.IntegrationInstanceRepository
	auditLogs    repository.IntegrationAuditLogRepository
	clerk        clerkBanner
	lock         *pglock.Client
	queue        *queue.Client
	now          func() time.Time
	logger       *slog.Logger
}

// clerkBanner is the part of the Clerk provider the job calls.
type clerkBanner interface {
	SetBanned(ctx context.Context, configJSON []byte, externalID string, banned bool) error
}

// NewClerkBanSync takes the Clerk provider from the registry, where the Clerk
// module contributes it.
func NewClerkBanSync(
	productUsers repository.ProductUserRepository,
	instances repository.IntegrationInstanceRepository,
	auditLogs repository.IntegrationAuditLogRepository,
	registry *provider.Registry,
	lock *pglock.Client,
	queueClient *queue.Client,
	logger *slog.Logger,
) (*ClerkBanSync, error) {
	registered, err := registry.GetProvider(string(domainintegration.ProviderTypeClerk))
	if err != nil {
		return nil, fmt.Errorf("clerk ban sync: %w", err)
	}
	banner, ok := registered.(clerkBanner)
	if !ok {
		return nil, fmt.Errorf("clerk ban sync: the %T provider cannot ban users", registered)
	}
	return &ClerkBanSync{
		productUsers: productUsers,
		instances:    instances,
		auditLogs:    auditLogs,
		clerk:        banner,
		lock:         lock,
		queue:        queueClient,
		now:          time.Now,
		logger:       logger.With(slog.String("component", "clerk_ban_sync")),
	}, nil
}

// ProcessQueueJob runs one attempt. A nil return completes the job; an error
// retries it with the worker's backoff.
func (s *ClerkBanSync) ProcessQueueJob(ctx context.Context, job queue.Job) error {
	var payload clerkBanSyncPayload
	if err := json.Unmarshal(job.Payload, &payload); err != nil {
		s.logger.ErrorContext(ctx, "clerk ban sync job has an unreadable payload, dropped",
			slog.Int64("job_id", job.ID), log.Err(err))
		return nil
	}
	logger := s.logger.With(
		slog.String("product_id", payload.ProductID),
		slog.String("product_user_id", payload.ProductUserID),
		slog.Int64("job_id", job.ID),
	)
	key := clerkBanSyncLockPrefix + payload.ProductID + ":" + payload.ProductUserID
	var runErr error
	acquired, err := s.lock.TryWithLock(ctx, key, func(lockCtx context.Context, _ *sql.Tx) error {
		s.collapseDuplicates(lockCtx, job, payload, logger)
		runErr = s.sync(lockCtx, job, payload, logger)
		return nil
	})
	if err != nil {
		return fmt.Errorf("clerk ban sync lock: %w", err)
	}
	if !acquired {
		return errClerkBanSyncBusy
	}
	return runErr
}

// collapseDuplicates deletes the other pending copies of the user's job
// (ADR-0020). Each was queued by a status change that committed before this
// run reads the status, so this run covers it; a copy queued later survives.
func (s *ClerkBanSync) collapseDuplicates(
	ctx context.Context, job queue.Job, payload clerkBanSyncPayload, logger *slog.Logger,
) {
	pending, err := s.queue.ListJobs(ctx, queue.ListJobsParams{
		QueueName: ClerkBanSyncQueueName,
		Status:    queue.StatusPending,
		Search:    payload.ProductUserID,
		Limit:     clerkBanSyncDuplicateScan,
	})
	if err != nil {
		logger.WarnContext(ctx, "clerk ban sync could not list duplicate jobs", log.Err(err))
		return
	}
	for _, other := range pending {
		var otherPayload clerkBanSyncPayload
		if other.ID == job.ID || json.Unmarshal(other.Payload, &otherPayload) != nil ||
			otherPayload.ProductID != payload.ProductID || otherPayload.ProductUserID != payload.ProductUserID {
			continue
		}
		delErr := s.queue.DeleteJob(ctx, other.ID)
		if delErr != nil && !errors.Is(delErr, queue.ErrJobNotFound) && !errors.Is(delErr, queue.ErrJobBusy) {
			logger.WarnContext(ctx, "clerk ban sync could not delete a duplicate job",
				slog.Int64("duplicate_job_id", other.ID), log.Err(delErr))
		}
	}
}

func (s *ClerkBanSync) sync(
	ctx context.Context,
	job queue.Job,
	payload clerkBanSyncPayload,
	logger *slog.Logger,
) error {
	found, err := s.productUsers.FindByProductIDAndID(ctx, payload.ProductID, payload.ProductUserID)
	if err != nil {
		return err
	}
	productUser, exists := found.Get()
	if !exists || productUser.ExternalID == nil || *productUser.ExternalID == "" {
		logger.DebugContext(ctx, "clerk ban sync has no Clerk user to sync")
		return nil
	}
	instanceFound, err := s.instances.FindByProductAndProviderInternal(
		ctx, payload.ProductID, string(domainintegration.ProviderTypeClerk))
	if err != nil {
		return err
	}
	instance, hasClerk := instanceFound.Get()
	if !hasClerk {
		logger.DebugContext(ctx, "clerk ban sync: the product has no Clerk integration")
		return nil
	}

	banned := productUser.Status == user.ProductUserStatusSuspended
	syncErr := s.clerk.SetBanned(ctx, instance.ConfigJSON, *productUser.ExternalID, banned)
	audit := domainintegration.AuditLog{
		IntegrationInstanceID: instance.ID,
		Action:                clerkBanSyncAuditAction,
		MetadataJSON: provider.MustMarshalJSON(map[string]any{
			events.FieldProductUserID: productUser.ID,
			events.FieldExternalID:    *productUser.ExternalID,
			"banned":                  banned,
			"attempt":                 job.Attempts,
		}),
	}
	var rejected *clerk.BanRejectedError
	switch {
	case syncErr == nil:
		audit.Severity = domainintegration.AuditSeveritySuccess
		audit.Message = banMessage(banned, "Banned the user in Clerk", "Lifted the user's ban in Clerk")
	case errors.Is(syncErr, clerk.ErrBanNotConfigured):
		logger.DebugContext(ctx, "clerk ban sync: the Clerk integration has no API key")
		return nil
	case errors.Is(syncErr, clerk.ErrBanUserNotFound):
		audit.Severity = domainintegration.AuditSeverityWarning
		audit.Message = "Clerk has no user with this ID; the ban was not changed"
	case errors.Is(syncErr, clerk.ErrBanNotInPlan):
		// The Product's configuration, not a failed job: Anchor still refuses a
		// suspended user, who can only keep signing in to Clerk itself.
		logger.WarnContext(ctx, "clerk ban sync: the product's Clerk plan has no user bans",
			log.Err(syncErr), slog.Bool("banned", banned))
		audit.Severity = domainintegration.AuditSeverityWarning
		audit.Message = "The Clerk plan does not include user bans; the ban was not changed in Clerk"
	case errors.As(syncErr, &rejected):
		audit.Severity = domainintegration.AuditSeverityError
		audit.Message = "Clerk refused the ban change: " + strconv.Itoa(rejected.StatusCode)
	case s.retryBudgetLeft(job, payload):
		logger.WarnContext(ctx, "clerk ban sync failed, retrying", log.Err(syncErr), slog.Bool("banned", banned))
		return fmt.Errorf("clerk ban sync: %w", syncErr)
	default:
		audit.Severity = domainintegration.AuditSeverityError
		audit.Message = "Clerk kept failing for a day; the ban is not in step with Anchor"
	}
	if audit.Severity == domainintegration.AuditSeverityError {
		logger.ErrorContext(ctx, "clerk ban sync gave up", log.Err(syncErr), slog.Bool("banned", banned))
	}
	// Written outside any transaction: no failed write precedes it.
	provider.WriteAuditLog(ctx, logger, s.auditLogs, audit)
	return nil
}

// retryBudgetLeft reports whether a transient failure may still retry: within
// a day of the enqueue and before the last attempt.
func (s *ClerkBanSync) retryBudgetLeft(job queue.Job, payload clerkBanSyncPayload) bool {
	enqueuedAt := payload.EnqueuedAt
	if enqueuedAt.IsZero() {
		enqueuedAt = job.CreatedAt
	}
	return s.now().Sub(enqueuedAt) < clerkBanSyncRetryBudget && job.Attempts < job.MaxAttempts
}

func banMessage(banned bool, ban, unban string) string {
	if banned {
		return ban
	}
	return unban
}
