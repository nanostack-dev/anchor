package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"anchor/internal/domain/integration"
	"anchor/internal/integration/provider"
	clerkprovider "anchor/internal/integration/provider/clerk"
	"anchor/internal/repository"
	serviceconfig "anchor/internal/service/config"

	"github.com/nanostack-dev/nanostack-framework/core/log"
	"github.com/nanostack-dev/nanostack-framework/db/search"
	"github.com/nanostack-dev/nanostack-framework/pkg/validate"
	"github.com/nanostack-dev/pgkit/pglock"
	"github.com/nanostack-dev/pgkit/queue"

	"github.com/nanostack-dev/nanostack-framework/pkg/db/transactor"
	"github.com/nanostack-dev/nanostack-framework/pkg/fault"
	"github.com/nanostack-dev/nanostack-framework/pkg/functional"
	"github.com/nanostack-dev/nanostack-framework/pkg/ids"
)

const (
	entityTypeUnknown      = "unknown"
	auditFieldEventID      = "event_id"
	auditFieldEventType    = "event_type"
	auditFieldProductID    = "product_id"
	auditFieldProviderType = "provider_type"
	auditFieldQueueAttempt = "queue_attempt"
	auditFieldQueueMax     = "queue_max_attempts"
	auditFieldStatus       = "status"
)

type integrationQueuePayload struct {
	EventID string `json:"event_id"`
}

// integrationReconcileQueuePayload is the payload for a per-instance reconcile job.
// When IntegrationInstanceID is empty the job is a scheduler that enqueues per-instance jobs.
type integrationReconcileQueuePayload struct {
	IntegrationInstanceID string `json:"integration_instance_id,omitempty"`
	IsScheduler           bool   `json:"is_scheduler,omitempty"`
}

const (
	integrationReconcileCommandBatchSize  = 200
	integrationVerificationTimeout        = 30 * time.Second
	integrationVerificationPersistTimeout = 5 * time.Second
)

type verificationRun struct {
	cancel context.CancelFunc
}

// IntegrationService manages integration instances and processes inbound webhooks.
type IntegrationService interface {
	CreateInstance(
		ctx context.Context,
		input integration.CreateInstanceInput,
	) (integration.Instance, error)
	GetInstance(
		ctx context.Context,
		input integration.GetInstanceInput,
	) (*integration.Instance, error)
	UpdateInstance(
		ctx context.Context,
		input integration.UpdateInstanceInput,
	) (integration.Instance, error)
	DeleteInstance(
		ctx context.Context,
		input integration.DeleteInstanceInput,
	) error
	ListInstances(
		ctx context.Context,
		input integration.ListInstancesInput,
	) ([]integration.Instance, error)
	SearchAuditLogs(
		ctx context.Context, q repository.IntegrationAuditLogSearch,
	) (search.Result[integration.AuditLog], error)

	// IngestWebhook validates the webhook, persists the event as PENDING,
	// and returns immediately. Processing happens asynchronously.
	IngestWebhook(
		ctx context.Context,
		input integration.IngestWebhookInput,
	) (integration.Event, error)

	// ProcessQueueJob processes a claimed pgkit queue job.
	ProcessQueueJob(ctx context.Context, job queue.Job) error

	// ProcessReconcileQueueJob processes a reconciliation queue job. When the job
	// payload has IsScheduler=true it performs a full scheduler across all Clerk instances;
	// otherwise it reconciles a single instance identified by IntegrationInstanceID.
	ProcessReconcileQueueJob(ctx context.Context, job queue.Job) error

	// SweepStrandedEvents marks FAILED the webhook events whose queue job
	// ended without settling them, and returns how many it marked.
	SweepStrandedEvents(ctx context.Context) (int, error)
}

var (
	ErrIntegrationInstanceNotFound = fault.NotFound(
		"INTEGRATION_INSTANCE_NOT_FOUND",
		"Integration instance not found",
	)
	ErrIntegrationInstanceAlreadyExists = fault.Conflict(
		"INTEGRATION_INSTANCE_ALREADY_EXISTS",
		"An integration instance for this provider already exists on this product",
	)
	ErrIntegrationProviderNotWebhookIngestor = fault.NotFound(
		"INTEGRATION_PROVIDER_NOT_WEBHOOK_INGESTOR",
		"The specified integration provider does not accept inbound webhooks",
	)
	ErrIntegrationWebhookValidationFailed = fault.Unauthorized(
		"INTEGRATION_WEBHOOK_VALIDATION_FAILED",
		"Webhook signature validation failed",
	)
	ErrIntegrationInstanceDisabled = fault.Conflict(
		"INTEGRATION_INSTANCE_DISABLED",
		"The integration instance is disabled",
	)
	ErrIntegrationInstanceConfiguring = fault.Conflict(
		"INTEGRATION_INSTANCE_CONFIGURING",
		"The integration instance is still configuring",
	)
	ErrIntegrationInstanceUnhealthy = fault.Conflict(
		"INTEGRATION_INSTANCE_UNHEALTHY",
		"The integration instance is not ready to process webhook events",
	)
	ErrIntegrationWebhookSecretRequired = fault.BadRequest(
		"INTEGRATION_WEBHOOK_SECRET_REQUIRED",
		"Webhook secret is required when integration instance is active",
	)
	ErrIntegrationWebhookSecretUnsupported = fault.BadRequest(
		"INTEGRATION_WEBHOOK_SECRET_UNSUPPORTED",
		"Webhook secret is not supported for this integration provider",
	)
	ErrIntegrationWebhookEventIDMissing = fault.BadRequest(
		"INTEGRATION_WEBHOOK_EVENT_ID_MISSING",
		"Webhook event id header is required",
	)
)

type integrationService struct {
	instanceRepo              repository.IntegrationInstanceRepository
	eventRepo                 repository.IntegrationEventRepository
	auditLogRepo              repository.IntegrationAuditLogRepository
	registry                  *provider.Registry
	queue                     *queue.Client
	lock                      *pglock.Client
	db                        *sql.DB
	transactor                transactor.Transactor
	logger                    *slog.Logger
	reconcileScheduleInterval time.Duration
	verificationMu            sync.Mutex
	verificationRuns          map[string]*verificationRun
}

func NewIntegrationService(
	instanceRepo repository.IntegrationInstanceRepository,
	eventRepo repository.IntegrationEventRepository,
	auditLogRepo repository.IntegrationAuditLogRepository,
	registry *provider.Registry,
	queueClient *queue.Client,
	lock *pglock.Client,
	db *sql.DB,
	transactor transactor.Transactor,
	logger *slog.Logger,
	coreCfg *serviceconfig.CoreConfig,
) IntegrationService {
	return &integrationService{
		instanceRepo:              instanceRepo,
		eventRepo:                 eventRepo,
		auditLogRepo:              auditLogRepo,
		registry:                  registry,
		queue:                     queueClient,
		lock:                      lock,
		db:                        db,
		transactor:                transactor,
		reconcileScheduleInterval: parseScheduleInterval(logger, coreCfg),
		verificationRuns:          map[string]*verificationRun{},
		logger:                    logger.With(slog.String("component", "integration_service")),
	}
}

// ---------------------------------------------------------------------------
// Instance CRUD
// ---------------------------------------------------------------------------

func (s *integrationService) CreateInstance(
	ctx context.Context,
	input integration.CreateInstanceInput,
) (integration.Instance, error) {
	logger := s.logger.With(slog.String("operation", "CreateInstance"))

	if valErr := validate.ValidateStruct(input); valErr != nil {
		return integration.Instance{}, valErr
	}

	prov, provErr := s.registry.GetProvider(string(input.ProviderType))
	if provErr != nil {
		logger.WarnContext(ctx, "provider not registered",
			slog.String(fieldProviderTypeKey, string(input.ProviderType)),
		)
		return integration.Instance{}, fmt.Errorf("create instance: %w", provErr)
	}

	// Validate config if supplied.
	configJSON := input.ConfigJSON
	if configJSON == nil {
		configJSON = json.RawMessage("{}")
	}
	normalizedConfig, prepErr := s.prepareConfigForStorage(ctx, prov, configJSON)
	if prepErr != nil {
		return integration.Instance{}, newInvalidConfigError(prepErr)
	}
	configJSON = normalizedConfig
	if cfgErr := prov.ValidateConfig(ctx, configJSON); cfgErr != nil {
		return integration.Instance{}, newInvalidConfigError(cfgErr)
	}

	var created integration.Instance
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		var createErr error
		created, createErr = s.createInstanceTx(txCtx, logger, input, prov, configJSON)
		return createErr
	})
	if err != nil {
		return integration.Instance{}, err
	}

	// If a Clerk API key was provided, check whether we need to start the scheduler.
	// This runs after the transaction commits so that the new instance is visible
	// to the count query inside maybeStartReconcileScheduler.
	if hasClerkAPIKey(created.ConfigJSON) && created.ProviderType == integration.ProviderTypeClerk {
		s.maybeStartReconcileScheduler(ctx, logger)
	}

	// For providers that support active connection verification (e.g. SMTP), probe the
	// endpoint asynchronously so the HTTP response isn't blocked on network I/O.
	s.startVerifyAndActivate(logger, created, prov)

	return created, nil
}

