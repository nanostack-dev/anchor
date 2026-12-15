# Prod email sends failed: AWS SES rejected the stored SMTP credential (535)

## TL;DR

- **What happened:** On 2026-12-15 at 09:31Z, AWS SES refused the SMTP login of prod Anchor. Every prod Echopoint email send failed with 500 EMAIL_DELIVERY_FAILED.
- **Impact:** 4 scheduled-run failure alerts to the prod CI organization were lost. 0 external customer emails failed because no other prod send occurred. Every prod send fails until H1 is done.
- **Cause:** The SES SMTP credential stopped working between 2026-12-14T09:31Z and 2026-12-15T09:31Z, outside Anchor. The cause of that change is not known. The credential has no owner, no vault entry and no check between sends.
- **Fix:** Nothing stopped the impact yet. A human must issue a new SES SMTP credential and save it in the prod product integration (H1).
- **Still open:** H1 new SES credential, Alexis or infra owner, 2026-12-16. A2 hourly SMTP verification, routine, 2026-12-16. A3 vault entry and owner, infra owner, 2026-12-18. A4 decision on anchor#432, Anchor maintainers, 2026-12-18.

```mermaid
flowchart LR
  E0["Trigger: SES answers 535 to Anchor's SMTP AUTH<br/><small>09:31:09 · T+0s</small>"]
  E1["Detected: Grafana PROD 5xx + Log error fire in alerts-prod<br/><small>09:32:20 · T+1m 11s</small>"]
  E0 --> E1
  O0["OPEN: H1 Find why SES refused the credential (IAM key... (Alexis or infra owner (human, AWS access))"]
  O1["OPEN: A2 Anchor re-verifies every enabled SMTP integra... (Nanostack routine (grafana-watch))"]
  O2["OPEN: A3 Record the prod SES credential in the vault w... (Infra owner (human))"]
  O3["OPEN: A4 Decide ADR-0027 queued email dispatch with bo... (Anchor maintainers (human))"]
  E1 -.-> O0
  E1 -.-> O1
  E1 -.-> O2
  E1 -.-> O3
  class E0 problem
  class O0,O1,O2,O3 open
  classDef problem fill:#fdecea,stroke:#c2362f,stroke-width:2px,color:#4a1210
  classDef root fill:#e7f5ec,stroke:#1f7a45,stroke-width:2px,color:#0f3a20,font-weight:bold
  classDef open fill:#fff4d9,stroke:#9a6200,stroke-dasharray:5 4,color:#3f2a00
```

| | |
|---|---|
| **Date** | 2026-12-15 |
| **Severity** | SEV2 |
| **Status** | In review |
| **Service** | anchor |
| **Authors** | Nanostack routine (grafana-watch) |
| **Time to detect** | 1m 11s |

> Blameless: this document names systems, processes and missing guards, not people.

## Summary

On 2026-12-15 at 09:31Z AWS SES answered `535 Authentication Credentials Invalid` to every SMTP login from prod Anchor for the Echopoint product. Four `POST /v1/products/<id>/email/sends` calls answered 500 `EMAIL_DELIVERY_FAILED`, so four scheduled-run failure alerts for the prod CI organization were never delivered; Echopoint marks such an alert failed and does not retry it. Nothing in Anchor or infra changed between the last good send (2026-12-14T09:31Z) and the failure, so the credential stopped working outside our systems. The credential is set by hand in the product's SMTP integration, outside IaC and the secret vault, and Anchor verifies it only when the integration is saved, so a dead credential stays invisible until a real email is lost. Every prod email (invitations, failure alerts) fails until a human issues a new SES SMTP credential; Anchor now re-verifies SMTP integrations every hour so the next dead credential alerts before a send fails.

## Impact

Every email that prod Anchor sends for the Echopoint product fails from 2026-12-15T09:31Z until the credential is replaced: member invitations, scheduled-run failure alerts and email-budget notices. Observed: 4 failure-alert emails for the prod CI organization (the internal flow-suite org), lost for good. No external customer send was attempted in the window. Dev uses Proton SMTP and is not affected (556 sends answered 201 in the last 2 days).

