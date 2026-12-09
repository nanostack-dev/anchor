# Integration webhook events

How Anchor stores and processes an inbound integration webhook (today, Clerk's). The code is in [`integration_service.go`](../../apps/anchor/internal/service/integration_service.go) and [`integration_event_worker.go`](../../apps/anchor/internal/service/integration_event_worker.go); Clerk's ordering and reconcile rules are in [the Clerk reconcile scheduler](clerk-reconcile-scheduler.md) and [ADR-0026](../adr/0026-clerk-sync-event-ordering-and-tombstones.md).

## Path

1. Ingress verifies the signature with the instance's webhook secret, then stores the event `PENDING` and enqueues one pgkit job on `integration-webhooks` in the same transaction. An instance without a webhook secret refuses webhooks, so every stored event was verified.
2. A worker claims the job and runs the command transaction: the event moves `PENDING`/`PROCESSING` → `PROCESSING`, the provider's commands run, the event moves to `PROCESSED`, and the transaction commits.
3. If the command transaction fails, a second transaction records the attempt: the event goes back to `PENDING` and the queue retries the job, or, on the job's last attempt (6), the event becomes `FAILED` with an error audit row.

## Invariants

- **A processed event stays processed.** Every status write names the statuses it moves from (`TransitionStatusInternal`): `PROCESSED` is final. A worker whose claim the reaper took back (a handler blocked past the 2-minute visibility timeout) and the worker that claimed the job next can both hold it; whichever processes the event first wins, and the other skips it or drops its failure. `FAILED` is not final: a job replayed from the queue dashboard processes its failed event again.
- **A failed attempt is recorded even during a shutdown.** The second transaction runs on a context the shutdown does not cancel, bounded to 10 s, and returns its own error with the cause.
- **A shutdown does not spend an attempt.** An attempt the shutdown interrupts (while it reads the event or in its command transaction) hands the job back with `SnoozeTx`: due now, attempt refunded, event left `PENDING`.
- **An audit row cannot lose the status written with it.** Audit rows written inside a transaction use a savepoint, so a failed insert rolls back only the audit row.
- **No event stays unsettled without a job.** Every 5 minutes each replica's integration worker runs `SweepStrandedEvents`: events `PENDING` or `PROCESSING` with no `pending` or `processing` job on `integration-webhooks` become `FAILED` (100 per pass, rows another transaction holds skipped), each with a `WEBHOOK_PROCESSING_FAILED` error audit row, and the sweep logs an error. That catches a failed read or an unrecorded failure on the last attempt, and a job the reaper failed.

## Known limitations

- pgkit settles a job by id, not by claim: a worker whose claim was reaped can still Ack, Retry or Fail the job the next claim holds. The guarded event statuses keep the event right, but the job can end `done` while the next claim still runs, or go back to `pending` and run once more. The fix is a pgkit change (settle `WHERE claims = $claims`, as `Heartbeat`, `SnoozeTx` and `LockClaimTx` already do); until then pgkit logs `queue ack failed` for the losing claim.
- A swept or failed event is not retried on its own. Replay its job from the queue dashboard to process it again; for a Clerk instance with an API key, the next reconcile also repairs the user it named. Replaying the job of a `PROCESSED` event does nothing.
- The sweep reads pgkit's `pgqueue_jobs` table and relies on the job payload `{"event_id": ...}`.

## Diagnose

- Error log `integration events whose queue job ended without settling them were marked failed` lists the swept `event_ids`; their audit rows carry `error = its queue job ended without settling it`.
- Events still unsettled without a live job (what the next sweep will fail):

  ```sql
  SELECT e.id, e.event_type, e.status, e.updated_at
  FROM integration_events e
  WHERE e.status IN ('PENDING', 'PROCESSING')
    AND NOT EXISTS (
      SELECT 1 FROM pgqueue_jobs j
      WHERE j.queue_name = 'integration-webhooks'
        AND j.status IN ('pending', 'processing')
        AND convert_from(j.payload, 'UTF8')::jsonb ->> 'event_id' = e.id
    );
  ```

## Tests

`TestIntegrationEventSettling` in [`integration_event_settle_test.go`](../../apps/anchor/cmd/it/service/integration_event_settle_test.go) covers a processed event, both shutdown hand-backs, the sweep (also with its audit insert refused), and a replayed job; the CT `integration_clerk_event_*` tests cover the retry and failure audits.
