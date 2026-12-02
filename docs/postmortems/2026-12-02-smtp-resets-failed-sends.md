# Dev email sends failed on relay TCP resets, and one delivered message went out twice: the SMTP retry covered only a 4yz AUTH reply

| | |
|---|---|
| **Date** | 2026-12-02 |
| **Severity** | SEV4 |
| **Status** | In review |
| **Service** | anchor |
| **Authors** | Nanostack routine (grafana-watch) |
| **Duration** | 2h 49m (trigger to resolution) |
| **Time to detect** | ~1h 12m |
| **Time to mitigate** | 1h 20m |

> Blameless: this document names systems, processes and missing guards, not people.

## Summary

Between 18:11 and 18:48 UTC on 2026-12-02, Proton's SMTP relay reset the TCP connection during three dev Anchor email sends: at AUTH, at QUIT after the relay had accepted the message, and at RCPT TO. Each send was recorded `FAILED` and answered 500 (or 499 when the caller had already hung up). The QUIT case also delivered twice: the caller retried the 500 with the same dedupe key, Anchor re-dispatched the `FAILED` row, and the second copy bounced from a closed test inbox. The 2026-11-17 fix (anchor#395) retried only a 4yz AUTH reply, so a dropped connection at any step still failed the send. anchor#431 now counts a send as delivered once the relay accepts the end of DATA, and anchor#430 retries a 4yz reply or a dropped connection once before that point. This is the second repeat of the 2026-11-17 class while its queued-dispatch decision (A3) stayed open past its due date, so the routine drafted that ADR for review (anchor#432).

## Impact

Dev only, suite and audit traffic on the shared test product. Prod Anchor had 0 email sends in the window. No customer saw an error.

- **3** dev sends failed (2 × 500, 1 × 499)
- **1** delivered message sent twice (second copy bounced)
- **3 of ~60** dev sends 15:01–21:01Z that failed
- **0** prod requests affected

## Trigger

Proton's relay (`185.70.42.135:587`, `185.205.70.135:587`) sent TCP resets at 18:11:33Z (AUTH), 18:18:07Z (QUIT after accepted DATA) and 18:48:17Z (RCPT TO).

## Detection

No alert fired: there is no alert on `failed to send email` (2026-11-17 action A4, open). A separate agent session found the 18:18 duplicate from the bounce to the dev sender and opened anchor#430 and anchor#431 at about 19:24Z. The grafana-watch scan of 15:01–21:01Z found all three rows in VictoriaLogs.

## Resolution

No send failed after 18:48:17Z. anchor#431 (QUIT after accepted DATA counts as delivered) merged at 19:32:06Z and reached dev and prod as 4d90b3a8 through Deploy Router 46953508205. anchor#430 (one retry on a 4yz reply or dropped connection before the end-of-data reply) conflicted with #431; the routine merged `main` into it, and it merged on `ci-ok` at 21:10:30Z as 28d05d53. ADR-0027 (anchor#432, REVIEW draft) proposes queued dispatch with bounded retries.

## Timeline (UTC)