func (s *integrationService) createInstanceTx(
	ctx context.Context,
	logger *slog.Logger,
	input integration.CreateInstanceInput,
	prov provider.Provider,
	configJSON json.RawMessage,
) (integration.Instance, error) {
	// Check for duplicate (product + provider uniqueness).
	existing, findErr := s.instanceRepo.FindByProductAndProvider(
		ctx,
		input.TenantID,
		input.ProductID,
		string(input.ProviderType),
	)
	if findErr != nil {
		logger.ErrorContext(ctx, "failed to check for existing instance", log.Err(findErr))
		return integration.Instance{}, findErr
	}
	if existing.IsPresent() {
		return integration.Instance{},
			ErrIntegrationInstanceAlreadyExists
	}

	now := time.Now()
	defaultReason := integration.DefaultConfiguringReason
	instance := integration.Instance{
		PlatformTenantID: input.TenantID,
		ProductID:        input.ProductID,
		ProviderType:     input.ProviderType,
		ConfigJSON:       configJSON,
		ConfigVersion:    prov.LatestConfigVersion(),
		IsEnabled:        true,
		LastError:        &defaultReason,
		Status:           integration.StatusConfiguring,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	instance.GenerateID()

	created, createErr := s.instanceRepo.Create(ctx, instance)
	if errors.Is(createErr, repository.ErrIntegrationInstanceExists) {
		return integration.Instance{}, ErrIntegrationInstanceAlreadyExists
	}
	if createErr != nil {
		logger.ErrorContext(ctx, "failed to create integration instance", log.Err(createErr))
		return integration.Instance{}, createErr
	}

	hasKey := hasClerkAPIKey(created.ConfigJSON)

	if enqueueErr := s.enqueueReconcileJobIfRequired(
		ctx, logger, created, hasKey, transactor.CurrentTx(ctx),
	); enqueueErr != nil {
		return integration.Instance{}, enqueueErr
	}

	logger.InfoContext(ctx, "integration instance created",
		slog.String("instance_id", created.ID),
		slog.String(fieldProductIDKey, input.ProductID),
		slog.String(fieldProviderTypeKey, string(input.ProviderType)),
	)

	s.writeAuditLog(ctx, logger, integration.AuditLog{
		IntegrationInstanceID: created.ID,
		Action:                integration.AuditActionIntegrationCreated,
		Severity:              integration.AuditSeveritySuccess,
		Message:               "Integration instance created",
		MetadataJSON: provider.MustMarshalJSON(map[string]any{
			fieldProductIDKey:    created.ProductID,
			fieldProviderTypeKey: string(created.ProviderType),
			fieldStatusKey:       string(created.Status),
		}),
	})

	return created, nil
}

func (s *integrationService) GetInstance(
	ctx context.Context,
	input integration.GetInstanceInput,
) (*integration.Instance, error) {
	logger := s.logger.With(slog.String("operation", "GetInstance"))

	if valErr := validate.ValidateStruct(input); valErr != nil {
		return nil, valErr
	}

	found, findErr := s.instanceRepo.FindByID(
		ctx, input.TenantID, input.ID,
	)
	if findErr != nil {
		logger.ErrorContext(ctx, "failed to find instance", log.Err(findErr), slog.String("instance_id", input.ID))
		return nil, findErr
	}
	if found.IsAbsent() || found.Value().ProductID != input.ProductID {
		return nil, ErrIntegrationInstanceNotFound
	}

	instance := found.Value()
	return &instance, nil
}

func (s *integrationService) UpdateInstance(
	ctx context.Context,
	input integration.UpdateInstanceInput,
) (integration.Instance, error) {
	logger := s.logger.With(slog.String("operation", "UpdateInstance"))

	if valErr := validate.ValidateStruct(input); valErr != nil {
		return integration.Instance{}, valErr
	}

	var hadClerkAPIKey bool
	var hasClerkAPIKeyNow bool
	var needsVerify bool

	var updated integration.Instance
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		found, findErr := s.instanceRepo.FindByID(
			txCtx, input.TenantID, input.ID,
		)
		if findErr != nil {
			logger.ErrorContext(txCtx, "failed to find instance for update",
				log.Err(findErr),
				slog.String("instance_id", input.ID),
			)
			return findErr
		}
		if found.IsAbsent() || found.Value().ProductID != input.ProductID {
			return ErrIntegrationInstanceNotFound
		}
		existingValue := found.Value()
		existing := &existingValue

		prov, provErr := s.registry.GetProvider(string(existing.ProviderType))
		if provErr != nil {
			return fmt.Errorf("update instance: %w", provErr)
		}

		hadClerkAPIKey = hasClerkAPIKey(existing.ConfigJSON)

		var applyErr error
		needsVerify, applyErr = s.applyInstanceUpdates(txCtx, existing, input, prov)
		if applyErr != nil {
			return applyErr
		}

		result, updateErr := s.instanceRepo.Update(
			txCtx, input.TenantID, *existing,
		)
		if updateErr != nil {
			logger.ErrorContext(txCtx, "failed to update instance",
				log.Err(updateErr),
				slog.String("instance_id", input.ID),
			)
			return updateErr
		}

		hasClerkAPIKeyNow = hasClerkAPIKey(result.ConfigJSON)
		// Trigger reconcile when a key is added, removed, OR changed (rotation).
		// When configJSON is provided and a key is present we always reconcile;
		// when the key is absent we only reconcile if it was previously present
		// (to clean up / mark as unconfigured).
		shouldTriggerReconcile := input.ConfigJSON != nil && (hasClerkAPIKeyNow || hadClerkAPIKey)

		if enqueueErr := s.enqueueReconcileJobIfRequired(
			txCtx,
			logger,
			result,
			shouldTriggerReconcile,
			transactor.CurrentTx(txCtx),
		); enqueueErr != nil {
			return enqueueErr
		}

		logger.InfoContext(txCtx, "integration instance updated", slog.String("instance_id", result.ID))

		s.writeAuditLog(
			txCtx,
			logger,
			integration.AuditLog{
				IntegrationInstanceID: result.ID,
				Action:                integration.AuditActionConfigUpdated,
				Severity:              integration.AuditSeverityInfo,
				Message:               "Integration configuration updated",
				MetadataJSON: provider.MustMarshalJSON(
					map[string]any{
						fieldStatusKey:   string(result.Status),
						"config_version": result.ConfigVersion,
					},
				),
			},
		)

		updated = result
		return nil
	})
	if err != nil {
		return integration.Instance{}, err
	}

	// Scheduler lifecycle management — runs after the transaction commits so the
	// updated state is visible to the count query.
	s.manageReconcileSchedulerOnUpdate(ctx, logger, updated, hadClerkAPIKey, hasClerkAPIKeyNow, input.ConfigJSON)

	// Re-verify connection when config changes, when a connection-verified
	// integration is re-enabled from a non-active state, or whenever an update
	// wrote a new updated_at while the instance is still enabled and CONFIGURING
	// (so a no-op update cannot strand an in-flight verification whose
	// updated_at guard no longer matches). Disabling cancels any in-flight run.
	if needsVerify || (updated.IsEnabled && updated.Status == integration.StatusConfiguring) {
		prov, provErr := s.registry.GetProvider(string(updated.ProviderType))
		if provErr == nil {
			s.startVerifyAndActivate(logger, updated, prov)
		}
	} else if !updated.IsEnabled {
		s.cancelVerificationRun(updated.ID)
	}

	return updated, nil
}

// manageReconcileSchedulerOnUpdate starts or cancels the reconcile scheduler when an instance's
// Clerk API key changes. Must be called after the update transaction commits.
func (s *integrationService) manageReconcileSchedulerOnUpdate(
	ctx context.Context,
	logger *slog.Logger,
	updated integration.Instance,
	hadKey, hasKeyNow bool,
	configJSON json.RawMessage,
) {
	if updated.ProviderType != integration.ProviderTypeClerk || configJSON == nil {
		return
	}
	if !hadKey && hasKeyNow {
		s.maybeStartReconcileScheduler(ctx, logger)
	} else if hadKey && !hasKeyNow {
		s.maybeCancelReconcileScheduler(ctx, logger)
	}
}

func (s *integrationService) applyInstanceUpdates(
	ctx context.Context,
	existing *integration.Instance,
	input integration.UpdateInstanceInput,
	prov provider.Provider,
) (bool, error) {
	if err := s.applyWebhookSecretUpdate(existing, input.WebhookSecret, prov); err != nil {
		return false, err
	}
	reEnableNeedsVerify := s.applyEnabledUpdate(existing, input.IsEnabled, prov)

	configNeedsVerify, err := s.applyConfigUpdate(ctx, existing, input.ConfigJSON, prov)
	if err != nil {
		return false, err
	}

	if err = validateInstanceIngestionState(existing, prov); err != nil {
		return false, err
	}

	return reEnableNeedsVerify || configNeedsVerify, nil
}

// validateInstanceIngestionState enforces that an active integration capable of
// ingesting inbound webhooks has a webhook secret configured. Providers that do
// not implement WebhookIngestor (e.g. outbound-only SMTP) never receive
// webhooks, so the secret is not required for them.
func validateInstanceIngestionState(existing *integration.Instance, prov provider.Provider) error {
	if existing.Status != integration.StatusActive {
		return nil
	}

	if _, ingests := prov.(provider.WebhookIngestor); !ingests {
		return nil
	}

	if existing.WebhookSecret == nil || strings.TrimSpace(*existing.WebhookSecret) == "" {
		return ErrIntegrationWebhookSecretRequired
	}

	return nil
}

func (s *integrationService) applyWebhookSecretUpdate(
	existing *integration.Instance,
	webhookSecret *string,
	prov provider.Provider,
) error {
	if webhookSecret == nil {
		return nil
	}

	if _, ingests := prov.(provider.WebhookIngestor); !ingests {
		return ErrIntegrationWebhookSecretUnsupported
	}

	// A pasted secret often carries spaces, which no signature check accepts.
	existing.WebhookSecret = functional.Some(strings.TrimSpace(*webhookSecret)).
		Filter(func(secret string) bool { return secret != "" }).
		ToPtr()
	if existing.Status == integration.StatusConfiguring {
		existing.Status = integration.StatusActive
		existing.LastError = nil
	}
	return nil
}

