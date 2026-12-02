# ADR-0027: Email sends dispatch from a queue with bounded retries

**Status:** Proposed (drafted by the grafana-watch routine for review; Anchor maintainers decide)

## Context

`POST /v1/products/{id}/email/sends` creates a send record and then talks to the product's SMTP relay before it answers. Since anchor#402 the dispatch runs on a context detached from the request and bounded to 60 s (`emailDispatchTimeout`), so a caller that hangs up no longer cancels delivery. The relay is still the caller's wait and the caller's failure:

- A relay that answers slowly holds the request (an 11 s AUTH reply was seen; sends of 8–13 s are routine on dev).
- A transient relay failure answers `500 EMAIL_DELIVERY_FAILED`. The provider retries once inside the request (4yz AUTH reply since anchor#395; any 4yz reply or dropped connection before the end-of-data reply since anchor#430). After that, the caller's own retry is the only retry, and it re-dispatches the `FAILED` row.
- The send ends `FAILED` behind an earlier `201` when the caller's resend found the record in flight (2026-11-20).

The class has repeated three times: the [2026-11-17 postmortem](../postmortems/2026-11-17-smtp-auth-transient-not-retried.md) (relay `454` at AUTH, a gate flow red), its 2026-11-20 recurrence (request cancel), and [2026-12-02](../postmortems/2026-12-02-smtp-resets-failed-sends.md) (TCP resets at AUTH, RCPT TO and QUIT; one message delivered twice). Each fix widened the in-request retry. Action A3 of the first postmortem asked for this decision by 2026-12-01.

Anchor already delivers product events through the pgkit queue with a retry schedule, an endpoint breaker and a 410 rule ([ADR-0024](0024-event-delivery-retries-for-a-day-and-retires-endpoints-slowly.md), [product event delivery](../technical/product-event-delivery.md)). The send record already has `QUEUED`, `SENDING`, `SENT` and `FAILED` statuses (`internal/domain/email/send.go`).

## Decision

The send route writes the send record as `QUEUED` and enqueues a dispatch job in the same transaction, then answers `202 Accepted` with the record. A worker on the pgkit queue (`email-dispatch`) claims the job, moves the record to `SENDING`, runs one SMTP session and sets the final status.

- **Retry boundary.** A 4yz reply or a dropped connection before the relay answers the end of DATA is retried with backoff (for example 30 s, 2 min, 10 min, 30 min; then `FAILED`). A failure on the end-of-data reply is never retried: the relay may have accepted the message. A 5yz reply ends the send `FAILED` at once, with the reject code (today's `422 EMAIL_DELIVERY_REJECTED` case).
- **Delivered means accepted.** The record becomes `SENT` when the relay answers 250 to the end of DATA. A failed QUIT does not change that (anchor#431).
- **Idempotency.** The dedupe key keeps one record and one job per send. A resend of a `QUEUED`, `SENDING` or `SENT` record returns it unchanged; only a `FAILED` record can be re-enqueued, by an explicit resend.
- **Observability.** The worker logs a final failure at error with the SMTP step and code, and a retry at warn. A Grafana rule alerts on final failures in prod.

## Considered Options

- **Keep dispatch in the request; widen the in-request retry (today, anchor#430).** Cheapest. Every relay outage longer than one retry is still a caller 500, the caller's retry is the only backoff, and a slow relay is still the caller's wait. Each new failure mode needs another provider change.
- **Detached background goroutine after a 202, no queue.** Removes the wait, but a deploy or crash loses the in-flight send and there is no retry schedule or record of attempts. Rejected.
- **Queue with retries (this decision).** Reuses the product-event delivery machinery. Survives restarts. Changes the route's answer from a final outcome to an accepted request.

## Consequences

- **Contract change.** `201` with a final status becomes `202` with `QUEUED`. Callers that read the outcome must read the record (`POST …/email/sends/search` today, or a new `GET` by id) or a product event. Echopoint's failure-alert emails (per anchor#431), any other caller that reads the send status (to be inventoried), and the gate flows that assert `201` or `SENT` must change first, and released clients keep working only if the route keeps a compatibility mode until they ship (workspace cross-repo rules). This needs its own rollout plan.
- A send can now take minutes to reach the inbox during a relay outage instead of failing at once; flows that wait on an inbox already tolerate this.
- One more queue and worker to operate; it reuses the existing queue stats, retry gauges and alerts.
- The provider's in-request retry (anchor#430) stays as the first attempt's behaviour; the queue adds the retries after it.

## Open questions for review

1. Is `202` acceptable on the public route, or should the route keep `201` and add an opt-in `async` mode first?
2. Retry budget: four attempts over about 45 minutes, or the event-delivery schedule (a day)?
3. Do invitation emails need the synchronous outcome (to show "could not send" in the UI)?
