package ct_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// The pool is lib/pq, which pgkit cannot listen with: without a listener of
// its own, a worker falls back to its rescan and delivers up to 5 s late.
func TestQueueWorkersListenForNewJobs(t *testing.T) {
	t.Parallel()
	require.Eventually(t, func() bool {
		var listeners int
		err := testDB.QueryRowContext(context.Background(), `
			SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND query ILIKE 'listen%pgqueue_jobs%'`).Scan(&listeners)
		return err == nil && listeners > 0
	}, 10*time.Second, 100*time.Millisecond, "no session listens for queue jobs")
}