func (s *integrationService) applyEnabledUpdate(
	existing *integration.Instance,
	isEnabled *bool,
	prov provider.Provider,
) bool {
	if isEnabled == nil {
		return false
	}

	wasStatus := existing.Status
	existing.IsEnabled = *isEnabled
	if !existing.IsEnabled {
		existing.Status = integration.StatusInactive
		return false
	}

	if _, verifies := prov.(provider.ConnectionVerifier); verifies {
		if wasStatus != integration.StatusActive {
			existing.Status = integration.StatusConfiguring
			existing.LastError = nil
			return true
		}
		return false
	}

	if existing.Status == integration.StatusInactive {
		existing.Status = integration.StatusActive
	}
	return false
}

func (s *integrationService) applyConfigUpdate(
	ctx context.Context,
	existing *integration.Instance,
	configJSON json.RawMessage,
	prov provider.Provider,
) (bool, error) {
	if configJSON == nil {
		return false, nil
	}

	normalizedConfig, prepErr := s.prepareConfigForUpdatedStorage(ctx, prov, existing.ConfigJSON, configJSON)
	if prepErr != nil {
		return false, newInvalidConfigError(prepErr)
	}
	if cfgErr := prov.ValidateConfig(ctx, normalizedConfig); cfgErr != nil {
		return false, newInvalidConfigError(cfgErr)
	}

	existing.ConfigJSON = normalizedConfig
	existing.ConfigVersion = prov.LatestConfigVersion()

	if _, verifies := prov.(provider.ConnectionVerifier); verifies && existing.IsEnabled {
		existing.Status = integration.StatusConfiguring
		existing.LastError = nil
		return true, nil
	}

	return false, nil
}

func (s *integrationService) DeleteInstance(
	ctx context.Context,
	input integration.DeleteInstanceInput,
) error {
	logger := s.logger.With(slog.String("operation", "DeleteInstance"))

	if valErr := validate.ValidateStruct(input); valErr != nil {
		return valErr
	}

	// Verify it exists first.
	found, findErr := s.instanceRepo.FindByID(
		ctx, input.TenantID, input.ID,
	)
	if findErr != nil {
		logger.ErrorContext(ctx, "failed to find instance for deletion",
			log.Err(findErr),
			slog.String("instance_id", input.ID),
		)
		return findErr
	}
	if found.IsAbsent() || found.Value().ProductID != input.ProductID {
		return ErrIntegrationInstanceNotFound
	}
	existing := found.Value()

	hadKey := hasClerkAPIKey(existing.ConfigJSON) && existing.ProviderType == integration.ProviderTypeClerk

	delErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		s.writeAuditLog(
			txCtx,
			logger,
			integration.AuditLog{
				IntegrationInstanceID: input.ID,
				Action:                integration.AuditActionIntegrationDeleted,
				Severity:              integration.AuditSeverityWarning,
				Message:               "Integration instance deleted",
				MetadataJSON: provider.MustMarshalJSON(
					map[string]any{
						fieldProductIDKey: existing.ProductID,
					},
				),
			},
		)

		return s.instanceRepo.DeleteByTenantAndProductAndID(
			txCtx, input.TenantID, existing.ProductID, input.ID,
		)
	})
	if delErr != nil {
		logger.ErrorContext(ctx, "failed to delete instance", log.Err(delErr), slog.String("instance_id", input.ID))
		return delErr
	}

	logger.InfoContext(ctx, "integration instance deleted",
		slog.String("instance_id", input.ID),
		slog.String(fieldProductIDKey, input.ProductID),
	)

	// If the deleted instance had a Clerk API key, check whether the scheduler
	// needs to be cancelled (no remaining instances with keys).
	if hadKey {
		s.maybeCancelReconcileScheduler(ctx, logger)
	}

	return nil
}

func (s *integrationService) ListInstances(
	ctx context.Context,
	input integration.ListInstancesInput,
) ([]integration.Instance, error) {
	logger := s.logger.With(slog.String("operation", "ListInstances"))

	if valErr := validate.ValidateStruct(input); valErr != nil {
		return nil, valErr
	}

	instances, listErr := s.instanceRepo.ListByProduct(
		ctx, input.TenantID, input.ProductID,
	)
	if listErr != nil {
		logger.ErrorContext(ctx, "failed to list instances",
			log.Err(listErr),
			slog.String(fieldProductIDKey, input.ProductID),
		)
		return nil, listErr
	}

	return instances, nil
}

func (s *integrationService) SearchAuditLogs(
	ctx context.Context, q repository.IntegrationAuditLogSearch,
) (search.Result[integration.AuditLog], error) {
	logger := s.logger.With(slog.String("operation", "SearchAuditLogs"))
	scope := q.Scope()

	found, findErr := s.instanceRepo.FindByID(ctx, scope.PlatformTenantID, scope.IntegrationInstanceID)
	if findErr != nil {
		logger.ErrorContext(ctx, "failed to find integration instance for audit logs",
			log.Err(findErr),
			slog.String("integration_instance_id", scope.IntegrationInstanceID),
		)
		return search.Result[integration.AuditLog]{}, findErr
	}

	if found.IsAbsent() || found.Value().ProductID != scope.ProductID {
		return search.Result[integration.AuditLog]{}, ErrIntegrationInstanceNotFound
	}

	logs, searchErr := s.auditLogRepo.SearchByInstanceScoped(ctx, q)
	if searchErr != nil {
		if !search.IsClientError(searchErr) {
			logger.ErrorContext(ctx, "failed to search integration audit logs",
				log.Err(searchErr),
				slog.String("integration_instance_id", scope.IntegrationInstanceID),
			)
		}
		return search.Result[integration.AuditLog]{}, searchErr
	}

	return logs, nil
}

// ---------------------------------------------------------------------------
// Webhook Ingestion (fast path — validate + persist PENDING)
// ---------------------------------------------------------------------------

func (s *integrationService) IngestWebhook(
	ctx context.Context,
	input integration.IngestWebhookInput,
) (integration.Event, error) {
	logger := s.logger.With(
		slog.String("operation", "IngestWebhook"),
		slog.String(fieldProviderTypeKey, string(input.ProviderType)),
		slog.String(fieldProductIDKey, input.ProductID),
	)

	// 1-4: Resolve provider, instance, validate webhook signature.
	prov, instance, resolveErr := s.resolveWebhookTarget(ctx, logger, input)
	if resolveErr != nil {
		return integration.Event{}, resolveErr
	}

	// 5. Parse headers and build the event shell (no command execution).
	event, _, parseErr := s.buildWebhookEvent(
		ctx, logger, prov, instance, input,
	)
	if parseErr != nil {
		return integration.Event{}, parseErr
	}

	// 6. Persist as PENDING inside a transaction (with idempotency check).
	return s.persistPendingEvent(ctx, logger, instance, event)
}

// persistPendingEvent stores the event as PENDING, handling idempotency.
func (s *integrationService) persistPendingEvent(
	ctx context.Context,
	logger *slog.Logger,
	instance *integration.Instance,
	event integration.Event,
) (integration.Event, error) {
	var created integration.Event
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		// Idempotency: check for duplicate by (instance_id, external_event_id).
		if existing, err := s.findDuplicateEvent(txCtx, logger, instance, event); err != nil {
			return err
		} else if existing != nil {
			created = *existing
			return nil
		}

		var createErr error
		created, createErr = s.eventRepo.CreateInternal(txCtx, event)
		if errors.Is(createErr, repository.ErrIntegrationEventExists) {
			return createErr
		}
		if createErr != nil {
			logger.ErrorContext(txCtx, "failed to store integration event", log.Err(createErr))
			return createErr
		}

		payload, payloadErr := json.Marshal(integrationQueuePayload{EventID: created.ID})
		if payloadErr != nil {
			logger.ErrorContext(txCtx, "failed to marshal queue payload", log.Err(payloadErr))
			return payloadErr
		}

		_, enqueueErr := s.queue.EnqueueTx(txCtx, transactor.CurrentTx(txCtx), queue.EnqueueParams{
			QueueName:   integrationQueueName,
			Payload:     payload,
			MaxAttempts: integrationMaxAttempts,
		})
		if enqueueErr != nil {
			logger.ErrorContext(txCtx, "failed to enqueue integration event", log.Err(enqueueErr))
			return enqueueErr
		}

		s.writeAuditLog(
			txCtx,
			logger,
			integration.AuditLog{
				IntegrationInstanceID: instance.ID,
				Action:                integration.AuditActionWebhookReceived,
				Severity:              integration.AuditSeverityInfo,
				Message:               "Webhook accepted and queued for processing",
				MetadataJSON: provider.MustMarshalJSON(
					map[string]any{
						fieldEventIDKey:     created.ID,
						"external_event_id": created.ExternalEventID,
						fieldEventTypeKey:   created.EventType,
					},
				),
			},
		)

		logger.InfoContext(txCtx, "webhook ingested and queued as PENDING",
			slog.String(fieldEventIDKey, created.ID),
			slog.String(fieldEventTypeKey, created.EventType),
		)

		return nil
	})
	if errors.Is(err, repository.ErrIntegrationEventExists) {
		return s.concurrentDuplicateEvent(ctx, logger, instance, event)
	}
	return created, err
}

// concurrentDuplicateEvent answers a delivery that lost the insert race to a
// concurrent delivery of the same external event. The aborted transaction
// cannot read, so the winner's committed row is read afresh and returned as
// the same idempotent success a sequential duplicate gets.
func (s *integrationService) concurrentDuplicateEvent(
	ctx context.Context,
	logger *slog.Logger,
	instance *integration.Instance,
	event integration.Event,
) (integration.Event, error) {
	existing, err := s.findDuplicateEvent(ctx, logger, instance, event)
	if err != nil {
		return integration.Event{}, err
	}
	if existing == nil {
		return integration.Event{}, fmt.Errorf(
			"ingest webhook: event %s for instance %s violated its unique key but is not stored",
			event.ExternalEventID, instance.ID,
		)
	}
	return *existing, nil
}

// ---------------------------------------------------------------------------
// Async Event Processing (called by worker)
// ---------------------------------------------------------------------------

