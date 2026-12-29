# A permission check answered 503 because OpenFGA closed before the HTTP server had drained

## TL;DR

- **What happened:** On 2026-12-26 at 06:45:08Z, one permission check on Anchor dev answered 503 during a deploy.
- **Impact:** 1 request failed in dev. No customer was affected. Prod had the same risk at each deploy.
- **Cause:** OpenFGA closed at the same moment as the HTTP server began to drain. The last request found it closed.
- **Fix:** OpenFGA now closes after every Runner has returned. A test covers the order.
- **Still open:** No action is open. A1 to A3 shipped with anchor#473.

```mermaid
flowchart LR
  E0["Change: OpenFGA starts to run inside Anchor<br/><small>~00:00</small>"]
  E1["Trigger: The App cancels every Runner<br/><small>06:45:08 · T+0s</small>"]
  E2["Detected: The dev 5xx alert fires<br/><small>~06:45 · T+22s</small>"]
  E3["Resolved: The alerts clear<br/><small>~06:55 · T+9m 52s</small>"]
  E0 --> E1
  E1 --> E2
  E2 --> E3
  class E1 problem
  class E3 root
  classDef problem fill:#fdecea,stroke:#c2362f,stroke-width:2px,color:#4a1210
  classDef root fill:#e7f5ec,stroke:#1f7a45,stroke-width:2px,color:#0f3a20,font-weight:bold
  classDef open fill:#fff4d9,stroke:#9a6200,stroke-dasharray:5 4,color:#3f2a00
```

| | |
|---|---|
| **Date** | 2026-12-26 |
| **Severity** | SEV4 |
| **Status** | Final |
| **Service** | anchor |
| **Authors** | Nanostack routine (grafana-watch) |
| **Duration** | ~9m 52s (trigger to resolution) |
| **Time to detect** | ~22s |

> Blameless: this document names systems, processes and missing guards, not people.

## Summary

On 2026-12-26 at 06:45:08Z one permission check on Anchor dev answered 503 during a deploy. The App cancels all of its Runners at the same time. The OpenFGA Runner closed its server and datastore at once, while the HTTP server still held a request that needed them. OpenFGA now closes in the App's Stop phase, after every Runner has returned. Prod runs the same code, and no such 503 was found there in the logs kept since 2026-12-01.

## Impact

One dev call to the access evaluations route answered 503 after 18.5 ms. The caller was not identified; Echopoint logged no warning or error in the two seconds around it.

- **1** request answered 503, in dev
- **142** OpenFGA starts in the logs since 2026-12-01 (72 prod, 70 dev), with this one failure found
- **0** customer requests

## Trigger

A routine rollout of Anchor dev stopped the old task while a permission check was in flight.

## Detection

The `5xx server errors` and `Log error` alerts for dev fired within minutes. The routine read them at its next scan.

## Resolution

The new task already served, so the failure ended with the old task. The fix moves the close of OpenFGA to the Stop phase.

## Timeline (UTC)

