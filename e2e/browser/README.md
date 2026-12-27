# Browser tests of pull requests

Flow files that `echopoint flow run -f` runs against the app of this checkout.

```sh
node e2e/browser/run.mjs --changed origin/main
```

[Add a browser test to a pull request](../../docs/development/browser-tests.md) says how to run, write and store them.

| File | |
| --- | --- |
| `*.flow.yaml`, `*.values.json` | The tests, and texts that only one test reads |
| `functions/*.flow.yaml` | What the tests call |
| `select.mjs` | Which tests a change needs |
| `run.mjs` | The app, the values, the run, the cleanup |
| `cli.mjs`, `cli-checksums.txt` | The pinned echopoint-cli |

`node --test e2e/browser/*.node-test.mjs` tests the scripts.