// ProcessQueueJob processes a claimed pgkit queue job.
func (s *integrationService) ProcessQueueJob(ctx context.Context, job queue.Job) error {
	logger := s.logger.With(slog.String("operation", "ProcessQueueJob"))
	return s.processOneEvent(ctx, logger, &job)
}

// ProcessReconcileQueueJob processes a claimed reconciliation pgkit queue job.
//
// When the payload has IsScheduler=true the job is a periodic scheduler: it lists all
// Clerk instances with an API key, enqueues a per-instance reconcile job for
// each one, then re-enqueues itself with AvailableAt = now + schedulerInterval so
// that reconciliation keeps running without an in-process ticker.
//
// When IsScheduler=false (or unset) the job reconciles a single instance identified
// by IntegrationInstanceID.
func (s *integrationService) ProcessReconcileQueueJob(ctx context.Context, job queue.Job) error {
	logger := s.logger.With(slog.String("operation", "ProcessReconcileQueueJob"))

	var payload integrationReconcileQueuePayload
	if err := json.Unmarshal(job.Payload, &payload); err != nil {
		return queue.NonRetryable(fmt.Errorf("invalid reconcile queue payload: %w", err))
	}

	if payload.IsScheduler {
		return s.runReconcileScheduler(ctx, logger)
	}

	if payload.IntegrationInstanceID == "" {
		return queue.NonRetryable(errors.New("reconcile queue payload missing integration_instance_id"))
	}

	return s.runInstanceReconcile(ctx, logger, payload.IntegrationInstanceID)
}

// runReconcileScheduler lists all Clerk instances that have an API key, enqueues a
// per-instance reconcile job for each, then re-schedules the next scheduler job via
// the queue so the cycle continues without an in-process goroutine.
func (s *integrationService) runReconcileScheduler(ctx context.Context, logger *slog.Logger) error {
	instances, err := s.instanceRepo.ListByProviderInternal(
		ctx,
		string(integration.ProviderTypeClerk),
	)
	if err != nil {
		return err
	}

	enqueued := 0
	var firstErr error

	for _, instance := range instances {
		if !hasClerkAPIKey(instance.ConfigJSON) {
			continue
		}

		payload, marshalErr := json.Marshal(integrationReconcileQueuePayload{
			IntegrationInstanceID: instance.ID,
		})
		if marshalErr != nil {
			return marshalErr
		}

		if _, enqueueErr := s.queue.Enqueue(ctx, queue.EnqueueParams{
			QueueName:   integrationReconcileQueueName,
			Payload:     payload,
			MaxAttempts: integrationMaxAttempts,
		}); enqueueErr != nil {
			logger.ErrorContext(ctx, "failed to enqueue instance reconcile job during scheduler; continuing",
				log.Err(enqueueErr),
				slog.String("integration_instance_id", instance.ID),
			)
			if firstErr == nil {
				firstErr = enqueueErr
			}
			continue
		}

		enqueued++
	}

	logger.InfoContext(ctx, "reconcile scheduler completed",
		slog.Int("instances_total", len(instances)),
		slog.Int("jobs_enqueued", enqueued),
	)

	// Re-schedule the next scheduler job. This makes the scheduler self-sustaining via
	// the queue without any in-process goroutine or external cron.
	nextAt := time.Now().Add(s.reconcileScheduleInterval)
	if reEnqueueErr := enqueueReconcileSchedulerJob(ctx, s.queue, &nextAt); reEnqueueErr != nil {
		logger.ErrorContext(ctx, "failed to re-schedule reconcile scheduler job",
			log.Err(reEnqueueErr),
			slog.Time("next_at", nextAt),
		)
		// Return the re-schedule error so the queue worker can retry the scheduler job itself.
		return reEnqueueErr
	}

	s.collapseDuplicateSchedulerJobs(ctx, logger)

	if firstErr != nil {
		logger.WarnContext(ctx, "scheduler completed with some enqueue errors (swallowed to avoid fork bomb)",
			log.Err(firstErr),
		)
	}

	return nil
}

// collapseDuplicateSchedulerJobs keeps only the oldest pending scheduler job. Every
// replica that runs it keeps the same lowest id, so concurrent runs converge on one
// chain and the oldest job always survives.
func (s *integrationService) collapseDuplicateSchedulerJobs(ctx context.Context, logger *slog.Logger) {
	const maxSchedulerJobsToInspect = 1000
	jobs, err := s.queue.ListJobs(ctx, queue.ListJobsParams{
		QueueName: integrationReconcileQueueName,
		Status:    queue.StatusPending,
		Search:    "is_scheduler",
		Limit:     maxSchedulerJobsToInspect,
	})
	if err != nil {
		logger.WarnContext(ctx, "failed to list pending scheduler jobs for deduplication", log.Err(err))
		return
	}

	duplicates := functional.Slice(jobs).
		Filter(isSchedulerJob).
		SortedBy(func(job queue.Job) int64 { return job.ID }).
		Drop(1)

	duplicates.ForEach(func(job queue.Job) {
		if delErr := s.queue.DeleteJob(ctx, job.ID); delErr != nil {
			logger.DebugContext(ctx, "duplicate scheduler job already gone",
				log.Err(delErr),
				slog.Int64("job_id", job.ID),
			)
		}
	})

	if !duplicates.IsEmpty() {
		logger.WarnContext(ctx, "removed duplicate reconcile scheduler jobs",
			slog.Int("scheduler_jobs_removed", duplicates.Count()),
		)
	}
}

func isSchedulerJob(job queue.Job) bool {
	var payload integrationReconcileQueuePayload
	return json.Unmarshal(job.Payload, &payload) == nil && payload.IsScheduler
}

// runInstanceReconcile reconciles a single integration instance. A per-instance
// advisory lock skips the job when another replica is already reconciling the same
// instance: two concurrent runs would insert the same new users and one would fail.
func (s *integrationService) runInstanceReconcile(
	ctx context.Context,
	logger *slog.Logger,
	instanceID string,
) error {
	acquired, err := s.lock.TryWithLock(
		ctx,
		lockKeyInstanceReconcilePrefix+instanceID,
		func(lockCtx context.Context, _ *sql.Tx) error {
			return s.reconcileInstance(lockCtx, logger, instanceID)
		},
	)
	if err != nil {
		return err
	}
	if !acquired {
		logger.InfoContext(ctx, "instance reconcile already running on another worker, skipping",
			slog.String("integration_instance_id", instanceID),
		)
	}
	return nil
}

func (s *integrationService) reconcileInstance(
	ctx context.Context,
	logger *slog.Logger,
	instanceID string,
) error {
	found, findErr := s.instanceRepo.FindByIDInternal(ctx, instanceID)
	if findErr != nil {
		return findErr
	}
	if found.IsAbsent() {
		return queue.NonRetryable(
			fmt.Errorf("integration instance not found: %s", instanceID),
		)
	}
	instance := found.ToPtr()
	if !instance.IsEnabled {
		logger.InfoContext(ctx, "integration reconcile skipped: the instance is disabled",
			slog.String("integration_instance_id", instance.ID),
		)
		return nil
	}

	prov, provErr := s.registry.GetProvider(string(instance.ProviderType))
	if provErr != nil {
		return queue.NonRetryable(
			fmt.Errorf("provider %s not registered", instance.ProviderType),
		)
	}

	clerkProv, ok := prov.(*clerkprovider.Provider)
	if !ok {
		// Only Clerk supports reconciliation; silently skip other providers.
		return nil
	}

	// Reconcile produces canonical commands that are dispatched through the
	// WebhookIngestor capability (Clerk implements both).
	webhookProv, isIngestor := prov.(provider.WebhookIngestor)
	if !isIngestor {
		return queue.NonRetryable(
			fmt.Errorf("provider %s reconciles but is not a webhook ingestor", instance.ProviderType),
		)
	}

	recResult, recErr := clerkProv.Reconcile(ctx, instance.ConfigJSON)
	if recErr != nil {
		return recErr
	}

	webhookUsers := func(ctx context.Context, userIDs []string) (bool, error) {
		return s.eventRepo.NamesAnyUserInternal(ctx, instance.ID, userIDs)
	}
	deletePlan, delPlanErr := clerkProv.PlanReconcileDeletions(
		ctx, instance.ProductID, instance.ConfigJSON, recResult, webhookUsers,
	)
	if delPlanErr != nil {
		return delPlanErr
	}

	if deletePlan.AbortedReason != "" {
		// An error, not a warning: every later run aborts the same way until
		// someone fixes the API key or the stamped users, and only error lines
		// reach the alerts.
		logger.ErrorContext(ctx, "integration reconcile deletions aborted by safety guard",
			slog.String("integration_instance_id", instance.ID),
			slog.String("reason", deletePlan.AbortedReason),
			slog.Int64("stamped_count", deletePlan.StampedCount),
			slog.Int("candidate_count", deletePlan.CandidateCount),
		)
		if auditErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
			s.writeAuditLog(txCtx, logger, integration.AuditLog{
				IntegrationInstanceID: instance.ID,
				Action:                integration.AuditActionDeleteUser,
				Severity:              integration.AuditSeverityWarning,
				Message:               "Reconcile deletions aborted by safety guard",
				MetadataJSON: provider.MustMarshalJSON(map[string]any{
					"reason":          deletePlan.AbortedReason,
					"aborted_run":     deletePlan.AbortRun,
					"stamped_count":   deletePlan.StampedCount,
					"candidate_count": deletePlan.CandidateCount,
				}),
			})
			return nil
		}); auditErr != nil {
			logger.ErrorContext(ctx, "failed to record reconcile deletion abort audit", log.Err(auditErr))
		}
		if deletePlan.AbortRun {
			return nil
		}
	}

	// Run confirmed deletes before upserts so a user who deleted and re-signed
	// up with the same email heals in a single reconcile pass.
	commands := make([]provider.Command, 0, len(deletePlan.Deletes)+len(recResult.Upserts))
	commands = append(commands, deletePlan.Deletes...)
	commands = append(commands, recResult.Upserts...)

	if len(commands) == 0 {
		logger.InfoContext(ctx, "integration reconcile produced no commands",
			slog.String("integration_instance_id", instance.ID),
		)
		return nil
	}

	batchesProcessed, execErr := s.executeCommandsInBatches(
		ctx,
		logger,
		webhookProv,
		instance,
		commands,
		integrationReconcileCommandBatchSize,
	)
	if execErr != nil {
		return execErr
	}

	return s.transactor.InTx(ctx, func(txCtx context.Context) error {
		s.writeAuditLog(txCtx, logger, integration.AuditLog{
			IntegrationInstanceID: instance.ID,
			Action:                integration.AuditActionReconcileCompleted,
			Severity:              integration.AuditSeveritySuccess,
			Message:               "Integration reconciliation completed",
			MetadataJSON: provider.MustMarshalJSON(map[string]any{
				"commands":       len(commands),
				"deletes":        len(deletePlan.Deletes),
				"upserts":        len(recResult.Upserts),
				"deferred_count": deletePlan.DeferredCount,
				"batches":        batchesProcessed,
			}),
		})

		return nil
	})
}

