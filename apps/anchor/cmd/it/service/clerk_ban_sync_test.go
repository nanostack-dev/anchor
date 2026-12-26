package service_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/nanostack-dev/pgkit/pglock"
	"github.com/nanostack-dev/pgkit/queue"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"anchor/internal/domain/integration"
	productuser "anchor/internal/domain/product/user"
	"anchor/internal/integration/provider"
	"anchor/internal/integration/provider/clerk"
	"anchor/internal/service"
)

// fakeClerk stands in for the Clerk Backend API: it records every ban call
// and answers each with the status the test set.
type fakeClerk struct {
	mu     sync.Mutex
	status int
	calls  []string
}

func (f *fakeClerk) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	f.calls = append(f.calls, r.Method+" "+r.URL.Path)
	status := f.status
	f.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if status == http.StatusOK {
		_, _ = w.Write([]byte(`{"object":"user","id":"user_x"}`))
		return
	}
	_, _ = w.Write([]byte(`{"errors":[{"code":"error","message":"fake clerk"}]}`))
}

func (f *fakeClerk) answer(status int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.status = status
}

func (f *fakeClerk) recorded() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.calls...)
}

type banSyncWorld struct {
	sync      *service.ClerkBanSync
	clerk     *fakeClerk
	productID string
	instance  *integration.Instance
}

// newBanSyncWorld builds the job on a Clerk provider of its own, pointed at a
// fake Clerk, so it never reaches the real API nor races other tests.
func newBanSyncWorld(t *testing.T, apiKey string) banSyncWorld {
	t.Helper()
	ctx := GivenATenantAndProduct(t)
	fake := &fakeClerk{status: http.StatusOK}
	srv := httptest.NewServer(http.HandlerFunc(fake.serve))
	t.Cleanup(srv.Close)

	clerkProvider := clerk.NewProvider(ProductUserRepo, IntegrationAuditLogRepo, RoleAssignmentService, nil, nil,
		Transactor, TestLogger)
	clerkProvider.OverrideEndpointForTesting(srv.URL+"/v1", srv.Client())
	lock, err := pglock.New(TestDB)
	require.NoError(t, err)
	banSync, err := service.NewClerkBanSync(ProductUserRepo, IntegrationInstanceRepo, IntegrationAuditLogRepo,
		provider.NewRegistry([]provider.Provider{clerkProvider}), lock, Queue, TestLogger)
	require.NoError(t, err)

	instance := givenClerkInstance(t, ctx.Tenant.ID, ctx.Product.ID)
	if apiKey != "" {
		config, marshalErr := json.Marshal(clerk.Config{APIKey: apiKey})
		require.NoError(t, marshalErr)
		_, err = TestDB.ExecContext(t.Context(),
			`UPDATE integration_instances SET config_json = $1 WHERE id = $2`, config, instance.ID)
		require.NoError(t, err)
	}
	return banSyncWorld{sync: banSync, clerk: fake, productID: ctx.Product.ID, instance: instance}
}

// givenSuspendedUser creates a suspended product user, with externalID when
// it is not empty.
func (w banSyncWorld) givenSuspendedUser(t *testing.T, externalID string) productuser.ProductUser {
	t.Helper()
	u := productuser.ProductUser{
		ProductID: w.productID,
		Email:     "ban-" + uuid.NewString() + "@example.com",
		Name:      "Ban Sync",
		Status:    productuser.ProductUserStatusSuspended,
	}
	if externalID != "" {
		u.ExternalID = &externalID
	}
	u.GenerateID()
	created, err := ProductUserRepo.Create(t.Context(), u)
	require.NoError(t, err)
	return created
}

