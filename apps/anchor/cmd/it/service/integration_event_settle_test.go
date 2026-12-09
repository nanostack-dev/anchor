package service_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/nanostack-dev/pgkit/queue"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"anchor/internal/domain/integration"
)

// integrationWebhookQueue is the queue the App's integration worker claims
// from and the stranded-event sweep checks.
const integrationWebhookQueue = "integration-webhooks"

// givenStoredClerkEvent stores a verified Clerk webhook event naming userID,
// as webhook ingress does, with no queue job.
func givenStoredClerkEvent(
	t *testing.T, instanceID, eventType, userID string, status integration.EventStatus,
) integration.Event {
	t.Helper()
	payload, err := json.Marshal(map[string]any{
		"object": "event",
		"type":   eventType,
		"data":   map[string]any{"id": userID},
	})
	require.NoError(t, err)
	event := integration.Event{
		IntegrationInstanceID: instanceID,
		ExternalEventID:       "msg_" + uuid.NewString(),
		EventType:             eventType,
		PayloadJSON:           payload,
		HeadersJSON:           []byte(`{}`),
		Status:                status,
	}
	event.GenerateID()
	created, err := IntegrationEventRepo.CreateInternal(t.Context(), event)
	require.NoError(t, err)
	return created
}

func eventJobPayload(t *testing.T, eventID string) []byte {
	t.Helper()
	payload, err := json.Marshal(map[string]string{"event_id": eventID})
	require.NoError(t, err)
	return payload
}

// givenClaimedEventJob enqueues the event's job on a queue of its own, which
// the App's worker does not claim from, and claims it as a worker would.
func givenClaimedEventJob(t *testing.T, eventID string) *queue.Job {
	t.Helper()
	queueName := integrationWebhookQueue + "-test-" + uuid.NewString()
	_, err := Queue.Enqueue(t.Context(), queue.EnqueueParams{
		QueueName:   queueName,
		Payload:     eventJobPayload(t, eventID),
		MaxAttempts: 6,
	})
	require.NoError(t, err)
	job, found, err := Queue.Claim(t.Context(), queueName, "integration-event-settle-test")
	require.NoError(t, err)
	require.True(t, found)
	require.Equal(t, 1, job.Attempts)
	return job
}

func eventStatus(t *testing.T, eventID string) integration.EventStatus {
	t.Helper()
	var status string
	require.NoError(t, TestDB.QueryRowContext(
		t.Context(), `SELECT status FROM integration_events WHERE id = $1`, eventID,
	).Scan(&status))
	return integration.EventStatus(status)
}

func queueJobState(t *testing.T, jobID int64) (string, int) {
	t.Helper()
	var (
		status   string
		attempts int
	)
	require.NoError(t, TestDB.QueryRowContext(
		t.Context(), `SELECT status, attempts FROM pgqueue_jobs WHERE id = $1`, jobID,
	).Scan(&status, &attempts))
	return status, attempts
}