// ---------------------------------------------------------------------------
// Scheduler lifecycle helpers
// ---------------------------------------------------------------------------

// countClerkInstancesWithKey returns the number of Clerk instances that have an
// API key configured. The count is performed without tenant scoping because it
// is used by system-internal paths (startup seeding, scheduler start/stop logic).
func (s *integrationService) countClerkInstancesWithKey(ctx context.Context) (int, error) {
	instances, err := s.instanceRepo.ListByProviderInternal(
		ctx, string(integration.ProviderTypeClerk),
	)
	if err != nil {
		return 0, err
	}

	count := functional.Slice(instances).CountBy(func(inst integration.Instance) bool {
		return hasClerkAPIKey(inst.ConfigJSON)
	})

	return count, nil
}

const (
	maxSchedulerJobsToInspect = 1000
)

// hasSchedulerJob checks if there are any scheduler jobs currently pending or processing.
func (s *integrationService) hasSchedulerJob(ctx context.Context) (bool, error) {
	for _, status := range []queue.JobStatus{queue.StatusPending, queue.StatusProcessing} {
		jobs, err := s.queue.ListJobs(ctx, queue.ListJobsParams{
			QueueName: integrationReconcileQueueName,
			Status:    status,
			Limit:     maxSchedulerJobsToInspect,
		})
		if err != nil {
			return false, err
		}
		for _, job := range jobs {
			var payload integrationReconcileQueuePayload
			if jsonErr := json.Unmarshal(job.Payload, &payload); jsonErr == nil && payload.IsScheduler {
				return true, nil
			}
		}
	}
	return false, nil
}

// maybeStartReconcileScheduler seeds a reconcile scheduler job if this is the very first Clerk
// instance with an API key. It uses a distributed advisory lock so that concurrent
// requests and multi-replica deployments do not duplicate the scheduler seed.
func (s *integrationService) maybeStartReconcileScheduler(ctx context.Context, logger *slog.Logger) {
	started := false
	acquired, err := s.lock.TryWithLock(ctx, lockKeyReconcileSchedulerSeed, func(ctx context.Context, _ *sql.Tx) error {
		n, countErr := s.countClerkInstancesWithKey(ctx)
		if countErr != nil {
			return countErr
		}
		if n == 0 {
			return nil
		}

		// Check if a scheduler is already queued or processing.
		hasScheduler, err := s.hasSchedulerJob(ctx)
		if err != nil {
			return err
		}
		if hasScheduler {
			return nil
		}

		started = true
		return enqueueReconcileSchedulerJob(ctx, s.queue, nil)
	})
	if err != nil {
		logger.ErrorContext(ctx, "failed to start reconcile scheduler after first key added", log.Err(err))
		return
	}
	if !acquired {
		logger.DebugContext(ctx, "reconcile scheduler start lock not acquired; another replica is handling it")
		return
	}
	if !started {
		return
	}

	logger.InfoContext(ctx, "reconcile scheduler started after first Clerk API key was added")
}

// maybeCancelReconcileScheduler deletes all pending scheduler jobs from the queue when no Clerk
// instance has an API key any more. It is called after a key is removed or an
// instance with a key is deleted.
func (s *integrationService) maybeCancelReconcileScheduler(ctx context.Context, logger *slog.Logger) {
	n, err := s.countClerkInstancesWithKey(ctx)
	if err != nil {
		logger.ErrorContext(ctx, "failed to count Clerk instances with key when checking scheduler cancellation",
			log.Err(err),
		)
		return
	}
	if n > 0 {
		// Other instances still have keys; scheduler must keep running.
		return
	}

	// No instances with keys remain — delete all pending scheduler jobs.
	const maxSchedulerJobsToDelete = 1000
	jobs, listErr := s.queue.ListJobs(ctx, queue.ListJobsParams{
		QueueName: integrationReconcileQueueName,
		Status:    queue.StatusPending,
		Limit:     maxSchedulerJobsToDelete,
	})
	if listErr != nil {
		logger.ErrorContext(ctx, "failed to list pending scheduler jobs for cancellation", log.Err(listErr))
		return
	}

	deleted := 0
	for _, job := range jobs {
		var payload integrationReconcileQueuePayload
		if jsonErr := json.Unmarshal(job.Payload, &payload); jsonErr != nil || !payload.IsScheduler {
			continue
		}

		if delErr := s.queue.DeleteJob(ctx, job.ID); delErr != nil {
			logger.ErrorContext(ctx, "failed to delete pending scheduler job",
				log.Err(delErr),
				slog.Int64("job_id", job.ID),
			)
			continue
		}

		deleted++
	}

	logger.InfoContext(ctx, "reconcile scheduler cancelled after last Clerk API key was removed",
		slog.Int("scheduler_jobs_deleted", deleted),
	)
}

// enqueueReconcileSchedulerJob enqueues a scheduler job into the reconcile queue.
// availableAt=nil means immediate; otherwise the job is deferred to that time.
func enqueueReconcileSchedulerJob(ctx context.Context, queueClient *queue.Client, availableAt *time.Time) error {
	payload, err := json.Marshal(integrationReconcileQueuePayload{IsScheduler: true})
	if err != nil {
		return err
	}

	_, err = queueClient.Enqueue(ctx, queue.EnqueueParams{
		QueueName:   integrationReconcileQueueName,
		Payload:     payload,
		AvailableAt: availableAt,
		MaxAttempts: integrationMaxAttempts,
	})

	return err
}

// processOneEvent handles a single event: resolve instance/provider, execute
// commands, mark PROCESSED or schedule retry / mark FAILED.
//
// The method uses a two-phase transaction approach:
//   - Phase 1 (command tx): Mark PROCESSING, resolve context, execute commands,
//     mark PROCESSED. On success this tx commits and we're done.
//   - Phase 2 (failure tx): If phase 1 fails, a *separate* tx persists
//     the failure/retry status and audit logs, so they survive the rollback
//     of the command tx.
func (s *integrationService) processOneEvent(
	ctx context.Context,
	logger *slog.Logger,
	job *queue.Job,
) error {
	var payload integrationQueuePayload
	if unmarshalErr := json.Unmarshal(job.Payload, &payload); unmarshalErr != nil {
		return queue.NonRetryable(fmt.Errorf("invalid queue payload: %w", unmarshalErr))
	}
	if payload.EventID == "" {
		return queue.NonRetryable(errors.New("queue payload missing event_id"))
	}

	foundEvent, findErr := s.eventRepo.FindByIDInternal(ctx, payload.EventID)
	if findErr != nil {
		if shutDown(ctx) {
			return s.handBackInterruptedEvent(ctx, logger, job, findErr)
		}
		// On the last attempt the job fails and leaves the event PENDING:
		// SweepStrandedEvents marks it FAILED.
		return findErr
	}
	if foundEvent.IsAbsent() {
		return queue.NonRetryable(fmt.Errorf("integration event not found: %s", payload.EventID))
	}
	event := foundEvent.ToPtr()

	eventLogger := logger.With(
		slog.String(fieldEventIDKey, event.ID),
		slog.String(fieldEventTypeKey, event.EventType),
		slog.Int(fieldQueueAttemptKey, job.Attempts),
		slog.Int(fieldQueueMaxAttemptsKey, job.MaxAttempts),
		slog.Int64("queue_job_id", job.ID),
	)

	// Phase 1: attempt command execution in a single transaction.
	// Capture the resolved instance for use in phase 2 failure recording.
	var resolvedInstance *integration.Instance

	procErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		instance, txErr := s.executeEventTransaction(txCtx, eventLogger, event, job)
		if instance != nil {
			resolvedInstance = instance
		}
		return txErr
	})

	if procErr == nil {
		return nil
	}

	// Phase 2: command tx rolled back. Persist failure/retry state in a
	// separate transaction so it is durably committed regardless of the
	// error returned to queue.
	return s.handleEventFailure(ctx, eventLogger, event, job, resolvedInstance, procErr)
}

