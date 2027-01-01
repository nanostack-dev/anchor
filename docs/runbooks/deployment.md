# Deploy and verify Anchor

Product source belongs in this repository; deployment credentials, runtime stacks and routing belong to [nanostack-dev/infra](https://github.com/nanostack-dev/infra). You can read/follow these links from a standalone clone. A workspace is optional. Apply the task's deployment authorization before performing a release.

## Normal release

1. Finish required validation on the exact PR head, then merge according to the repository delivery rules. [.github/workflows/go.yml](../../.github/workflows/go.yml) builds and verifies the source, publishes the image, uploads the UI to Cloudflare without traffic, then moves the branch `deploy/dev` to the commit. That push starts the Echopoint automation [Deploy anchor to dev and prod](https://app.echopoint.dev/flows/260c9822-1583-451e-8b8f-3ac8b7592272): API and UI on dev, the flow suites, then API and UI on prod ([infra runbook](https://github.com/nanostack-dev/infra/blob/main/docs/runbooks/deploy-runner.md)).
2. Inspect the source run and the automation's run:

   ```sh
   gh run list -R nanostack-dev/anchor --workflow go.yml --limit 5
   gh run view <source-run-id> -R nanostack-dev/anchor
   gh api repos/nanostack-dev/anchor/branches/deploy%2Fdev --jq .commit.sha
   ```

   Match the source SHA in the run's steps: dev deployment, flow suites and production deployment. A run that fails posts to the Mattermost channel `ci-cd`. A green source build or merged PR does not prove a deployment. Backend health does not establish frontend deployment.
3. Verify the expected SHA at the actual API:

   ```sh
   curl -fsS https://apidev.tryanchor.dev/health | jq -r .commit_sha
   curl -fsS https://api.tryanchor.dev/health | jq -r .commit_sha
   ```

   In an optional infra clone, `scripts/wait-live.sh anchor <source-sha> <dev|prod>` polls this contract. Record the observed SHA and environment; do not infer them from the branch name.
4. For rendered frontend changes, inspect the `ui` and `prod_ui` steps of the automation's run and perform a public/browser smoke on the deployed app. Confirm its configured API target, visible journey and errors. Keep source, backend health, frontend smoke and flow-suite results separate in the release evidence.
5. For a release that adds an authorization sync source, once every replica in an environment runs it, mark every Product of that environment for a whole sync with the SQL in [fgasync operations](../technical/authorization-fgasync.md#operating-the-sync): replicas of the previous release may have cleared the new source's marks and deleted its tuples during the rollout ([ADR-0025](../adr/0025-one-openfga-model-per-release-version.md)).

## Deployment inputs and ownership

The automation moves the image and the UI only. A change of the stack, of the runtime environment or of the UI's routes reaches Anchor through a [Deploy Router dispatch](https://github.com/nanostack-dev/infra/blob/main/docs/runbooks/deployment.md#redeploy-after-a-stack-change).

Read infra's [anchor workflow](https://github.com/nanostack-dev/infra/blob/main/.github/workflows/anchor-deploy.yml), [Swarm service deployment](https://github.com/nanostack-dev/infra/blob/main/.github/workflows/deploy-swarm-service.yml) and `stacks/anchor.dev.yml`/`stacks/anchor.prod.yml` before changing runtime inputs. New app environment variables must be wired into those matching stacks and deploy templates alongside the product configuration. File-backed credentials remain in approved provisioning paths, outside repository/PR evidence.

The router dispatch pairs `source_repository`, `source_ref`, `image_repository`, `image_tag`, `environment` and `service`; the router validates that contract. For an operator-authorized redeploy, construct the payload from the verified source run's published image and the current router schema, then dispatch with `gh api repos/nanostack-dev/infra/dispatches --input <private-payload-file>`. Reuse the matching source SHA/image, never guess a tag. Reapply the normal health, flow-suite and frontend verification before calling it live.

Use [rollback](rollback.md) for failed releases. No deployment is executed by changing this documentation.