func TestIntegrationEventSettling(t *testing.T) {
	t.Run("An attempt that finds its event settled by another attempt leaves it processed", func(t *testing.T) {
		ctx := GivenATenantAndProduct(t)
		inst := givenClerkInstance(t, ctx.Tenant.ID, ctx.Product.ID)
		// A worker whose claim was reaped processed the event; this attempt
		// holds the next claim and would fail if it ran the event again.
		event := givenStoredClerkEvent(
			t, inst.ID, "user.created", "user_"+uuid.NewString(), integration.EventStatusProcessed,
		)
		_, err := TestDB.ExecContext(
			t.Context(), `UPDATE integration_instances SET is_enabled = false WHERE id = $1`, inst.ID,
		)
		require.NoError(t, err)

		err = IntegrationService.ProcessQueueJob(t.Context(), queue.Job{
			Payload:     eventJobPayload(t, event.ID),
			Attempts:    2,
			MaxAttempts: 6,
		})

		require.NoError(t, err)
		assert.Equal(t, integration.EventStatusProcessed, eventStatus(t, event.ID))
	})

	t.Run("An attempt the shutdown interrupts before reading its event hands its job back", func(t *testing.T) {
		ctx := GivenATenantAndProduct(t)
		inst := givenClerkInstance(t, ctx.Tenant.ID, ctx.Product.ID)
		event := givenStoredClerkEvent(
			t, inst.ID, "user.created", "user_"+uuid.NewString(), integration.EventStatusPending,
		)
		job := givenClaimedEventJob(t, event.ID)

		stopped, stop := context.WithCancel(t.Context())
		stop()
		err := IntegrationService.ProcessQueueJob(stopped, *job)

		assert.True(t, queue.IsHandled(err), "the attempt must settle its job itself, got %v", err)
		status, attempts := queueJobState(t, job.ID)
		assert.Equal(t, "pending", status)
		assert.Equal(t, 0, attempts, "a shutdown must not spend an attempt")
		assert.Equal(t, integration.EventStatusPending, eventStatus(t, event.ID))
	})

	t.Run("An attempt the shutdown interrupts mid-transaction hands its job back", func(t *testing.T) {
		ctx := GivenATenantAndProduct(t)
		inst := givenClerkInstance(t, ctx.Tenant.ID, ctx.Product.ID)
		event := givenStoredClerkEvent(
			t, inst.ID, "user.created", "user_"+uuid.NewString(), integration.EventStatusPending,
		)
		job := givenClaimedEventJob(t, event.ID)

		// Hold the event's row so the attempt's command transaction waits on
		// it, then stop the worker.
		holder, err := TestDB.BeginTx(t.Context(), nil)
		require.NoError(t, err)
		defer func() { _ = holder.Rollback() }()
		_, err = holder.ExecContext(t.Context(), `SELECT id FROM integration_events WHERE id = $1 FOR UPDATE`, event.ID)
		require.NoError(t, err)

		running, stop := context.WithCancel(t.Context())
		defer stop()
		result := make(chan error, 1)
		go func() { result <- IntegrationService.ProcessQueueJob(running, *job) }()

		require.Eventually(t, func() bool {
			return waitsOnEventUpdate(t)
		}, 10*time.Second, 20*time.Millisecond)
		stop()

		var processErr error
		select {
		case processErr = <-result:
		case <-time.After(15 * time.Second):
			t.Fatal("the interrupted attempt did not return")
		}
		require.NoError(t, holder.Rollback())

		assert.True(t, queue.IsHandled(processErr), "the attempt must settle its job itself, got %v", processErr)
		status, attempts := queueJobState(t, job.ID)
		assert.Equal(t, "pending", status)
		assert.Equal(t, 0, attempts, "a shutdown must not spend an attempt")
		assert.Equal(t, integration.EventStatusPending, eventStatus(t, event.ID))
	})

	t.Run("The sweep fails an event whose job ended and leaves one whose job will run", func(t *testing.T) {
		ctx := GivenATenantAndProduct(t)
		inst := givenClerkInstance(t, ctx.Tenant.ID, ctx.Product.ID)
		later := time.Now().Add(time.Hour)

		// The job spent its attempts while the event still read PENDING: a
		// failed read or an unrecorded failure on its last attempt.
		stranded := givenStoredClerkEvent(
			t, inst.ID, "user.created", "user_"+uuid.NewString(), integration.EventStatusPending,
		)
		strandedJobID, err := Queue.Enqueue(t.Context(), queue.EnqueueParams{
			QueueName:   integrationWebhookQueue,
			Payload:     eventJobPayload(t, stranded.ID),
			AvailableAt: &later,
			MaxAttempts: 6,
		})
		require.NoError(t, err)
		_, err = TestDB.ExecContext(
			t.Context(),
			`UPDATE pgqueue_jobs SET status = 'failed', attempts = 6, done_at = NOW() WHERE id = $1`,
			strandedJobID,
		)
		require.NoError(t, err)

		// This one's job is pending: it will still settle its event.
		waiting := givenStoredClerkEvent(
			t, inst.ID, "user.updated", "user_"+uuid.NewString(), integration.EventStatusPending,
		)
		waitingJobID, err := Queue.Enqueue(t.Context(), queue.EnqueueParams{
			QueueName:   integrationWebhookQueue,
			Payload:     eventJobPayload(t, waiting.ID),
			AvailableAt: &later,
			MaxAttempts: 6,
		})
		require.NoError(t, err)
		t.Cleanup(func() {
			_, _ = TestDB.ExecContext(context.Background(), `DELETE FROM pgqueue_jobs WHERE id = $1`, waitingJobID)
		})

		swept, err := IntegrationService.SweepStrandedEvents(t.Context())

		require.NoError(t, err)
		assert.GreaterOrEqual(t, swept, 1)
		assert.Equal(t, integration.EventStatusFailed, eventStatus(t, stranded.ID))
		assert.Equal(t, integration.EventStatusPending, eventStatus(t, waiting.ID))

		var audits int
		require.NoError(t, TestDB.QueryRowContext(
			t.Context(),
			`SELECT COUNT(*) FROM integration_audit_logs
			 WHERE integration_instance_id = $1
			   AND action = $2
			   AND severity = $3
			   AND metadata_json->>'event_id' = $4`,
			inst.ID,
			string(integration.AuditActionWebhookFailed),
			string(integration.AuditSeverityError),
			stranded.ID,
		).Scan(&audits))
		assert.Equal(t, 1, audits, "a swept event must leave an error audit row")
	})
}

// waitsOnEventUpdate reports whether a session waits on a lock while it
// updates an integration event.
func waitsOnEventUpdate(t *testing.T) bool {
	t.Helper()
	var waiting sql.NullInt64
	err := TestDB.QueryRowContext(
		t.Context(),
		`SELECT COUNT(*) FROM pg_stat_activity
		 WHERE datname = current_database()
		   AND wait_event_type = 'Lock'
		   AND query ILIKE '%UPDATE%integration_events%'
		   AND state = 'active'`,
	).Scan(&waiting)
	require.NoError(t, err)
	return waiting.Int64 > 0
}
