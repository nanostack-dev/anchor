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

func TestAJobThatRanOutOfAttemptsIsLoggedAsAnError(t *testing.T) {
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

	t.Run("A delivery that ran out of attempts is logged as an error", func(t *testing.T) {
		t.Parallel()
		line := logged(failedJob("events: delivery status 503"))

		require.Equal(t, "ERROR", line["level"])
		require.Equal(t, "product event delivery permanently failed", line["msg"])
		require.Equal(t, "prd_test", line["product_id"])
		require.Equal(t, "events: delivery status 503", line["last_error"])
	})
}

func TestARefusedEndpointAddressCompletesTheJobWithAWarning(t *testing.T) {
	t.Parallel()

	server, hits := countingServer(t, http.StatusOK)
	target := goneTarget(strings.Replace(server.URL, "127.0.0.1", "localhost", 1) + "/hooks")
	store := &fakeEndpointStore{url: target.URL}
	var buf bytes.Buffer

	err := events.DeliverLoggedForTest(context.Background(), slog.New(slog.NewJSONHandler(&buf, nil)),
		fakeEndpoints{target: target}, store, events.DeliveryClientForTest(false), "prd_test",
		events.DeliveryRulesForTest{})

	require.NoError(t, err)
	require.Zero(t, hits.Load())
	require.EqualValues(t, 1, store.failures, "the refused call still counts as a failed call")
	lines := strings.Split(strings.TrimSpace(buf.String()), "\n")
	require.Len(t, lines, 1)
	var line map[string]any
	require.NoError(t, json.Unmarshal([]byte(lines[0]), &line))
	require.Equal(t, "WARN", line["level"])
	require.Equal(t, "product event delivery refused: the endpoint address is not public", line["msg"])
	require.Equal(t, "prd_test", line["product_id"])
	require.Equal(t, "pevt_test", line["event_id"])
	require.Equal(t, "localhost", line["host"])
	require.NotContains(t, buf.String(), "/hooks")
}
