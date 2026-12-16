# Prod email sends failed: AWS SES rejected the stored SMTP credential (535)

## TL;DR

- **What happened:** On 2026-12-15 at 09:31Z, AWS SES refused the SMTP login of prod Anchor. Every prod Echopoint email send failed with 500 EMAIL_DELIVERY_FAILED until 2026-12-16 at 03:45Z.
- **Impact:** Echopoint lost 2 scheduled-run failure alerts: the daily suite run on 2026-12-15 and the MCP handshake (prod) monitor on 2026-12-16. 0 external customer emails failed. The outage lasted about 18 hours.
- **Cause:** AWS closed the prod AWS account on 2026-12-14 at 21:33Z because its 6-month free plan ended. A closed account refuses SES logins. Nobody owns the account plan, and only one unwatched mailbox gets AWS notices.
- **Fix:** The AWS account owner upgraded the AWS account to a paid plan at 03:17Z on 2026-12-16. The 03:45Z hourly SMTP verification passed with the same stored credential.
- **Still open:** A3 vault entry and owner, infra owner, 2026-12-18. A4 decision on anchor#432, Anchor maintainers, 2026-12-18. A5 AWS notices to alerts, infra owner, 2026-12-18.

```mermaid
flowchart LR
  E0["Change: AWS closes the prod AWS account: free plan ended<br/><small>21:33:30</small>"]
  E1["Trigger: SES answers 535 to Anchor's SMTP AUTH<br/><small>09:31:09 · T+0s</small>"]
  E2["Detected: Grafana PROD 5xx + Log error fire in alerts-prod<br/><small>09:32:20 · T+1m 11s</small>"]
  E3["Mitigated: The AWS account owner upgrades the AWS account to a paid plan<br/><small>03:17:40 · T+17h 46m</small>"]
  E4["Resolved: Hourly SMTP verification passes with the stored credential<br/><small>~03:45 · T+18h 13m</small>"]
  E0 --> E1
  E1 --> E2
  E2 --> E3
  E3 --> E4
  O0["OPEN: A3 Record the prod SES credential in the vault w... (Infra owner (human))"]
  O1["OPEN: A4 Decide ADR-0027 queued email dispatch with bo... (Anchor maintainers (human))"]
  O2["OPEN: A5 Route AWS account notices (Billing and Cost M... (Infra owner (human))"]
  E4 -.-> O0
  E4 -.-> O1
  E4 -.-> O2
  class E1 problem
  class E4 root
  class O0,O1,O2 open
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
| **Duration** | ~18h 13m (trigger to resolution) |
| **Time to detect** | 1m 11s |
| **Time to mitigate** | 17h 46m |

> Blameless: this document names systems, processes and missing guards, not people.

## Summary

On 2026-12-15 at 09:31Z AWS SES answered `535 Authentication Credentials Invalid` to every SMTP login from prod Anchor for the Echopoint product. Every `POST /v1/products/<id>/email/sends` answered 500 `EMAIL_DELIVERY_FAILED`: two scheduled-run failure alerts (each tried four times) were never delivered, and Echopoint marks such an alert failed and does not retry it. The second one, on 2026-12-16 at 01:45Z, reported a failed `MCP handshake (prod)` monitor run, so a real prod failure went unreported. The cause is outside our code: on 2026-12-14 at 21:33Z AWS closed the prod AWS account because its 6-month free plan ended, and a closed account refuses SES logins. AWS warned two days ahead and at closure, but only by email to the account's contact mailbox, which no alert or routine reads; the account's plan and expiry have no owner. Anchor also verified the credential only when the integration was saved, so the dead credential stayed invisible until a real email was lost. The AWS account owner upgraded the account to a paid plan on 2026-12-16 at 03:17Z, and the 03:45Z hourly verification passed with the same stored credential; Anchor now re-verifies SMTP integrations every hour, and a $5 monthly AWS budget alerts on spend.

## Impact

Every email that prod Anchor sends for the Echopoint product failed from 2026-12-15T09:31Z until 2026-12-16T03:45Z: member invitations, scheduled-run failure alerts and email-budget notices. Observed: 2 scheduled-run failure alerts, each sent with 4 attempts (8 requests answered 500), lost for good. The first reported the daily suite run of the prod CI organization; the second, at 2026-12-16T01:45Z, reported a failed `MCP handshake (prod)` monitor run, so a prod failure reached nobody. No external customer send was attempted in the window. Dev uses Proton SMTP and is not affected.

- **8** prod send requests answered 500 EMAIL_DELIVERY_FAILED
- **2** failure-alert emails lost, not retried (one hid a prod MCP monitor failure)
- **0** external customer sends attempted
- **1 per day** typical prod send rate, so the outage stays latent

## Trigger

The CI organization's daily monitor run failed at 09:26Z (known GitHub token 401, ledger row 140), and Echopoint sent its failure alert through Anchor at 09:31Z (four attempts); the first SMTP login after the AWS account closed answered 535.

## Detection

Grafana `PROD · 5xx server errors` and `PROD · Log error` fired in Mattermost alerts-prod at 09:32:20Z, one minute after the first failure, and resolved at 09:37Z because no further send happened. Nobody acted on the firing; the grafana-watch routine triaged it at 15:0xZ. Detection was fast only because a send happened: the credential may have been dead for up to 24 h before that, and Anchor has no check between sends. AWS's own warnings arrived 15, 7 and 2 days ahead (2026-11-29, 2026-12-07, 2026-12-12) and at the closure on 2026-12-14, but only as email to the account's contact mailbox, which no alert or routine reads. From 2026-12-15T19:45Z the hourly verification (A2) logs `smtp integration verification failed` once an hour, so `PROD · Log error` fires every hour until the account is reopened.

## Resolution

The cause was the closed AWS account, not the credential itself. The AWS account owner upgraded the prod AWS account to a paid plan at 2026-12-16T03:17:40Z (AWS notice `Your AWS account was upgraded to a paid plan`). The next hourly verification, at 03:45Z, logged no `smtp integration verification failed` for the first time since it shipped, so SES accepts the same stored credential again; a passing check logs only at debug. The first real prod send will confirm delivery end to end. A $5 monthly AWS budget (alerts at 85 % and 100 % of actual spend and at 100 % forecast) now emails the account contact.

## Timeline (UTC)

| Time | | Event |
|---|---|---|
| ~21:33 | T−15d 11h | **First AWS warning: free plan ending soon** AWS Billing and Cost Management notice to the account's contact mailbox; repeated on 2026-12-07 and 2026-12-12. |
| ~21:33 | T−7d 11h | **Second AWS warning: free plan ending soon** |
| 21:33:02 | T−2d 11h | **AWS warns: free plan ends 2026-12-14** AWS Billing and Cost Management notice `Your AWS free plan is ending soon`, email to the account's contact mailbox only (DKIM pass for aws.com). Says resources become inaccessible when the plan ends. |
| 02:01:47 | T−1d 07h | **Last Anchor merge before the incident (2d9b9a3d, CI only)** `/health` on api.tryanchor.dev reads 2d9b9a3d through the whole incident; no Anchor deploy touched email. ([link](https://github.com/nanostack-dev/anchor/commit/2d9b9a3df2a29f6e241e6d60947f2d2419667fa0)) |
| 09:31:09 | T−1d 00h | **Last good prod send: email/sends answers 201** VictoriaLogs `deployment.environment:=prod service.name:=anchor _msg:"/email/sends"`: 6 sends answered 201 from 2026-12-09 to 2026-12-14, one a day at 09:31Z. |
| 21:33:30 | T−11h 57m | **AWS closes the prod AWS account: free plan ended** AWS notice `Your AWS free plan has ended - Action required`: the account is closed because its 6-month free period ended; upgrade to a paid plan by 2027-03-14 to restore it. From here SES refuses the account's SMTP logins. |
| 09:26:40 | T−4m 29s | **CI-org monitor runs fail (GitHub 401, ledger row 140)** `echopoint-runner` prod `runner job failed` x5 at 09:26:40Z; the failures queue scheduled-run failure alerts. |
| 09:31:09 | T+0s | **SES answers 535 to Anchor's SMTP AUTH** `email dispatch failed: smtp auth: 535 "Authentication Credentials Invalid"` (`internal/email/service/service.go:840`), `POST /v1/products/prd_3AbDsiuph61rGpLV3T4WbPdgwG4/email/sends -> 500`. |
| 09:31:14 | T+5s | **4th attempt fails; Echopoint drops the alert** Echopoint `scheduled-run failure alert send failed; run marked failed, will not retry` (`internal/feature/flowschedules/alerts.go:229`), schedule `Daily echopoint, all suites (self-hosted)`. |
| 09:32:20 | T+1m 11s | **Grafana PROD 5xx + Log error fire in alerts-prod** Mattermost alerts-prod, rules `ns-log-5xx` and `ns-log-app-errors`. |
| 09:37:21 | T+6m 12s | **Alerts resolve: no further send, credential still dead** |
| ~15:05 | T+5h 33m | **grafana-watch triages; human asked for a new credential** No Anchor or infra change since the last good send; SES SMTP is configured by hand (infra `docs/development/troubleshooting.md`). |
| ~15:30 | T+5h 58m | **anchor#449 hourly SMTP verification merged (A2)** ([link](https://github.com/nanostack-dev/anchor/pull/449)) |
| 19:45:27 | T+10h 14m | **First hourly SMTP verification fails; Log error fires** `smtp integration verification failed` (`internal/service/smtp_verification.go:153`), `smtp: the server refused the credentials`, then every hour. |
| ~23:00 | T+13h 28m | **Cause found: AWS closed the account at free-plan end** Both AWS notices in the account's contact mailbox; DKIM, SPF and DMARC pass for aws.com, links only to aws.amazon.com. |
| 01:45:25 | T+16h 14m | **MCP handshake (prod) failure alert lost** Schedule `MCP handshake (prod)` run due 01:45Z failed 1 flow; its alert got 4 × 500 from Anchor and Echopoint marked it failed, not retried. |
| 03:17:40 | T+17h 46m | **The AWS account owner upgrades the AWS account to a paid plan** AWS notice `Your AWS account was upgraded to a paid plan` (DKIM pass for aws.com); the SES account dashboard shows status Healthy, production access. |
| ~03:45 | T+18h 13m | **Hourly SMTP verification passes with the stored credential** No `smtp integration verification failed` at 03:45Z after one every hour from 2026-12-15T19:45Z to 2026-12-16T02:45Z. |

## Root cause analysis: the five whys

Start at the impact and ask why until the answer is something the team can change. Solid edges ask why it happened; dashed edges ask why the impact was as large as it was.

```mermaid
flowchart TD
  P["Prod Echopoint emails fail from 2026-12-15T09:31Z: 2 failure alerts lost, every prod send fails until the AWS account is reopened"]
  W1["AWS SES answers 535 Authentication Credentials Invalid to Anchor's SMTP AUTH for the Echopoint product"]
  W2["The SES SMTP credential stored in the prod product integration stopped authenticating between 12-14T09:31Z and 12-15T09:31Z"]
  W3["AWS closed the prod AWS account at 2026-12-14T21:33Z because its 6-month free plan ended, and a closed account refuses SES logins"]
  W4["AWS warned 15, 7 and 2 days before and at closure, only by email to the account's contact mailbox, which no alert or routine reads"]
  R4["R4 · Prod runs on a cloud account whose plan, expiry and billing notices have no owner and reach no alert channel"]
  W5["Nobody owns the credential: it was pasted by hand into the integration, with no vault entry, rotation date or expiry check"]
  R1["R1 · Prod third-party credentials stored only in Anchor integrations have no owner, source of truth or lifecycle record"]
  W6["The dead credential was invisible until a real email failed, up to 24 h after it died"]
  W7["Anchor runs VerifyConnection (EHLO + AUTH) only when an integration is created or updated"]
  R2["R2 · Stored integration credentials are never re-verified between sends, so credential death surfaces only as a lost customer email"]
  W8["The 2 failure alerts are lost for good, even after the account is reopened"]
  W9["Email sends are synchronous: a send during a relay or credential outage is answered 500 and nothing queues it"]
  R3["R3 · Anchor has no durable email dispatch with bounded retries, so any delivery outage drops mail instead of delaying it"]
  P -->|why?| W1
  W1 -->|why?| W2
  W2 -->|why?| W3
  W3 -->|why?| W4
  W4 -->|why?| R4
  W2 -->|why?| W5
  W5 -->|why?| R1
  P -.->|why so bad?| W6
  W6 -->|why?| W7
  W7 -->|why?| R2
  P -.->|why so bad?| W8
  W8 -->|why?| W9
  W9 -->|why?| R3
  class P problem
  class R4,R1,R2,R3 root
  classDef problem fill:#fdecea,stroke:#c2362f,stroke-width:2px,color:#4a1210
  classDef root fill:#e7f5ec,stroke:#1f7a45,stroke-width:2px,color:#0f3a20,font-weight:bold
  classDef open fill:#fff4d9,stroke:#9a6200,stroke-dasharray:5 4,color:#3f2a00
