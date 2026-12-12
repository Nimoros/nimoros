# GitHub App pull request checks

The GitHub App inspects pull requests with the NIMOROS server's installed analyzer. It reads candidate source as data and checks it against a policy from the exact pull request base commit. It publishes a GitHub check named **NIMOROS skill review** on the exact head commit. The workspace displays queued, superseded, completed and failed checks in Integrations.

## Configure the operator account

1. Register a GitHub App under your organization or account. Configure your deployed HTTPS webhook URL as `/api/github/webhook`, select JSON and subscribe to **Pull request** events. Configure a randomly generated webhook secret of at least 32 bytes.
2. Grant repository permissions **Contents: read**, **Pull requests: read** and **Checks: write**. GitHub also grants metadata read access. Select the repositories when installing the app. User OAuth authorization is unnecessary for the operator-binding workflow.
3. Generate the app's RSA private key. Set `NIMOROS_GITHUB_APP_ID`, `NIMOROS_GITHUB_APP_SLUG`, `NIMOROS_GITHUB_PRIVATE_KEY` and `NIMOROS_GITHUB_WEBHOOK_SECRET` on the web server and worker. The key accepts PEM with real newlines or literal backslash-n separators. Keep these values in the deployment's secret store.
4. Apply `npm run db:migrate` to PostgreSQL. Local SQLite upgrades when opened. Deploy the web routes and run the worker against the same persistent workspace database.
5. Place the reviewed policy on the trusted base branch, by default at `.nimoros/policy.json`. An owner can choose a different repository-relative JSON file and skill directory in Integrations. The policy format matches the existing CLI. The checked-in `samples/market-reader/policy.json` is an example.
6. Open **Workspace → Integrations → GitHub App** in the intended workspace and generate a one-time binding code. The operator must verify the requesting workspace owner is authorized for this repository, then run the following on the trusted server. Get the installation number from the GitHub App installation's settings URL.

```sh
npm run github:bind -- --code CODE --installation INSTALLATION_ID --repository OWNER/REPO
npm run github:once
```

The code expires in ten minutes and binds one workspace. The operator command independently checks the installation with a signed app JWT and a repository-limited installation token. The repository can be bound to one workspace at a time. Disconnect the original binding before transferring it. The browser cannot bind an installation by submitting a numeric ID.

Schedule `npm run --silent github:once` every minute from the application checkout. A run with no work prints `{"checks":[]}`. Webhooks persist verified events before responding. Workers acquire expiring leases and retry failed GitHub reporting up to three times. No incoming event installs packages, starts a candidate process, modifies code, or changes a workspace baseline.

## Reading results

The app re-reads the pull request from GitHub before analysis and before reporting. It checks the base repository ID and both commit hashes. It retrieves both archives from the bound repository by SHA, restricts redirects to GitHub's codeload service, and reads the policy only from the base SHA. A fork whose commit cannot be retrieved through the bound repository gets a technical failure. A missing or invalid trusted policy also yields a failing check.

New observations and pre-existing observations appear separately in the summary. Inline annotations cover supported findings on changed lines returned by GitHub. Omitted patches have no inline annotations. Requests are bounded to the first 300 changed files and 50 annotations. The scheduler retains a bounded recent history in the workspace UI. Configure the CI workflow for SARIF artifacts.

Checks are advisory until an administrator makes them required. In the target branch's protection rule or ruleset, require **NIMOROS skill review** and select the installed NIMOROS GitHub App as the expected source when available. Choose how review and partial coverage affect conclusions under Integrations. Denied access and technical failures produce failing conclusions. Re-running the existing CLI remains available locally.

[GitHub webhook signature validation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), [app JWT authentication](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app), [installation token scopes](https://docs.github.com/en/rest/apps/apps#create-an-installation-access-token-for-an-app), [check runs and annotations](https://docs.github.com/en/rest/checks/runs#create-a-check-run), [required status checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#require-status-checks-before-merging).