// executeEventTransaction runs Phase 1 of event processing inside a transaction:
// mark PROCESSING → resolve instance & provider → parse → execute commands → mark PROCESSED.
// Returns the resolved instance (even on error) so the caller can use it for failure recording.
func (s *integrationService) executeEventTransaction(
	ctx context.Context,
	logger *slog.Logger,
	event *integration.Event,
	job *queue.Job,
) (*integration.Instance, error) {
	// Mark as PROCESSING, unless another attempt processed the event: a
	// worker whose queue claim was reaped and the worker that claimed the job
	// next can both hold it, and the first to commit wins.
	moved, statusErr := s.eventRepo.TransitionStatusInternal(
		ctx, event.ID, processableEventStatuses(), integration.EventStatusProcessing, nil,
	)
	if statusErr != nil {
		return nil, statusErr
	}
	if !moved {
		logger.InfoContext(ctx, "integration event already processed by another attempt; skipping it")
		return nil, nil
	}

	// Resolve the instance (unscoped — worker has no tenant context).
	foundInstance, instanceErr := s.instanceRepo.FindByIDInternal(ctx, event.IntegrationInstanceID)
	if instanceErr != nil {
		return nil, fmt.Errorf("failed to find integration instance: %w", instanceErr)
	}
	if foundInstance.IsAbsent() {
		return nil, fmt.Errorf("integration instance not found for event: %s", event.IntegrationInstanceID)
	}
	instance := foundInstance.ToPtr()

	// Resolve provider.
	prov, provErr := s.registry.GetProvider(string(instance.ProviderType))
	if provErr != nil {
		return instance, fmt.Errorf("provider %s not registered", instance.ProviderType)
	}
	webhookProv, ok := prov.(provider.WebhookIngestor)
	if !ok {
		return instance, fmt.Errorf(
			"provider %s does not support webhook ingestion", instance.ProviderType,
		)
	}

	// Check instance can ingest.
	if !instance.CanIngest() {
		return instance, fmt.Errorf("instance blocked: %s", instance.IngestionBlockReason())
	}

	// Parse the event payload.
	parsedEvent, parseErr := webhookProv.ParseEvent(ctx, "", event.PayloadJSON)
	if parseErr != nil {
		return instance, parseErr
	}

	// Build canonical commands.
	commands, cmdErr := webhookProv.ToStandardsCommands(ctx, event.EventType, parsedEvent)
	if cmdErr != nil {
		return instance, cmdErr
	}

	// Execute commands.
	if execErr := s.executeCommands(ctx, logger, webhookProv, instance, commands); execErr != nil {
		return instance, execErr
	}

	// Mark PROCESSED. This transaction moved the event to PROCESSING and
	// holds its row, so the transition cannot miss.
	if _, markErr := s.eventRepo.TransitionStatusInternal(
		ctx, event.ID, []integration.EventStatus{integration.EventStatusProcessing},
		integration.EventStatusProcessed, nil,
	); markErr != nil {
		return instance, markErr
	}

	s.writeAuditLog(ctx, logger, integration.AuditLog{
		IntegrationInstanceID: instance.ID,
		Action:                integration.AuditActionWebhookProcessed,
		Severity:              integration.AuditSeveritySuccess,
		Message:               "Webhook event processed successfully",
		MetadataJSON: provider.MustMarshalJSON(map[string]any{
			fieldEventIDKey:          event.ID,
			fieldEventTypeKey:        event.EventType,
			"commands":               len(commands),
			fieldQueueAttemptKey:     job.Attempts,
			fieldQueueMaxAttemptsKey: job.MaxAttempts,
		}),
	})

	logger.InfoContext(ctx, "event processed successfully", slog.Int("commands", len(commands)))

	return instance, nil
}

// processableEventStatuses are the statuses an attempt may move an event
// from: all but PROCESSED, which is final. A FAILED event stays processable so
// that its job, replayed from the queue dashboard, processes it again.
func processableEventStatuses() []integration.EventStatus {
	return []integration.EventStatus{
		integration.EventStatusPending, integration.EventStatusProcessing, integration.EventStatusFailed,
	}
}

// handleEventFailure records a failed attempt: the event goes back to PENDING
// for the queue's retry, or to FAILED once the job has spent its attempts. It
// runs in its own transaction, after the command transaction rolled back, on
// a context the worker's shutdown does not cancel, and returns the error of
// that transaction too. An attempt that the shutdown interrupted hands its job
// back instead.
func (s *integrationService) handleEventFailure(
	ctx context.Context,
	logger *slog.Logger,
	event *integration.Event,
	job *queue.Job,
	instance *integration.Instance,
	cause error,
) error {
	if shutDown(ctx) {
		return s.handBackInterruptedEvent(ctx, logger, job, cause)
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), integrationFailureRecordTimeout)
	defer cancel()

	exhausted := job.Attempts >= job.MaxAttempts
	next := integration.EventStatusPending
	if exhausted {
		next = integration.EventStatusFailed
	}
	errMsg := cause.Error()

	recorded := false
	failErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		moved, err := s.eventRepo.TransitionStatusInternal(txCtx, event.ID, processableEventStatuses(), next, &errMsg)
		if err != nil || !moved {
			return err
		}
		recorded = true

		s.writeFailureAudit(txCtx, logger, cause)
		if exhausted {
			s.auditEventFailed(txCtx, logger, event, job, instance, cause)
		} else {
			s.auditRetryScheduled(txCtx, logger, event, job, instance, cause)
		}
		return nil
	})

	switch {
	case failErr != nil:
		logger.ErrorContext(ctx, "failed to persist event failure state", log.Err(failErr))
		failErr = errors.Join(cause, fmt.Errorf("persist integration event failure state: %w", failErr))
		if exhausted {
			return queue.NonRetryable(failErr)
		}
		return failErr
	case !recorded:
		// Another attempt processed the event while this one ran: the job's
		// work is done.
		logger.InfoContext(ctx, "integration event processed by another attempt; dropping this attempt's failure",
			log.Err(cause),
		)
		return nil
	case exhausted:
		return queue.NonRetryable(cause)
	default:
		return cause
	}
}

// shutDown reports whether the worker's shutdown cancelled ctx. Only a
// cancellation hands an attempt back: a deadline, which pgkit does not set
// today, would recur on every attempt and must spend them.
func shutDown(ctx context.Context) bool {
	return errors.Is(ctx.Err(), context.Canceled)
}

// handBackInterruptedEvent returns the job of an attempt that the worker's
// shutdown interrupted to the queue, due now and with its attempt refunded,
// so a deploy never spends an event's attempts. The event stays PENDING: the
// command transaction rolled back.
func (s *integrationService) handBackInterruptedEvent(
	ctx context.Context,
	logger *slog.Logger,
	job *queue.Job,
	cause error,
) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), integrationFailureRecordTimeout)
	defer cancel()
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		return s.queue.SnoozeTx(txCtx, transactor.CurrentTx(txCtx), *job, time.Unix(0, 0))
	})
	switch {
	case err == nil:
		logger.InfoContext(ctx, "integration event attempt interrupted by shutdown; job handed back", log.Err(cause))
		return queue.Handled()
	case errors.Is(err, queue.ErrJobNotFound):
		// The claim is gone: the worker that holds the job now settles it.
		return queue.Handled()
	default:
		logger.ErrorContext(ctx, "failed to hand back an interrupted integration event", log.Err(err))
		return errors.Join(cause, err)
	}
}

// auditRetryScheduled records that the queue retries the event's job.
func (s *integrationService) auditRetryScheduled(
	ctx context.Context,
	logger *slog.Logger,
	event *integration.Event,
	job *queue.Job,
	instance *integration.Instance,
	cause error,
) {
	backoff := queue.ExponentialBackoff(
		integrationBackoffBase,
		job.Attempts,
		integrationBackoffMax,
	)

	if instance != nil {
		s.writeAuditLog(ctx, logger, integration.AuditLog{
			IntegrationInstanceID: instance.ID,
			Action:                integration.AuditActionEventRetryScheduled,
			Severity:              integration.AuditSeverityWarning,
			Message:               "Webhook event scheduled for retry",
			MetadataJSON: provider.MustMarshalJSON(map[string]any{
				fieldEventIDKey:          event.ID,
				fieldEventTypeKey:        event.EventType,
				fieldQueueAttemptKey:     job.Attempts,
				fieldQueueMaxAttemptsKey: job.MaxAttempts,
				"backoff_seconds":        int(backoff.Seconds()),
				fieldErrorKey:            cause.Error(),
			}),
		})
	}

	logger.InfoContext(ctx, "event scheduled for retry",
		slog.Int(fieldQueueAttemptKey, job.Attempts),
		slog.Duration("backoff", backoff),
	)
}

// auditEventFailed records that the event failed for good: its job spent its
// attempts.
func (s *integrationService) auditEventFailed(
	ctx context.Context,
	logger *slog.Logger,
	event *integration.Event,
	job *queue.Job,
	instance *integration.Instance,
	cause error,
) {
	if instance != nil {
		s.writeAuditLog(ctx, logger, integration.AuditLog{
			IntegrationInstanceID: instance.ID,
			Action:                integration.AuditActionWebhookFailed,
			Severity:              integration.AuditSeverityError,
			Message:               "Webhook event failed after exhausting retries",
			MetadataJSON: provider.MustMarshalJSON(map[string]any{
				fieldEventIDKey:          event.ID,
				fieldEventTypeKey:        event.EventType,
				fieldQueueAttemptKey:     job.Attempts,
				fieldQueueMaxAttemptsKey: job.MaxAttempts,
				fieldErrorKey:            cause.Error(),
			}),
		})
	}

	logger.WarnContext(ctx, "event permanently failed after max retries",
		slog.Int(fieldQueueAttemptKey, job.Attempts),
		slog.Int(fieldQueueMaxAttemptsKey, job.MaxAttempts),
	)
}

// strandedEventError is the error the sweep records on an event whose queue
// job ended without settling it.
const strandedEventError = "its queue job ended without settling it"