| Time | | Event |
|---|---|---|
| ~00:00 | T−59d 06h | **OpenFGA starts to run inside Anchor** Its Runner closes the server when its context ends. ([link](https://github.com/nanostack-dev/anchor/pull/275)) |
| 06:44:27 | T−41s | **Deploy Router starts the dev rollout** Run 51910963177. |
| 06:44:58 | T−10s | **The old task starts to drain** |
| 06:45:08 | T+0s | **The App cancels every Runner** The HTTP server logs `http server draining`; OpenFGA closes at the same moment. |
| 06:45:08 | T+0s | **One permission check answers 503** `permission store unavailable: batch check: rpc error: code = Code(4000) desc = Internal Server Error` |
| 06:45:08 | T+0s | **The old task is stopped** |
| ~06:45 | T+22s | **The dev 5xx alert fires** |
| ~06:55 | T+9m 52s | **The alerts clear** Only the new task had served since 06:45:08Z. |
| ~09:01 | T+2h 15m | **The routine finds the cause and writes the fix** |
| ~09:21 | T+2h 36m | **The fix is live on dev and prod** 4d67333b. Both old tasks stopped with no error. ([link](https://github.com/nanostack-dev/anchor/pull/473)) |
| 09:24:00 | T+3d 02h | **Three days with no 503** No Anchor 503 and no closed permission store in the logs of dev and prod since the fix. |

## Root cause analysis: the five whys

Start at the impact and ask why until the answer is something the team can change. Solid edges ask why it happened; dashed edges ask why the impact was as large as it was.

```mermaid
flowchart TD
  P["A permission check answered 503 during a normal deploy"]
  W1["OpenFGA was closed while the HTTP server still answered requests"]
  W2["OpenFGA closed as soon as its own Runner was cancelled"]
  W3["The App cancels all Runners at once and gives them no order"]
  R1["R1 · A resource that other Runners use closed in `Run`, and not in `Stop`, which runs after every Runner returned"]
  W4["The fault stayed in dev and prod for two months before it was seen"]
  W5["It needs a permission check in the few milliseconds between the cancel and the exit"]
  R2["R2 · No test stopped the App while another Runner still used OpenFGA"]
  P -->|why?| W1
  W1 -->|why?| W2
  W2 -->|why?| W3
  W3 -->|why?| R1
  P -.->|why so bad?| W4
  W4 -->|why?| W5
  W5 -->|why?| R2
  class P problem
  class R1,R2 root
  classDef problem fill:#fdecea,stroke:#c2362f,stroke-width:2px,color:#4a1210
  classDef root fill:#e7f5ec,stroke:#1f7a45,stroke-width:2px,color:#0f3a20,font-weight:bold
  classDef open fill:#fff4d9,stroke:#9a6200,stroke-dasharray:5 4,color:#3f2a00
```

- **Problem:** A permission check answered 503 during a normal deploy
  - **Why?** OpenFGA was closed while the HTTP server still answered requests _Evidence: The 503 came 15 ms after `http server draining` and 8 ms before `nano: stopped`_
    - **Why?** OpenFGA closed as soon as its own Runner was cancelled _Evidence: `Run` in `apps/anchor/internal/authz/engine/engine.go` closed the server after `<-ctx.Done()`_
      - **Why?** The App cancels all Runners at once and gives them no order _Evidence: `core/nano` in nanostack-framework v0.23.0-beta.11_
        - **Why?** A resource that other Runners use closed in `Run`, and not in `Stop`, which runs after every Runner returned → **Root cause R1** (fixed by A1, A3)
  - **Why so bad?** The fault stayed in dev and prod for two months before it was seen
    - **Why?** It needs a permission check in the few milliseconds between the cancel and the exit _Evidence: 142 starts in the logs, one failure found_
      - **Why?** No test stopped the App while another Runner still used OpenFGA → **Root cause R2** (fixed by A2)

## Root causes

- **R1** A resource that other Runners use closed in `Run`, and not in `Stop`, which runs after every Runner returned
- **R2** No test stopped the App while another Runner still used OpenFGA

## Contributing factors

- OpenFGA was a separate Runner so that a slow OpenFGA start never blocks Anchor. That part is right and stays.

## Lessons learned

### What went well

- The alert, the error text and the lifecycle lines were enough to find the cause without a reproduction.
- A search of Anchor found no other Runner that closes a shared resource.

### What went wrong

- The rule for where a shared resource closes was not written down.

### Where we got lucky

- The one request that failed was in dev. Prod had 72 of the 142 starts.

## Action items

| ID | Action | Type | Owner | Due | Status | Ticket | Fixes |
|---|---|---|---|---|---|---|---|
| A1 | Close OpenFGA in `Stop`, after every Runner has returned | prevent | grafana-watch routine | 2026-12-26 | done | [anchor#473](https://github.com/nanostack-dev/anchor/pull/473) | R1 |
| A2 | Test that OpenFGA answers while another Runner drains, and that Stop closes it | detect | grafana-watch routine | 2026-12-26 | done | [anchor#473](https://github.com/nanostack-dev/anchor/pull/473) | R2 |
| A3 | Add the rule to Anchor's `AGENTS.md` | process | grafana-watch routine | 2026-12-26 | done | [anchor#473](https://github.com/nanostack-dev/anchor/pull/473) | R1 |

## Responders

- **Investigator**: Nanostack routine (grafana-watch)

## Messaging

### Internal

One permission check on Anchor dev answered 503 during a deploy. OpenFGA now closes last.

### Customers

None needed.

## Supporting information

- [anchor#473](https://github.com/nanostack-dev/anchor/pull/473)
- [Atelier](http://nanostack-dev-1340p:4320/postmortems/01a2b19c-4ca5-7e37-a9b9-2cdd8195bcf0)
