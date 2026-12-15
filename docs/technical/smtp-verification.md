# SMTP integration verification lifecycle

Outbound SMTP integration instances implement `provider.ConnectionVerifier` and must pass a live connection check before reaching `ACTIVE`.

## State transitions

- **Create**: a new SMTP instance is saved as `CONFIGURING` (`is_enabled: true`) and an asynchronous verification run dials and authenticates against the configured host. On success it transitions to `ACTIVE`; on failure it transitions to `ERROR` with a sanitized `last_error`.
- **Config update (`config`)**:
  - When the instance is enabled, every config save sets status to `CONFIGURING`, clears `last_error`, and starts a fresh verification run before returning to `ACTIVE` or `ERROR`.
  - When the instance is disabled (`is_enabled: false`, including `{is_enabled: false, config}` in one request), the config is validated and saved, status stays `INACTIVE`, and no verification runs.
- **Enable / disable (`is_enabled`)**:
  - Setting `is_enabled: false` sets status to `INACTIVE` and cancels any in-flight verification on the handling replica.
  - Setting `is_enabled: true` on any non-`ACTIVE` SMTP instance (`INACTIVE`, `ERROR`, or `CONFIGURING`) sets status to `CONFIGURING`, clears `last_error`, and starts a fresh verification run. Sending `is_enabled: true` on an `ERROR` instance acts as an explicit verification retry.
- **Webhook secret (`webhook_secret`)**: SMTP does not implement `provider.WebhookIngestor`. Sending any non-null `webhook_secret` is refused with `400 INTEGRATION_WEBHOOK_SECRET_UNSUPPORTED` and never mutates status.

## Stale-run guard across replicas

`verifyAndActivate` (`apps/anchor/internal/service/integration_service.go`) persists its outcome through `IntegrationInstanceRepository.ApplyVerificationResult`, which updates only `status`, `last_error`, and `updated_at` conditioned on:

```sql
WHERE id = $1
  AND platform_tenant_id = $2
  AND status = 'CONFIGURING'
  AND is_enabled IS TRUE
  AND updated_at = $3 -- updated_at of the snapshot passed to this run
```

If an instance is deleted, disabled, or updated to a newer config on any replica while a verification run is in flight, the stale run matches zero rows and leaves the newer row untouched. Any `UpdateInstance` write that leaves an enabled `ConnectionVerifier` in `CONFIGURING` (including an empty `{}` update while verification is in flight) starts a fresh verification run keyed to the new `updated_at` so the instance cannot strand in `CONFIGURING`.

## Scheduled re-verification

A credential can stop working outside Anchor while the instance stays `ACTIVE`: on 2026-12-15 prod's AWS SES SMTP credentials were refused (`535 Authentication Credentials Invalid`), and with about one send a day nothing showed it until a send answered `500 EMAIL_DELIVERY_FAILED` ([postmortem](../postmortems/2026-12-15-prod-ses-smtp-credentials-rejected.md)). `SMTPVerification` ([`smtp_verification.go`](../../apps/anchor/internal/service/smtp_verification.go)) runs `VerifyConnection` again for every SMTP instance a send would use, so a dead credential pages before a customer email is lost.

- **Which instances:** `is_enabled` and `ACTIVE`, the same condition the send path checks. A disabled, `ERROR` or `CONFIGURING` instance already shows its state, and an instance the tenant left in `ERROR` would otherwise log an error every hour. Other providers are never probed.
- **Interval:** `integration.smtp_verification_interval` (`INTEGRATION_SMTP_VERIFICATION_INTERVAL`, default `1h`). A value that is not positive logs a warning and uses the default.
- **One replica per interval:** every replica runs the job, but they share one persisted due time through pgkit [`pgcron`](https://github.com/nanostack-dev/pgkit/tree/main/pgcron) (table `pgcron_schedules`, migration `000080`, row `anchor.smtp_integration_verification`). The schedule's transaction only advances the due time; the probes run after it commits, so no SMTP dial holds a database connection. A new row is due at once, so the first pass runs at the first start after deploy; later restarts keep the cadence. A replica that dies during the probes skips that pass until the next interval. pgcron replaces the self-rescheduling queue chain of the [Clerk reconcile scheduler](clerk-reconcile-scheduler.md) here: it has no chain to fork or lose ([ADR-0020](../adr/0020-self-rescheduling-jobs-collapse-duplicates.md)).
- **Each probe:** capped by `integrationVerificationTimeout` (30 s). A failed probe is retried once after 30 s, so a relay's transient refusal (Proton's `454` at AUTH, see [Send retries](#send-retries)) does not page.
- **Outcome:** when both probes fail, the job logs `smtp integration verification failed` at error with `product_id`, `instance_id` and the sanitized error `VerifyConnection` returns (it names the failed step, never the config or the relay's reply; the reply is at debug in the provider's own log). The Grafana `Log error` alert pages within 5 minutes. A success logs only at debug.
- **Log only:** the job never changes the instance's status or `last_error`, the API answers or the send path, so a probe that fails for a transient reason can never block email. It logs again every interval until the credential is fixed. Changing the status from a probe would be a separate design.

Diagnose: `pgcron_schedules.next_run_at` for `anchor.smtp_integration_verification` should be less than one interval ahead; `smtp integration verification schedule failed` at error means the schedule itself could not run. Tests: `TestVerifySMTPIntegrations*` ([`smtp_verification_test.go`](../../apps/anchor/internal/service/smtp_verification_test.go)) and `TestSMTPReverificationSharesOneSchedule` ([CT](../../apps/anchor/cmd/it/ct/integration_smtp_reverification_test.go)).

## Send retries

`Provider.Send` (`apps/anchor/internal/integration/provider/smtp/provider.go`) runs one SMTP session and retries it once, on a fresh connection after one second, when it fails before the relay answers the end of the message data with:

- a transient 4yz reply to AUTH, MAIL FROM, RCPT TO or DATA, or
- a dropped connection (TCP reset, broken pipe, EOF) at any step up to that reply, EHLO included: `newClient` sends EHLO eagerly because `smtp.Client.Extension` drops its error.

The relay has not accepted the message before that reply, so the retry cannot send it twice. A failure on the end-of-data reply (`endOfDataError`) is ambiguous and never retried. A 5xx reply and a refused non-public address are never retried. After the relay accepted the message, a failed QUIT is logged as a warning and the send succeeds.

Proton's relay (`smtp.protonmail.ch:587`, used by the dev product) answered `454 4.7.0 Temporary authentication failure: Connection lost to authentication server` 7 times in the week to 2026-12-02 and sometimes resets the connection at AUTH or RCPT TO. Before anchor#395 the 454 failed the send; until 2026-12-02 a reset failed it, and a reset on QUIT marked a delivered message `FAILED` and answered 500. Tests: `provider_send_retry_test.go`.