// SweepStrandedEvents marks FAILED the events that no queue job will process
// any more: their job failed or finished without settling them (a failed
// read or an unrecorded failure on the last attempt, or a job the reaper
// failed). Each gets an error audit row, and the sweep logs an error.
func (s *integrationService) SweepStrandedEvents(ctx context.Context) (int, error) {
	var failed []integration.Event
	err := s.transactor.InTx(ctx, func(txCtx context.Context) error {
		var err error
		failed, err = s.eventRepo.FailStrandedInternal(
			txCtx, integrationQueueName, strandedEventError, integrationStrandedSweepBatch,
		)
		if err != nil {
			return err
		}
		for _, event := range failed {
			s.writeAuditLog(txCtx, s.logger, integration.AuditLog{
				IntegrationInstanceID: event.IntegrationInstanceID,
				Action:                integration.AuditActionWebhookFailed,
				Severity:              integration.AuditSeverityError,
				Message:               "Webhook event failed: its queue job ended without settling it",
				MetadataJSON: provider.MustMarshalJSON(map[string]any{
					fieldEventIDKey:   event.ID,
					fieldEventTypeKey: event.EventType,
					fieldErrorKey:     strandedEventError,
				}),
			})
		}
		return nil
	})
	if err != nil {
		return 0, fmt.Errorf("sweep stranded integration events: %w", err)
	}
	if len(failed) > 0 {
		ids := make([]string, 0, len(failed))
		for _, event := range failed {
			ids = append(ids, event.ID)
		}
		s.logger.ErrorContext(ctx, "integration events whose queue job ended without settling them were marked failed",
			slog.Int("events", len(failed)),
			slog.Any("event_ids", ids),
		)
	}
	return len(failed), nil
}

// ---------------------------------------------------------------------------
// Webhook Target Resolution
// ---------------------------------------------------------------------------

// resolveWebhookTarget looks up the provider and instance, validates status
// and webhook signature. Returns the provider as a WebhookIngestor; providers
// that do not implement that capability are rejected.
func (s *integrationService) resolveWebhookTarget(
	ctx context.Context,
	logger *slog.Logger,
	input integration.IngestWebhookInput,
) (provider.WebhookIngestor, *integration.Instance, error) {
	prov, provErr := s.registry.GetProvider(string(input.ProviderType))
	if provErr != nil {
		logger.WarnContext(ctx, "provider not registered")
		return nil, nil, fmt.Errorf("ingest webhook: %w", provErr)
	}

	webhookProv, ok := prov.(provider.WebhookIngestor)
	if !ok {
		logger.WarnContext(ctx, "provider is not a webhook ingestor",
			slog.String(fieldProviderTypeKey, string(input.ProviderType)),
		)
		return nil, nil, ErrIntegrationProviderNotWebhookIngestor
	}

	// Webhook endpoints are unauthenticated — no tenant context is available.
	// Use the unscoped lookup which relies on the UNIQUE(product_id, provider_type) constraint.
	found, findErr := s.instanceRepo.FindByProductAndProviderInternal(
		ctx,
		input.ProductID,
		string(input.ProviderType),
	)
	if findErr != nil {
		logger.ErrorContext(ctx, "failed to find integration instance", log.Err(findErr))
		return nil, nil, findErr
	}
	if found.IsAbsent() {
		return nil, nil, ErrIntegrationInstanceNotFound
	}
	instance := found.ToPtr()

	if !instance.CanIngest() {
		blockReason := instance.IngestionBlockReason()
		s.writeAuditLog(
			ctx,
			logger,
			integration.AuditLog{
				IntegrationInstanceID: instance.ID,
				Action:                integration.AuditActionWebhookFailed,
				Severity:              integration.AuditSeverityWarning,
				Message:               "Webhook rejected due to integration lifecycle state",
				MetadataJSON: provider.MustMarshalJSON(
					map[string]any{
						fieldStatusKey: string(instance.Status),
						"is_enabled":   instance.IsEnabled,
						"reason":       blockReason,
					},
				),
			},
		)

		logger.WarnContext(ctx, "instance not ready for ingestion, rejecting webhook",
			slog.String("instance_id", instance.ID),
			slog.String(fieldStatusKey, string(instance.Status)),
			slog.Bool("is_enabled", instance.IsEnabled),
			slog.String("reason", blockReason),
		)

		if !instance.IsEnabled {
			return nil, nil, ErrIntegrationInstanceDisabled
		}
		if instance.Status == integration.StatusConfiguring {
			return nil, nil, ErrIntegrationInstanceConfiguring
		}
		return nil, nil, ErrIntegrationInstanceUnhealthy
	}

	if instance.WebhookSecret != nil {
		sigErr := webhookProv.ValidateWebhook(
			ctx,
			input.Payload,
			input.Headers,
			*instance.WebhookSecret,
		)
		if sigErr != nil {
			s.writeAuditLog(
				ctx,
				logger,
				integration.AuditLog{
					IntegrationInstanceID: instance.ID,
					Action:                integration.AuditActionSignatureInvalid,
					Severity:              integration.AuditSeverityError,
					Message:               "Webhook signature validation failed",
					MetadataJSON: provider.MustMarshalJSON(
						map[string]any{
							fieldProviderTypeKey: string(input.ProviderType),
						},
					),
				},
			)

			logger.WarnContext(ctx, "webhook validation failed",
				log.Err(sigErr),
				slog.String("instance_id", instance.ID),
			)
			return nil, nil, ErrIntegrationWebhookValidationFailed
		}
	}

	return webhookProv, instance, nil
}

// buildWebhookEvent parses the payload and constructs the event domain object.
func (s *integrationService) buildWebhookEvent(
	ctx context.Context,
	logger *slog.Logger,
	prov provider.WebhookIngestor,
	instance *integration.Instance,
	input integration.IngestWebhookInput,
) (integration.Event, any, error) {
	parsedEvent, parseErr := prov.ParseEvent(ctx, "", input.Payload)
	if parseErr != nil {
		s.writeAuditLog(
			ctx,
			logger,
			integration.AuditLog{
				IntegrationInstanceID: instance.ID,
				Action:                integration.AuditActionEventParseFailed,
				Severity:              integration.AuditSeverityError,
				Message:               "Webhook payload parsing failed",
				MetadataJSON: provider.MustMarshalJSON(
					map[string]any{
						fieldProviderTypeKey: string(instance.ProviderType),
					},
				),
			},
		)

		logger.ErrorContext(ctx, "failed to parse webhook event",
			log.Err(parseErr),
			slog.String("instance_id", instance.ID),
		)
		return integration.Event{}, nil,
			fault.BadRequest(
				"INTEGRATION_EVENT_PARSE_FAILED",
				fmt.Sprintf(
					"Failed to parse webhook event: %s",
					parseErr.Error(),
				),
			)
	}

	eventType := prov.ExtractEventType(input.Payload)
	if eventType == "" {
		eventType = entityTypeUnknown
	}

	externalEventID, eventIDErr := extractExternalEventID(instance.ProviderType, input.Headers)
	if eventIDErr != nil {
		s.writeAuditLog(
			ctx,
			logger,
			integration.AuditLog{
				IntegrationInstanceID: instance.ID,
				Action:                integration.AuditActionSignatureInvalid,
				Severity:              integration.AuditSeverityError,
				Message:               "Webhook missing required event id header",
				MetadataJSON: provider.MustMarshalJSON(
					map[string]any{
						fieldProviderTypeKey: string(instance.ProviderType),
					},
				),
			},
		)

		logger.WarnContext(ctx, "webhook missing required event id",
			log.Err(eventIDErr),
			slog.String("instance_id", instance.ID),
			slog.String(fieldProviderTypeKey, string(instance.ProviderType)),
		)

		return integration.Event{}, nil, ErrIntegrationWebhookEventIDMissing
	}

	headersJSON, _ := json.Marshal(input.Headers)
	now := time.Now()

	event := integration.Event{
		IntegrationInstanceID: instance.ID,
		ExternalEventID:       externalEventID,
		EventType:             eventType,
		PayloadJSON:           input.Payload,
		HeadersJSON:           headersJSON,
		Status:                integration.EventStatusPending,
		CreatedAt:             now,
		UpdatedAt:             now,
	}
	event.GenerateID()

	return event, parsedEvent, nil
}

// ---------------------------------------------------------------------------
// Connection verification
// ---------------------------------------------------------------------------

func (s *integrationService) startVerifyAndActivate(
	logger *slog.Logger,
	inst integration.Instance,
	prov provider.Provider,
) {
	if _, ok := prov.(provider.ConnectionVerifier); !ok {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), integrationVerificationTimeout)
	run := &verificationRun{cancel: cancel}

	s.verificationMu.Lock()
	if previousRun := s.verificationRuns[inst.ID]; previousRun != nil {
		previousRun.cancel()
	}
	s.verificationRuns[inst.ID] = run
	s.verificationMu.Unlock()

	go s.verifyAndActivate(ctx, logger, inst, prov, run)
}

func (s *integrationService) cancelVerificationRun(instanceID string) {
	s.verificationMu.Lock()
	if previousRun := s.verificationRuns[instanceID]; previousRun != nil {
		previousRun.cancel()
		delete(s.verificationRuns, instanceID)
	}
	s.verificationMu.Unlock()
}

func (s *integrationService) isCurrentVerificationRun(instanceID string, run *verificationRun) bool {
	s.verificationMu.Lock()
	defer s.verificationMu.Unlock()

	return s.verificationRuns[instanceID] == run
}

func (s *integrationService) finishVerificationRun(instanceID string, run *verificationRun) {
	s.verificationMu.Lock()
	defer s.verificationMu.Unlock()

	if s.verificationRuns[instanceID] == run {
		delete(s.verificationRuns, instanceID)
	}
}