| Time | | Event |
|---|---|---|
| 12:35:45 | T−15d 05h | **anchor#395: retry one 4yz AUTH reply** Fix of the [2026-11-17 postmortem](2026-11-17-smtp-auth-transient-not-retried.md). It retried only a 4yz reply at AUTH, not a dropped connection or a later step. ([link](https://github.com/nanostack-dev/anchor/pull/395)) |
| ~18:08 | T−3m 33s | **Routine flow suites start against dev** The echopoint-investigation run sends through the shared test product `prd_3BvAXDJf5WgJfW8TsbLRYHkc5FI`. |
| 18:11:33 | T+0s | **Relay resets at AUTH: send FAILED, request 499** `email dispatch failed: smtp auth: read tcp …->185.70.42.135:587: read: connection reset by peer`. The request line is `-> 499 (10.4 s)`: the caller had hung up. A 201 in 5 ms at 18:11:33.575Z matches a resend that got the in-flight record. |
| 18:18:07 | T+6m 34s | **Relay resets on QUIT after accepted DATA: 500** Bare `read tcp …->185.205.70.135:587: read: connection reset by peer`, the error `client.Quit()` returns. `POST …/email/sends -> 500 (8.5 s)`, trace `653bdf60b5bf0c57160fe3500ea83e7b`. |
| 18:18:20 | T+6m 47s | **Caller retry re-dispatches the FAILED row: second copy** `POST …/email/sends -> 201 (2.1 s)`. The test inbox had closed at 18:18:11Z, so the second copy bounced to the dev sender (anchor#431 analysis). |
| 18:48:17 | T+36m 44s | **Relay resets at RCPT TO: 500** `smtp RCPT TO …: read tcp …->185.70.42.135:587: read: connection reset by peer`, `-> 500 (3.5 s)`, trace `586d6184230573a3e233c4d220c42701`. Last failure of the incident. |
| ~19:23 | T+1h 12m | **Agent session opens anchor#430 and #431** Found from the bounce. The exact time the session first saw it is not recorded; PR creation is the first evidence. ([link](https://github.com/nanostack-dev/anchor/pull/430)) |
| 19:32:06 | T+1h 20m | **anchor#431 merged: QUIT after DATA counts as sent** ([link](https://github.com/nanostack-dev/anchor/pull/431)) |
| 19:40:02 | T+1h 28m | **4d90b3a8 live on dev and prod** Deploy Router 46953508205 finished; `/health` on `api.` and `apidev.tryanchor.dev` shows 4d90b3a8. ([link](https://github.com/nanostack-dev/infra/actions/runs/46953508205)) |
| 21:01:00 | T+2h 49m | **Scan: no send failure since 18:48:17Z** grafana-watch window 15:01–21:01Z: 3 `email dispatch failed` rows, 0 after 18:48:17Z, 0 in prod. |
| ~21:05 | T+2h 53m | **Routine merges main into #430, queues auto-merge** ([link](https://github.com/nanostack-dev/anchor/pull/430#issuecomment-7358838705)) |
| 21:10:30 | T+2h 58m | **anchor#430 merged on ci-ok (28d05d53)** ([link](https://github.com/nanostack-dev/anchor/pull/430)) |

## Root cause analysis: the five whys

Start at the impact and ask why until the answer is something the team can change. Solid edges ask why it happened; dashed edges ask why the impact was as large as it was.

```mermaid
flowchart TD
  P["Three dev email sends failed with 500 or 499, and one message the relay had accepted was delivered twice"]
  W1["A TCP reset from the relay at AUTH or RCPT TO failed the send; nothing retried it"]
  W2["The provider retried only a 4yz AUTH reply (anchor#395), not a dropped connection, and nothing after MAIL FROM"]
  W3["The 2026-11-17 fix guarded the reply it saw (AUTH 454), not the class: the relay ends the session before it accepts the message"]
  R1["R1 · No rule said which SMTP failures are safe to retry: the no-duplicate boundary (the end-of-data reply) was not written or tested"]
  W4["A reset on QUIT, after the relay accepted DATA, marked the send FAILED and answered 500"]
  W5["The caller retried the 500 with the same dedupe key, and Anchor re-dispatches a FAILED row, so the message went out again"]
  R2["R2 · The provider reported the whole session as one outcome; delivery was not defined as the relay's acceptance of the end of DATA"]
  W6["Every relay hiccup became the caller's 500, and the caller's retry was the only retry"]
  W7["Email dispatch runs inside the API request (bounded and detached since anchor#402), with no queue and no backoff"]
  W8["The queued-dispatch decision (2026-11-17 A3, due 2026-12-01) stayed open past its date"]
  R3["R3 · A human-owned prevent action had a due date but no draft, so nothing moved when the date passed"]
  W9["No alert fired; an agent found it about an hour later from a bounce"]
  W10["The alert action from 2026-11-17 (A4) is still open"]
  R4["R4 · Email send failures have no alert, so a burst on prod would wait for the next routine scan"]
  P -->|why?| W1
  W1 -->|why?| W2
  W2 -->|why?| W3
  W3 -->|why?| R1
  P -->|why?| W4
  W4 -->|why?| W5
  W5 -->|why?| R2
  P -.->|why so bad?| W6
  W6 -->|why?| W7
  W7 -->|why?| W8
  W8 -->|why?| R3
  P -.->|why so bad?| W9
  W9 -->|why?| W10
  W10 -->|why?| R4
  class P problem
  class R1,R2,R3,R4 root
  classDef problem fill:#fdecea,stroke:#c2362f,stroke-width:2px,color:#4a1210
  classDef root fill:#e7f5ec,stroke:#1f7a45,stroke-width:2px,color:#0f3a20,font-weight:bold
  classDef open fill:#fff4d9,stroke:#9a6200,stroke-dasharray:5 4,color:#3f2a00
```

- **Problem:** Three dev email sends failed with 500 or 499, and one message the relay had accepted was delivered twice
  - **Why?** A TCP reset from the relay at AUTH or RCPT TO failed the send; nothing retried it _Evidence: `email dispatch failed` rows 18:11:33Z (`smtp auth: … reset`) and 18:48:17Z (`smtp RCPT TO …: … reset`)_
    - **Why?** The provider retried only a 4yz AUTH reply (anchor#395), not a dropped connection, and nothing after MAIL FROM _Evidence: `Provider.Send` doc on 4d90b3a8: retries a transient (4yz) AUTH reply once; never retries after MAIL FROM_
      - **Why?** The 2026-11-17 fix guarded the reply it saw (AUTH 454), not the class: the relay ends the session before it accepts the message _Evidence: [2026-11-17 postmortem](2026-11-17-smtp-auth-transient-not-retried.md) A1: redial once on a 4yz AUTH reply_
        - **Why?** No rule said which SMTP failures are safe to retry: the no-duplicate boundary (the end-of-data reply) was not written or tested → **Root cause R1** (fixed by A1)
  - **Why?** A reset on QUIT, after the relay accepted DATA, marked the send FAILED and answered 500 _Evidence: 18:18:07Z bare `read tcp … reset` (the `client.Quit()` error) and `-> 500 (8.5 s)`; anchor#431 test fails on `main` with `EOF`_
    - **Why?** The caller retried the 500 with the same dedupe key, and Anchor re-dispatches a FAILED row, so the message went out again _Evidence: `emailService.Send` re-dispatches a FAILED record for the dedupe key; `-> 201 (2.1 s)` at 18:18:20Z_
      - **Why?** The provider reported the whole session as one outcome; delivery was not defined as the relay's acceptance of the end of DATA → **Root cause R2** (fixed by A2)
  - **Why so bad?** Every relay hiccup became the caller's 500, and the caller's retry was the only retry _Evidence: Three 500/499 answers; the duplicate came from the caller's retry, not from Anchor_
    - **Why?** Email dispatch runs inside the API request (bounded and detached since anchor#402), with no queue and no backoff _Evidence: `emailService.Send` dispatches on `context.WithTimeout(context.WithoutCancel(ctx), emailDispatchTimeout)`_
      - **Why?** The queued-dispatch decision (2026-11-17 A3, due 2026-12-01) stayed open past its date _Evidence: Ledger row 76: A3 owned by Anchor maintainers, open on 2026-12-02_
        - **Why?** A human-owned prevent action had a due date but no draft, so nothing moved when the date passed → **Root cause R3** (fixed by A3, A5)
  - **Why so bad?** No alert fired; an agent found it about an hour later from a bounce _Evidence: No Grafana alert rule matches `failed to send email`; anchor#430 opened 19:23:56Z_
    - **Why?** The alert action from 2026-11-17 (A4) is still open _Evidence: Ledger row 76: A4 owned by Anchor maintainers, due 2026-12-01, open_
      - **Why?** Email send failures have no alert, so a burst on prod would wait for the next routine scan → **Root cause R4** (fixed by A4)

## Root causes

- **R1** No rule said which SMTP failures are safe to retry: the no-duplicate boundary (the end-of-data reply) was not written or tested
- **R2** The provider reported the whole session as one outcome; delivery was not defined as the relay's acceptance of the end of DATA
- **R3** A human-owned prevent action had a due date but no draft, so nothing moved when the date passed
- **R4** Email send failures have no alert, so a burst on prod would wait for the next routine scan

## Contributing factors

- Proton's relay sent resets at three different SMTP steps within 37 minutes; send volume was normal (12–61 per hour that week).
- The same week Proton answered `454 4.7.0` seven times, which the anchor#395 retry absorbed: the retry worked for the reply it was written for.

## Lessons learned

### What went well

- The detached dispatch from anchor#402 held: the 18:11 send finished its attempt after the caller hung up.
- An agent session turned the bounce into two focused fixes with fake-relay tests within about an hour.

### What went wrong

- The 2026-11-17 fix retried one reply at one step; the class was every failure before the relay accepts the message.
- Two fixes for one mechanism were opened as separate PRs and conflicted, so the broader fix sat unmerged.

### Where we got lucky

- It happened on dev. The same provider code serves prod, where a 500 reaches a customer and a duplicate reaches a real inbox.
- The duplicate went to a test inbox that bounced it, which made it visible.

## Action items

| ID | Action | Type | Owner | Due | Status | Ticket | Fixes |
|---|---|---|---|---|---|---|---|
| A1 | Retry once on a 4yz reply or a dropped connection before the end-of-data reply; never after it; fake-relay tests per step | prevent | Nanostack routine (grafana-watch) | 2026-12-02 | done | [anchor#430](https://github.com/nanostack-dev/anchor/pull/430) | R1 |
| A2 | Count a send as delivered once the relay accepts the end of DATA; a failed QUIT logs at warn | prevent | Agent session | 2026-12-02 | done | [anchor#431](https://github.com/nanostack-dev/anchor/pull/431) | R2 |
| A3 | Draft ADR: queued email dispatch with bounded retries on the existing pgkit queue (REVIEW draft PR); Anchor maintainers decide | prevent | Nanostack routine (grafana-watch) drafts; Anchor maintainers decide | 2026-12-09 | open | [anchor#432 (REVIEW draft, ADR-0027)](https://github.com/nanostack-dev/anchor/pull/432) | R3 |
| A4 | Alert on `failed to send email` in prod (carried from 2026-11-17 A4, overdue) | detect | Anchor maintainers | 2026-12-09 | open |  | R4 |
| A5 | Postmortem loop: a human-owned action past its due date gets a routine draft the same run, not only a report line | process | Nanostack routine (grafana-watch) | 2026-12-02 | done |  | R3 |

## Responders

- **Investigation**: Nanostack routine (grafana-watch)
- **Fix**: Agent session (anchor#430, anchor#431)

## Messaging

### Internal

Dev Anchor email sends failed three times 18:11–18:48Z on Proton relay TCP resets; one accepted message was delivered twice. anchor#431 (live) stops the duplicate; anchor#430 (queued) retries a reset before acceptance. No prod impact.

### Customers

None: dev only.

## Supporting information

- [Atelier postmortem](http://nanostack-dev-1340p:4320/postmortems/01a23897-f76b-79f9-9344-bf4a46d09399)
- [anchor#430](https://github.com/nanostack-dev/anchor/pull/430)
- [anchor#431](https://github.com/nanostack-dev/anchor/pull/431)
- [anchor#432 ADR-0027 (REVIEW draft)](https://github.com/nanostack-dev/anchor/pull/432)
- [anchor#433 (postmortem docs)](https://github.com/nanostack-dev/anchor/pull/433)
- [2026-11-17 postmortem (first of the class)](http://nanostack-dev-1340p:4320/postmortems/01a1e97c-2f7c-7108-9f37-dc63daf411c9)
- [Deploy Router 46953508205](https://github.com/nanostack-dev/infra/actions/runs/46953508205)