```

- **Problem:** Prod Echopoint emails fail from 2026-12-15T09:31Z: 2 failure alerts lost, every prod send fails until the AWS account is reopened
  - **Why?** AWS SES answers 535 Authentication Credentials Invalid to Anchor's SMTP AUTH for the Echopoint product _Evidence: 8 prod `email/sends` requests answered 500 with `smtp auth: 535` (4 at 2026-12-15T09:31Z, 4 at 2026-12-16T01:45Z); dev (Proton) sends answer 201 the same day_
    - **Why?** The SES SMTP credential stored in the prod product integration stopped authenticating between 12-14T09:31Z and 12-15T09:31Z _Evidence: Last 201 send 2026-12-14T09:31:09Z; Anchor /health 2d9b9a3d unchanged; 0 prod integration-route requests in that window; no infra change touches SES_
      - **Why?** AWS closed the prod AWS account at 2026-12-14T21:33Z because its 6-month free plan ended, and a closed account refuses SES logins _Evidence: AWS notice `Your AWS free plan has ended - Action required` at 2026-12-14T21:33:30Z, inside the 12-14T09:31Z to 12-15T09:31Z window; DKIM pass for aws.com_
        - **Why?** AWS warned 15, 7 and 2 days before and at closure, only by email to the account's contact mailbox, which no alert or routine reads _Evidence: AWS notices on 2026-11-29, 2026-12-07, 2026-12-12 and 2026-12-14 (all 21:33Z); the routines read Grafana and Mattermost, not that mailbox_
          - **Why?** Prod runs on a cloud account whose plan, expiry and billing notices have no owner and reach no alert channel → **Root cause R4** (fixed by H1, A5, A6)
      - **Why?** Nobody owns the credential: it was pasted by hand into the integration, with no vault entry, rotation date or expiry check _Evidence: infra `docs/development/troubleshooting.md`: SMTP is configured manually per product, SES in prod; no SES item in IaC or `cred_expiry.sh`_
        - **Why?** Prod third-party credentials stored only in Anchor integrations have no owner, source of truth or lifecycle record → **Root cause R1** (fixed by A3)
  - **Why so bad?** The dead credential was invisible until a real email failed, up to 24 h after it died _Evidence: Prod sends about once a day; integration status stays ACTIVE_
    - **Why?** Anchor runs VerifyConnection (EHLO + AUTH) only when an integration is created or updated _Evidence: `startVerifyAndActivate` in `internal/service/integration_service.go`; `VerifyConnection` in `internal/integration/provider/smtp/provider.go:250`_
      - **Why?** Stored integration credentials are never re-verified between sends, so credential death surfaces only as a lost customer email → **Root cause R2** (fixed by A2)
  - **Why so bad?** The 2 failure alerts are lost for good, even after the account is reopened _Evidence: Echopoint `run marked failed, will not retry` (`flowschedules/alerts.go:229`)_
    - **Why?** Email sends are synchronous: a send during a relay or credential outage is answered 500 and nothing queues it _Evidence: 2026-12-02 SMTP resets postmortem A3; ADR-0027 queued dispatch is still a REVIEW draft (anchor#432), decision due 2026-12-09_
      - **Why?** Anchor has no durable email dispatch with bounded retries, so any delivery outage drops mail instead of delaying it → **Root cause R3** (fixed by A4)

## Root causes

- **R4** Prod runs on a cloud account whose plan, expiry and billing notices have no owner and reach no alert channel
- **R1** Prod third-party credentials stored only in Anchor integrations have no owner, source of truth or lifecycle record
- **R2** Stored integration credentials are never re-verified between sends, so credential death surfaces only as a lost customer email
- **R3** Anchor has no durable email dispatch with bounded retries, so any delivery outage drops mail instead of delaying it

## Contributing factors

- The trigger sends came from a known daily monitor failure (ledger row 140, GitHub token renewal overdue), so the only prod email traffic is failure alerts for the CI organization.
- The Grafana alerts fired and resolved within 5 minutes; a short firing at 09:32Z with no human on call went unread until the routine run.
- AWS notices about the account plan go only to the account's contact mailbox, which also gets a lot of vendor mail, so three warnings over 15 days passed unread.

## Lessons learned

### What went well

- The modelled 500 `EMAIL_DELIVERY_FAILED` carried the SMTP reply, so the cause (535 auth) was clear from one log row.
- Grafana's generic 5xx and Log error rules (2026-12-02 A4) paged within one minute of the first failure.
- Once the cause was known, the hourly verification (A2) proved the fix within 30 minutes of the upgrade, with no test email.

### What went wrong

- A prod credential nobody tracks died silently; the first signal was a lost email.
- The firing resolved by itself after 5 minutes because traffic stopped, which reads like a blip while the outage continues.
- AWS warned three times over 15 days and again at closure; every notice reached a mailbox that no alert or routine reads.

### Where we got lucky

- No customer invitation or alert was sent in the window: Echopoint has no external prod members yet.
- The CI organization's daily monitor failure produced a send, so we found the dead credential within hours of the first attempt instead of at a customer's invitation.
- AWS keeps a closed free-plan account restorable until 2027-03-14, so the SES setup and its content are not lost yet.

## Action items

| ID | Action | Type | Owner | Due | Status | Ticket | Fixes |
|---|---|---|---|---|---|---|---|
| H1 | Upgrade the prod AWS account to a paid plan (AWS deletes a closed account after 90 days); check that the hourly SMTP verification passes | mitigate | AWS account owner (human) | 2026-12-16 | done |  | R4 |
| A2 | Anchor re-verifies every enabled SMTP integration hourly (one replica) and logs `smtp integration verification failed` at error; send path and status unchanged (merged e48b5c52) | detect | Nanostack routine (grafana-watch) | 2026-12-16 | done | [anchor#449](https://github.com/nanostack-dev/anchor/pull/449) | R2 |
| A3 | Record the prod SES credential in the vault with an owner and a rotation date; list every hand-set prod integration credential in infra docs | process | Infra owner (human) | 2026-12-18 | open |  | R1 |
| A4 | Decide ADR-0027 queued email dispatch with bounded retries (REVIEW draft anchor#432, re-dated from 2026-12-09) | prevent | Anchor maintainers (human) | 2026-12-18 | open | [anchor#432](https://github.com/nanostack-dev/anchor/pull/432) | R3 |
| A5 | Route AWS account notices (Billing and Cost Management, AWS Health) to Mattermost alerts-prod or a routine-read mailbox, and record the prod AWS account, its plan and its owner in infra docs | detect | Infra owner (human) | 2026-12-18 | open |  | R4 |
| A6 | Create a $5 monthly AWS cost budget (`Monthly cost 5 USD`): email at 85 % and 100 % of actual spend and at 100 % forecast; the recipient must confirm AWS's verification email | detect | AWS account owner (human) | 2026-12-16 | done |  | R4 |

## Responders

- **Triage**: Nanostack routine (grafana-watch)

## Messaging

### Internal

Prod Anchor email was down from 2026-12-15T09:31Z to 2026-12-16T03:45Z: AWS closed the prod AWS account when its free plan ended, so SES refused the Echopoint product's SMTP login (535). No code change caused it. The account is now on a paid plan with a $5 monthly budget alert; 2 scheduled-run failure alerts (daily suite, MCP handshake prod) were lost.

### Customers

None sent: no external customer email was affected.

## Supporting information

- [Atelier postmortem](http://nanostack-dev-1340p:4320/postmortems/01a27a3c-f194-7539-bfea-2c9c4268b277)
- [Grafana alert rule ns-log-5xx](http://nanostack-ops-obs-1.calliope-shilling.ts.net:3000/alerting/grafana/ns-log-5xx/view?orgId=1)
- [2026-12-02 SMTP resets postmortem (same class)](http://nanostack-dev-1340p:4320/postmortems/01a23897-f76b-79f9-9344-bf4a46d09399)
- [anchor#432 ADR-0027 queued dispatch (REVIEW draft)](https://github.com/nanostack-dev/anchor/pull/432)
- [anchor#449 hourly SMTP verification + this postmortem](https://github.com/nanostack-dev/anchor/pull/449)