func (w banSyncWorld) job(t *testing.T, productUserID string, enqueuedAt time.Time, attempts int) queue.Job {
	t.Helper()
	payload, err := json.Marshal(map[string]any{
		"product_id": w.productID, "product_user_id": productUserID, "enqueued_at": enqueuedAt,
	})
	require.NoError(t, err)
	return queue.Job{
		ID: -1, QueueName: service.ClerkBanSyncQueueName, Payload: payload,
		Attempts: attempts, MaxAttempts: 400, CreatedAt: enqueuedAt,
	}
}

func (w banSyncWorld) auditSeverities(t *testing.T) []string {
	t.Helper()
	rows, err := TestDB.QueryContext(t.Context(), `
		SELECT severity FROM integration_audit_logs
		WHERE integration_instance_id = $1 AND action = $2 ORDER BY created_at`,
		w.instance.ID, integration.AuditActionBanSync)
	require.NoError(t, err)
	defer rows.Close()
	var severities []string
	for rows.Next() {
		var severity string
		require.NoError(t, rows.Scan(&severity))
		severities = append(severities, severity)
	}
	require.NoError(t, rows.Err())
	return severities
}

func TestClerkBanSync(t *testing.T) {
	t.Parallel()
	const fakeKey = "sk_test_fake_ban_sync"

	t.Run("A suspended user is banned in Clerk with the product's key", func(t *testing.T) {
		t.Parallel()
		w := newBanSyncWorld(t, fakeKey)
		externalID := "user_" + uuid.NewString()
		u := w.givenSuspendedUser(t, externalID)

		require.NoError(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 1)))

		assert.Equal(t, []string{"POST /v1/users/" + externalID + "/ban"}, w.clerk.recorded())
		assert.Equal(t, []string{string(integration.AuditSeveritySuccess)}, w.auditSeverities(t))
	})

	t.Run("An active user is unbanned, so suspend then reactivate ends unbanned", func(t *testing.T) {
		t.Parallel()
		w := newBanSyncWorld(t, fakeKey)
		externalID := "user_" + uuid.NewString()
		u := w.givenSuspendedUser(t, externalID)
		// The suspend's job runs after the reactivate committed: it reads the
		// current status, not the one it was queued for.
		_, err := ProductUserRepo.SetStatus(t.Context(), w.productID, u.ID, productuser.ProductUserStatusActive)
		require.NoError(t, err)

		require.NoError(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 1)))
		require.NoError(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 1)))

		assert.Equal(t, []string{
			"POST /v1/users/" + externalID + "/unban",
			"POST /v1/users/" + externalID + "/unban",
		}, w.clerk.recorded())
	})

	t.Run("Nothing is called without an API key, an external ID or a Clerk integration", func(t *testing.T) {
		t.Parallel()
		withoutKey := newBanSyncWorld(t, "")
		u := withoutKey.givenSuspendedUser(t, "user_"+uuid.NewString())
		require.NoError(t, withoutKey.sync.ProcessQueueJob(t.Context(), withoutKey.job(t, u.ID, time.Now(), 1)))
		assert.Empty(t, withoutKey.clerk.recorded())

		withKey := newBanSyncWorld(t, fakeKey)
		noExternal := withKey.givenSuspendedUser(t, "")
		require.NoError(t, withKey.sync.ProcessQueueJob(t.Context(), withKey.job(t, noExternal.ID, time.Now(), 1)))
		assert.Empty(t, withKey.clerk.recorded())
		assert.Empty(t, withKey.auditSeverities(t))

		otherProduct := GivenATenantAndProduct(t)
		stranger := productuser.ProductUser{
			ProductID: otherProduct.Product.ID, Email: "ban-" + uuid.NewString() + "@example.com",
			Status: productuser.ProductUserStatusSuspended, ExternalID: new("user_" + uuid.NewString()),
		}
		stranger.GenerateID()
		_, err := ProductUserRepo.Create(t.Context(), stranger)
		require.NoError(t, err)
		job := withKey.job(t, stranger.ID, time.Now(), 1)
		job.Payload, err = json.Marshal(map[string]any{
			"product_id": otherProduct.Product.ID, "product_user_id": stranger.ID, "enqueued_at": time.Now(),
		})
		require.NoError(t, err)
		require.NoError(t, withKey.sync.ProcessQueueJob(t.Context(), job))
		assert.Empty(t, withKey.clerk.recorded(), "a product without a Clerk integration has nothing to sync")
	})

	t.Run("A user Clerk does not know completes with a warning", func(t *testing.T) {
		t.Parallel()
		w := newBanSyncWorld(t, fakeKey)
		w.clerk.answer(http.StatusNotFound)
		u := w.givenSuspendedUser(t, "user_"+uuid.NewString())

		require.NoError(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 1)))

		assert.Equal(t, []string{string(integration.AuditSeverityWarning)}, w.auditSeverities(t))
	})

	t.Run("A Clerk plan without user bans completes with a warning", func(t *testing.T) {
		t.Parallel()
		w := newBanSyncWorld(t, fakeKey)
		w.clerk.answer(http.StatusPaymentRequired)
		u := w.givenSuspendedUser(t, "user_"+uuid.NewString())

		require.NoError(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 1)))

		assert.Equal(t, []string{string(integration.AuditSeverityWarning)}, w.auditSeverities(t))
	})

	t.Run("A Clerk outage retries within a day and gives up with an error after it", func(t *testing.T) {
		t.Parallel()
		w := newBanSyncWorld(t, fakeKey)
		w.clerk.answer(http.StatusServiceUnavailable)
		u := w.givenSuspendedUser(t, "user_"+uuid.NewString())

		require.Error(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 3)), "a 503 retries")
		w.clerk.answer(http.StatusTooManyRequests)
		require.Error(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 4)), "a 429 retries")
		assert.Empty(t, w.auditSeverities(t), "a retry writes no audit entry")

		w.clerk.answer(http.StatusBadGateway)
		dayOld := time.Now().Add(-25 * time.Hour)
		require.NoError(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, dayOld, 300)))

		assert.Equal(t, []string{string(integration.AuditSeverityError)}, w.auditSeverities(t))
	})

	t.Run("A refusal a retry cannot change completes with an error", func(t *testing.T) {
		t.Parallel()
		w := newBanSyncWorld(t, fakeKey)
		w.clerk.answer(http.StatusUnauthorized)
		u := w.givenSuspendedUser(t, "user_"+uuid.NewString())

		require.NoError(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 1)))

		assert.Equal(t, []string{string(integration.AuditSeverityError)}, w.auditSeverities(t))
	})

	t.Run("A run deletes the user's other pending copies", func(t *testing.T) {
		t.Parallel()
		w := newBanSyncWorld(t, fakeKey)
		u := w.givenSuspendedUser(t, "user_"+uuid.NewString())
		// The copies wait an hour, so the suite's own worker never claims one
		// before this run sees it pending.
		later := time.Now().Add(time.Hour)
		payload, err := json.Marshal(map[string]any{
			"product_id": w.productID, "product_user_id": u.ID, "enqueued_at": time.Now(),
		})
		require.NoError(t, err)
		for range 3 {
			_, err = Queue.Enqueue(t.Context(), queue.EnqueueParams{
				QueueName: service.ClerkBanSyncQueueName, Payload: payload, AvailableAt: &later,
			})
			require.NoError(t, err)
		}

		require.NoError(t, w.sync.ProcessQueueJob(t.Context(), w.job(t, u.ID, time.Now(), 1)))

		var pending int
		require.NoError(t, TestDB.QueryRowContext(context.Background(), `
			SELECT COUNT(*) FROM pgqueue_jobs
			WHERE queue_name = $1 AND status = 'pending'
			  AND convert_from(payload, 'UTF8')::jsonb ->> 'product_user_id' = $2`,
			service.ClerkBanSyncQueueName, u.ID).Scan(&pending))
		assert.Zero(t, pending, "the run covers the copies queued before it read the status")
	})
}