- **4** prod sends answered 500 EMAIL_DELIVERY_FAILED
- **4** failure-alert emails lost, not retried
- **0** external customer sends attempted
- **1 per day** typical prod send rate, so the outage stays latent

## Trigger

The CI organization's daily monitor run failed at 09:26Z (known GitHub token 401, ledger row 140), and Echopoint sent its four failure alerts through Anchor at 09:31Z; the first SMTP login with the dead SES credential answered 535.

## Detection

Grafana `PROD · 5xx server errors` and `PROD · Log error` fired in Mattermost alerts-prod at 09:32:20Z, one minute after the first failure, and resolved at 09:37Z because no further send happened. Nobody acted on the firing; the grafana-watch routine triaged it at 15:0xZ. Detection was fast only because a send happened: the credential may have been dead for up to 24 h before that, and Anchor has no check between sends.

## Resolution

Open. Anchor cannot repair the credential: a human must issue a new AWS SES SMTP credential and save it at `/platform/<productId>/integration-smtp` in prod Anchor (the save re-verifies it and sets the integration ACTIVE), then send a test email. The routine shipped an hourly SMTP verification in Anchor so a dead credential logs an error within an hour.

## Timeline (UTC)

| Time | | Event |
|---|---|---|
| 02:01:47 | T−1d 07h | **Last Anchor merge before the incident (2d9b9a3d, CI only)** `/health` on api.tryanchor.dev reads 2d9b9a3d through the whole incident; no Anchor deploy touched email. ([link](https://github.com/nanostack-dev/anchor/commit/2d9b9a3df2a29f6e241e6d60947f2d2419667fa0)) |
| 09:31:09 | T−1d 00h | **Last good prod send: email/sends answers 201** VictoriaLogs `deployment.environment:=prod service.name:=anchor _msg:"/email/sends"`: 6 sends answered 201 from 2026-12-09 to 2026-12-14, one a day at 09:31Z. |
| 09:26:40 | T−4m 29s | **CI-org monitor runs fail (GitHub 401, ledger row 140)** `echopoint-runner` prod `runner job failed` x5 at 09:26:40Z; the failures queue scheduled-run failure alerts. |
| 09:31:09 | T+0s | **SES answers 535 to Anchor's SMTP AUTH** `email dispatch failed: smtp auth: 535 "Authentication Credentials Invalid"` (`internal/email/service/service.go:840`), `POST /v1/products/prd_3AbDsiuph61rGpLV3T4WbPdgwG4/email/sends -> 500`. |
| 09:31:14 | T+5s | **4th send fails; Echopoint drops the alert** Echopoint `scheduled-run failure alert send failed; run marked failed, will not retry` (`internal/feature/flowschedules/alerts.go:229`). |
| 09:32:20 | T+1m 11s | **Grafana PROD 5xx + Log error fire in alerts-prod** Mattermost alerts-prod, rules `ns-log-5xx` and `ns-log-app-errors`. |
| 09:37:21 | T+6m 12s | **Alerts resolve: no further send, credential still dead** |
| ~15:05 | T+5h 33m | **grafana-watch triages; human asked for a new credential** No Anchor or infra change since the last good send; SES SMTP is configured by hand (infra `docs/development/troubleshooting.md`). |
| ~15:30 | T+5h 58m | **anchor#449 hourly SMTP verification opened (A2)** ([link](https://github.com/nanostack-dev/anchor/pull/449)) |

## Root cause analysis: the five whys

Start at the impact and ask why until the answer is something the team can change. Solid edges ask why it happened; dashed edges ask why the impact was as large as it was.

```mermaid
flowchart TD
  P["Prod Echopoint emails fail from 2026-12-15T09:31Z: 4 failure alerts lost, every prod send fails until the credential is replaced"]
  W1["AWS SES answers 535 Authentication Credentials Invalid to Anchor's SMTP AUTH for the Echopoint product"]
  W2["The SES SMTP credential stored in the prod product integration stopped authenticating between 12-14T09:31Z and 12-15T09:31Z"]
  W3["Why SES stopped accepting it (IAM key deleted, deactivated or quarantined, SMTP password regenerated, SES account state) is not known"]
  W4["Nobody owns the credential: it was pasted by hand into the integration, with no vault entry, rotation date or expiry check"]
  R1["R1 · Prod third-party credentials stored only in Anchor integrations have no owner, source of truth or lifecycle record"]
  W5["The dead credential was invisible until a real email failed, up to 24 h after it died"]
  W6["Anchor runs VerifyConnection (EHLO + AUTH) only when an integration is created or updated"]
  R2["R2 · Stored integration credentials are never re-verified between sends, so credential death surfaces only as a lost customer email"]
  W7["The 4 failure alerts are lost for good, even after the credential is fixed"]
  W8["Email sends are synchronous: a send during a relay or credential outage is answered 500 and nothing queues it"]
  R3["R3 · Anchor has no durable email dispatch with bounded retries, so any delivery outage drops mail instead of delaying it"]
  P -->|why?| W1
  W1 -->|why?| W2
  W2 -->|why?| W3
  W2 -->|why?| W4
  W4 -->|why?| R1
  P -.->|why so bad?| W5
  W5 -->|why?| W6
  W6 -->|why?| R2
  P -.->|why so bad?| W7
  W7 -->|why?| W8
  W8 -->|why?| R3
  class P problem
  class R1,R2,R3 root
  class W3 open
  classDef problem fill:#fdecea,stroke:#c2362f,stroke-width:2px,color:#4a1210
  classDef root fill:#e7f5ec,stroke:#1f7a45,stroke-width:2px,color:#0f3a20,font-weight:bold
  classDef open fill:#fff4d9,stroke:#9a6200,stroke-dasharray:5 4,color:#3f2a00
```

- **Problem:** Prod Echopoint emails fail from 2026-12-15T09:31Z: 4 failure alerts lost, every prod send fails until the credential is replaced
  - **Why?** AWS SES answers 535 Authentication Credentials Invalid to Anchor's SMTP AUTH for the Echopoint product _Evidence: 4 prod `email dispatch failed` rows 09:31:09–09:31:14Z with `smtp auth: 535`; dev (Proton) sends answer 201 the same day_
    - **Why?** The SES SMTP credential stored in the prod product integration stopped authenticating between 12-14T09:31Z and 12-15T09:31Z _Evidence: Last 201 send 2026-12-14T09:31:09Z; Anchor /health 2d9b9a3d unchanged; 0 prod integration-route requests in that window; no infra change touches SES_
      - **Why?** Why SES stopped accepting it (IAM key deleted, deactivated or quarantined, SMTP password regenerated, SES account state) is not known _Evidence: The routine has no AWS access; needs the AWS console, IAM access-key status and AWS Health / account email_ → _open, still investigating_
      - **Why?** Nobody owns the credential: it was pasted by hand into the integration, with no vault entry, rotation date or expiry check _Evidence: infra `docs/development/troubleshooting.md`: SMTP is configured manually per product, SES in prod; no SES item in IaC or `cred_expiry.sh`_
        - **Why?** Prod third-party credentials stored only in Anchor integrations have no owner, source of truth or lifecycle record → **Root cause R1** (fixed by H1, A3)
  - **Why so bad?** The dead credential was invisible until a real email failed, up to 24 h after it died _Evidence: Prod sends about once a day; integration status stays ACTIVE_
    - **Why?** Anchor runs VerifyConnection (EHLO + AUTH) only when an integration is created or updated _Evidence: `startVerifyAndActivate` in `internal/service/integration_service.go`; `VerifyConnection` in `internal/integration/provider/smtp/provider.go:250`_
      - **Why?** Stored integration credentials are never re-verified between sends, so credential death surfaces only as a lost customer email → **Root cause R2** (fixed by A2)
  - **Why so bad?** The 4 failure alerts are lost for good, even after the credential is fixed _Evidence: Echopoint `run marked failed, will not retry` (`flowschedules/alerts.go:229`)_
    - **Why?** Email sends are synchronous: a send during a relay or credential outage is answered 500 and nothing queues it _Evidence: 2026-12-02 SMTP resets postmortem A3; ADR-0027 queued dispatch is still a REVIEW draft (anchor#432), decision due 2026-12-09_
      - **Why?** Anchor has no durable email dispatch with bounded retries, so any delivery outage drops mail instead of delaying it → **Root cause R3** (fixed by A4)

## Root causes

- **R1** Prod third-party credentials stored only in Anchor integrations have no owner, source of truth or lifecycle record
- **R2** Stored integration credentials are never re-verified between sends, so credential death surfaces only as a lost customer email
- **R3** Anchor has no durable email dispatch with bounded retries, so any delivery outage drops mail instead of delaying it

## Contributing factors

- The trigger sends came from a known daily monitor failure (ledger row 140, GitHub token renewal overdue), so the only prod email traffic is failure alerts for the CI organization.
- The Grafana alerts fired and resolved within 5 minutes; a short firing at 09:32Z with no human on call went unread until the routine run.

## Lessons learned

### What went well

- The modelled 500 `EMAIL_DELIVERY_FAILED` carried the SMTP reply, so the cause (535 auth) was clear from one log row.
- Grafana's generic 5xx and Log error rules (2026-12-02 A4) paged within one minute of the first failure.

### What went wrong

- A prod credential nobody tracks died silently; the first signal was a lost email.
- The firing resolved by itself after 5 minutes because traffic stopped, which reads like a blip while the outage continues.

### Where we got lucky

- No customer invitation or alert was sent in the window: Echopoint has no external prod members yet.
- The CI organization's daily monitor failure produced a send, so we found the dead credential within hours of the first attempt instead of at a customer's invitation.

## Action items

| ID | Action | Type | Owner | Due | Status | Ticket | Fixes |
|---|---|---|---|---|---|---|---|
| H1 | Find why SES refused the credential (IAM key status, AWS Health, account email), issue a new SES SMTP credential, save it in prod Anchor `/platform/<productId>/integration-smtp`, send a test email | mitigate | Alexis or infra owner (human, AWS access) | 2026-12-16 | open |  | R1 |
| A2 | Anchor re-verifies every enabled SMTP integration hourly (one replica) and logs `smtp integration verification failed` at error; send path and status unchanged | detect | Nanostack routine (grafana-watch) | 2026-12-16 | open | [anchor#449](https://github.com/nanostack-dev/anchor/pull/449) | R2 |
| A3 | Record the prod SES credential in the vault with an owner and a rotation date; list every hand-set prod integration credential in infra docs | process | Infra owner (human) | 2026-12-18 | open |  | R1 |
| A4 | Decide ADR-0027 queued email dispatch with bounded retries (REVIEW draft anchor#432, re-dated from 2026-12-09) | prevent | Anchor maintainers (human) | 2026-12-18 | open | [anchor#432](https://github.com/nanostack-dev/anchor/pull/432) | R3 |

## Responders

- **Triage**: Nanostack routine (grafana-watch)

## Messaging

### Internal

Prod Anchor email is down since 2026-12-15T09:31Z: AWS SES rejects the Echopoint product's SMTP credential (535). No code change caused it. Needs a new SES SMTP credential saved in the prod product's SMTP integration, then a test send.

### Customers

None sent: no external customer email was affected.

## Supporting information

- [Atelier postmortem](http://nanostack-dev-1340p:4320/postmortems/01a27a3c-f194-7539-bfea-2c9c4268b277)
- [Grafana alert rule ns-log-5xx](http://nanostack-ops-obs-1.calliope-shilling.ts.net:3000/alerting/grafana/ns-log-5xx/view?orgId=1)
- [2026-12-02 SMTP resets postmortem (same class)](http://nanostack-dev-1340p:4320/postmortems/01a23897-f76b-79f9-9344-bf4a46d09399)
- [anchor#432 ADR-0027 queued dispatch (REVIEW draft)](https://github.com/nanostack-dev/anchor/pull/432)
- [anchor#449 hourly SMTP verification + this postmortem](https://github.com/nanostack-dev/anchor/pull/449)
