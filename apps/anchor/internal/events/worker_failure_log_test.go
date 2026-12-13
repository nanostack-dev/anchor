package events_test

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/nanostack-dev/pgkit/queue"
	"github.com/stretchr/testify/require"

	"anchor/internal/events"
)

func TestAJobThatFailedForGoodIsLoggedByItsCause(t *testing.T) {
	t.Parallel()

	failedJob := func(cause string) queue.Job {
		payload, err := json.Marshal(map[string]string{"event_id": "evt_test", "product_id": "prd_test"})
		require.NoError(t, err)
		return queue.Job{
			ID:        7,
			Attempts:  1,
			Payload:   payload,
			Status:    queue.StatusFailed,
			LastError: sql.NullString{String: cause, Valid: true},
		}
	}
	logged := func(job queue.Job) map[string]any {
		var buf bytes.Buffer
		events.LogPermanentFailureForTest(context.Background(), slog.New(slog.NewJSONHandler(&buf, nil)), job)
		var line map[string]any
		require.NoError(t, json.Unmarshal(buf.Bytes(), &line))
		return line
	}

	t.Run("An endpoint whose address is not public is the Product's configuration, logged as a warning", func(t *testing.T) {
		t.Parallel()
		server, _ := countingServer(t, http.StatusOK)
		target := goneTarget(strings.Replace(server.URL, "127.0.0.1", "localhost", 1))
		refused := events.DeliverForTest(context.Background(), fakeEndpoints{target: target},
			&fakeEndpointStore{url: target.URL}, events.DeliveryClientForTest(false), "prd_test")
		require.True(t, queue.IsNonRetryable(refused))

		line := logged(failedJob(refused.Error()))

		require.Equal(t, "WARN", line["level"])
		require.Equal(t, "product event delivery refused: the endpoint address is not public", line["msg"])
		require.Equal(t, "prd_test", line["product_id"])
		require.Equal(t, "evt_test", line["event_id"])
	})

	t.Run("A delivery that ran out of attempts is logged as an error", func(t *testing.T) {
		t.Parallel()
		line := logged(failedJob("events: delivery status 503"))

		require.Equal(t, "ERROR", line["level"])
		require.Equal(t, "product event delivery permanently failed", line["msg"])
		require.Equal(t, "prd_test", line["product_id"])
		require.Equal(t, "events: delivery status 503", line["last_error"])
	})
}
