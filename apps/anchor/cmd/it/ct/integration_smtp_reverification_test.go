package ct_test

import (
	"context"
	"database/sql"
	"testing"
	"time"

	"github.com/nanostack-dev/pgkit/pgcron"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const smtpReverificationJob = "anchor.smtp_integration_verification"

// Every replica runs the SMTP integration verification, but they share one
// persisted due time: once the App ran its first pass, the schedule's next run
// is up to one interval (1h) away, and another replica that checks the same
// schedule finds it not due and probes nothing.
func TestSMTPReverificationSharesOneSchedule(t *testing.T) {
	t.Parallel()

	require.EventuallyWithT(t, func(c *assert.CollectT) {
		var seconds float64
		err := testDB.QueryRowContext(t.Context(),
			`SELECT EXTRACT(EPOCH FROM next_run_at - now()) FROM pgcron_schedules WHERE name = $1`,
			smtpReverificationJob,
		).Scan(&seconds)
		if !assert.NoError(c, err) {
			return
		}
		nextRunIn := time.Duration(seconds * float64(time.Second))
		assert.Positive(c, nextRunIn, "the first pass ran and advanced the schedule")
		assert.LessOrEqual(c, nextRunIn, time.Hour)
	}, 30*time.Second, 200*time.Millisecond)

	secondReplica, err := pgcron.Named(testDB, smtpReverificationJob).
		Every(time.Hour).
		DoTx(func(context.Context, *sql.Tx) error {
			t.Error("a second replica ran the SMTP verification before it was due")
			return nil
		})
	require.NoError(t, err)
	result, err := secondReplica.RunOnce(t.Context())
	require.NoError(t, err)
	assert.Contains(t, []pgcron.Outcome{pgcron.NotDue, pgcron.Busy}, result.Outcome)
}