// verifyAndActivate calls VerifyConnection on providers that implement
// ConnectionVerifier, then updates the instance status to ACTIVE or ERROR.
// Run in a goroutine — never blocks the HTTP response. Verification is latest-
// wins per instance so repeated saves do not pile up stale verification writes.
func (s *integrationService) verifyAndActivate(
	ctx context.Context,
	logger *slog.Logger,
	inst integration.Instance,
	prov provider.Provider,
	run *verificationRun,
) {
	defer func() {
		run.cancel()
		s.finishVerificationRun(inst.ID, run)
	}()

	verifier, ok := prov.(provider.ConnectionVerifier)
	if !ok {
		return
	}

	verifyErr := verifier.VerifyConnection(ctx, &inst)
	if !s.isCurrentVerificationRun(inst.ID, run) {
		logger.DebugContext(ctx, "verifyAndActivate: skipped superseded verification result",
			slog.String("instance_id", inst.ID),
		)
		return
	}

	persistCtx, cancel := context.WithTimeout(context.Background(), integrationVerificationPersistTimeout)
	defer cancel()

	targetStatus := integration.StatusActive
	var lastError *string
	if verifyErr != nil {
		errMsg := verifyErr.Error()
		targetStatus = integration.StatusError
		lastError = &errMsg
	}

	result, updateErr := s.instanceRepo.ApplyVerificationResult(
		persistCtx,
		inst.PlatformTenantID,
		inst.ID,
		inst.UpdatedAt,
		targetStatus,
		lastError,
	)
	if updateErr != nil {
		// Context deadline/cancellation here is a benign timeout, not a fault;
		// log.Event downgrades those to Warn; a fault below 500 goes to Debug
		// and everything else stays at Error.
		log.ErrorTo(ctx, logger, updateErr, "verifyAndActivate: failed to persist verification result",
			slog.String("instance_id", inst.ID),
		)
		return
	}
	if result.IsAbsent() {
		// The instance was deleted, disabled, or updated to a newer config
		// while this verification was running. Skipping keeps newer state intact.
		logger.DebugContext(ctx, "verifyAndActivate: skipped stale verification result",
			slog.String("instance_id", inst.ID),
		)
	}
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

func (s *integrationService) prepareConfigForStorage(
	ctx context.Context,
	prov provider.Provider,
	configJSON json.RawMessage,
) (json.RawMessage, error) {
	storageProvider, ok := prov.(provider.ConfigStorageProvider)
	if !ok {
		return configJSON, nil
	}

	normalized, err := storageProvider.PrepareConfigForStorage(ctx, configJSON)
	if err != nil {
		return nil, err
	}

	return normalized, nil
}

func (s *integrationService) prepareConfigForUpdatedStorage(
	ctx context.Context,
	prov provider.Provider,
	currentConfigJSON json.RawMessage,
	configJSON json.RawMessage,
) (json.RawMessage, error) {
	storageProvider, ok := prov.(provider.ConfigUpdateStorageProvider)
	if ok {
		return storageProvider.PrepareUpdatedConfigForStorage(ctx, currentConfigJSON, configJSON)
	}

	return s.prepareConfigForStorage(ctx, prov, configJSON)
}

func (s *integrationService) enqueueReconcileJobIfRequired(
	ctx context.Context,
	logger *slog.Logger,
	instance integration.Instance,
	shouldEnqueue bool,
	tx *sql.Tx,
) error {
	if !shouldEnqueue {
		return nil
	}
	if instance.ProviderType != integration.ProviderTypeClerk {
		return nil
	}

	payload, err := json.Marshal(integrationReconcileQueuePayload{
		IntegrationInstanceID: instance.ID,
	})
	if err != nil {
		return err
	}

	if _, enqueueErr := s.queue.EnqueueTx(ctx, tx, queue.EnqueueParams{
		QueueName:   integrationReconcileQueueName,
		Payload:     payload,
		MaxAttempts: integrationMaxAttempts,
	}); enqueueErr != nil {
		logger.ErrorContext(ctx, "failed to enqueue integration reconcile job",
			log.Err(enqueueErr),
			slog.String("integration_instance_id", instance.ID),
		)
		return enqueueErr
	}

	logger.InfoContext(ctx, "integration reconcile job enqueued",
		slog.String("integration_instance_id", instance.ID),
		slog.String(fieldProviderTypeKey, string(instance.ProviderType)),
	)

	return nil
}

func hasClerkAPIKey(configJSON json.RawMessage) bool {
	if len(configJSON) == 0 || string(configJSON) == "{}" {
		return false
	}

	var cfg struct {
		APIKey string `json:"api_key"`
	}
	if err := json.Unmarshal(configJSON, &cfg); err != nil {
		return false
	}

	return strings.TrimSpace(cfg.APIKey) != ""
}

func (s *integrationService) findDuplicateEvent(
	ctx context.Context,
	logger *slog.Logger,
	instance *integration.Instance,
	event integration.Event,
) (*integration.Event, error) {
	found, err := s.eventRepo.FindByIntegrationInstanceIDAndExternalEventIDInternal(
		ctx,
		instance.ID,
		event.ExternalEventID,
	)
	if err != nil {
		logger.ErrorContext(ctx, "failed to check for duplicate event", log.Err(err))
		return nil, err
	}
	if found.IsPresent() {
		logger.DebugContext(ctx, "duplicate event, skipping",
			slog.String("external_event_id", event.ExternalEventID),
		)
	}

	return found.ToPtr(), nil
}

// writeFailureAudit writes the audit row a command handler attached to cause
// with provider.WithFailureAudit. Call it on a transaction opened after the
// failed one rolled back.
func (s *integrationService) writeFailureAudit(
	ctx context.Context,
	logger *slog.Logger,
	cause error,
) {
	if auditLog, ok := provider.FailureAudit(cause); ok {
		s.writeAuditLog(ctx, logger, auditLog)
	}
}

// inSavepoint runs fn inside a savepoint of the context transaction, when
// there is one, so that a failed statement in fn rolls back only fn's writes
// and leaves the transaction usable: an audit row that cannot be written must
// not lose the status change committed with it.
func inSavepoint(ctx context.Context, fn func() error) error {
	tx := transactor.CurrentTx(ctx)
	if tx == nil {
		return fn()
	}
	if _, err := tx.ExecContext(ctx, "SAVEPOINT integration_audit"); err != nil {
		return err
	}
	if err := fn(); err != nil {
		if _, rollbackErr := tx.ExecContext(ctx, "ROLLBACK TO SAVEPOINT integration_audit"); rollbackErr != nil {
			return errors.Join(err, rollbackErr)
		}
		return err
	}
	_, err := tx.ExecContext(ctx, "RELEASE SAVEPOINT integration_audit")
	return err
}

func (s *integrationService) writeAuditLog(
	ctx context.Context,
	logger *slog.Logger,
	auditLog integration.AuditLog,
) {
	if auditLog.ID == "" {
		auditLog.GenerateID()
	}
	if auditLog.CreatedAt.IsZero() {
		auditLog.CreatedAt = time.Now()
	}
	if auditLog.Severity == "" {
		auditLog.Severity = integration.AuditSeverityInfo
	}
	if auditLog.Message == "" {
		auditLog.Message = "Integration activity recorded"
	}

	auditErr := inSavepoint(ctx, func() error {
		_, err := s.auditLogRepo.Create(ctx, auditLog)
		return err
	})
	if auditErr != nil {
		logger.ErrorContext(ctx, "failed to create integration audit log",
			log.Err(auditErr),
			slog.String("integration_instance_id", auditLog.IntegrationInstanceID),
			slog.String("action", auditLog.Action),
		)
	}
}

// executeCommands delegates each canonical command to the owning provider for
// execution. The provider is responsible for dispatching unknown command types.
func (s *integrationService) executeCommands(
	ctx context.Context,
	logger *slog.Logger,
	prov provider.WebhookIngestor,
	instance *integration.Instance,
	commands []provider.Command,
) error {
	for _, cmd := range commands {
		if err := prov.ExecuteCommand(ctx, logger, instance, cmd); err != nil {
			return err
		}
	}
	return nil
}

func (s *integrationService) executeCommandsInBatches(
	ctx context.Context,
	logger *slog.Logger,
	prov provider.WebhookIngestor,
	instance *integration.Instance,
	commands []provider.Command,
	batchSize int,
) (int, error) {
	if len(commands) == 0 {
		return 0, nil
	}
	if batchSize <= 0 {
		batchSize = len(commands)
	}

	batchesProcessed := 0
	for start := 0; start < len(commands); start += batchSize {
		end := min(start+batchSize, len(commands))

		batchIndex := batchesProcessed + 1
		batchCommands := commands[start:end]

		txErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
			if err := s.executeCommands(txCtx, logger, prov, instance, batchCommands); err != nil {
				return err
			}

			s.writeAuditLog(txCtx, logger, integration.AuditLog{
				IntegrationInstanceID: instance.ID,
				Action:                integration.AuditActionReconcileBatch,
				Severity:              integration.AuditSeverityInfo,
				Message:               "Integration reconciliation batch processed",
				MetadataJSON: provider.MustMarshalJSON(map[string]any{
					"batch_index": batchIndex,
					"batch_size":  len(batchCommands),
					"range_start": start,
					"range_end":   end,
				}),
			})

			return nil
		})
		if txErr != nil {
			// The batch transaction rolled back: record the failed command in
			// its own transaction so the audit row survives.
			if auditErr := s.transactor.InTx(ctx, func(txCtx context.Context) error {
				s.writeFailureAudit(txCtx, logger, txErr)
				return nil
			}); auditErr != nil {
				logger.ErrorContext(ctx, "failed to persist reconcile failure audit", log.Err(auditErr))
			}
			return batchesProcessed, txErr
		}

		batchesProcessed++
		logger.InfoContext(ctx, "integration reconciliation batch committed",
			slog.String("integration_instance_id", instance.ID),
			slog.Int("batch_index", batchIndex),
			slog.Int("batch_size", len(batchCommands)),
			slog.Int("commands_total", len(commands)),
		)
	}

	return batchesProcessed, nil
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

func extractExternalEventID(
	providerType integration.ProviderType,
	headers map[string]string,
) (string, error) {
	if providerType == integration.ProviderTypeClerk {
		externalEventID := headers["svix-id"]
		if externalEventID == "" {
			return "", errors.New("missing svix-id header")
		}
		return externalEventID, nil
	}

	return ids.MustNew("evt"), nil
}

// newInvalidConfigError creates a standardized bad-request error for invalid
// provider configuration.
func newInvalidConfigError(cause error) error {
	return fault.BadRequest(
		"INTEGRATION_INVALID_CONFIG",
		fmt.Sprintf("Invalid provider config: %s", cause.Error()),
	)
}
