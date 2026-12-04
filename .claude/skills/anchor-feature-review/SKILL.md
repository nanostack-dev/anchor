---
name: anchor-feature-review
description: Bind the repo-owned browser review procedure to Anchor's managed Playwright runtime, responsive projects, fixtures, screenshots and PR evidence. Read before implementing a browser-visible Anchor change.
---

# Anchor feature review

Use this before implementing a browser-visible change, including a backend change that affects a UI journey. Commands and fixtures are in `anchor-ui/e2e/guide/README.md` and `anchor-ui/package.json`.

Run frontend commands from `anchor-ui/`.

The managed app creates disposable local accounts and products; use it for
mutating review journeys. Saved development credentials belong to the separate
read-only smoke suite. Review reuses the managed app bootstrap once; initialization
changes still need fresh-runtime coverage on each selected profile.
Resolve the actual PR base for stack-layer verification. Close interactive runners
before the complete gate, which requires a fresh managed runtime and refuses filters.

Fill the PR's Feature review section using the local evidence requirements;
preserve every template section and the `<!-- preview-deploy -->` marker. Upload
with the installed CLI's `--attach` support and verify the saved media players.
After shutting down owned services, verify managed cleanup:

```sh
node scripts/e2e-runtime.mjs verify-stopped
```
