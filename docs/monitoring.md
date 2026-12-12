# Monitoring a reviewed skill

Open a completed public GitHub report in the workspace. Accept the report after review or choose it as the reviewed project baseline. Select Watch skill. Choose a branch, tag or the latest stable published GitHub release, a policy version, and a cadence of 5 minutes to 7 days. A commit hash always identifies the same snapshot. Choose a moving reference to detect upstream updates.

The worker resolves branches and tags in their own Git ref namespaces and follows annotated tags to the pinned commit. The release channel follows GitHub's latest stable published release and resolves its tag. Each changed snapshot goes through the existing static inspection worker and scan-job history. Open an alert to review the report or exact finding. The workspace records installed integrity through paired local observations independently of upstream updates. [Git references](https://docs.github.com/en/rest/git/refs#get-a-reference), [annotated tags](https://docs.github.com/en/rest/git/tags#get-a-tag), [latest release](https://docs.github.com/en/rest/releases/releases#get-the-latest-release).

## Run the scheduler

Run the worker from the project root with the same workspace database settings as the web server. For PostgreSQL, run `npm run db:migrate` before starting either process. For local SQLite, use the same `FLOWMEAD_DB_PATH` and keep a single shared database file on persistent storage.

```sh
npm run monitor:once
```

Schedule this command every minute using a service manager or cron. For example, replace /path/to/nimoros with the checkout and ensure the scheduler's PATH contains Node.js and npm.

```cron
* * * * * cd /path/to/nimoros && npm run --silent monitor:once
```

One invocation claims at most two due watches across all workers and then processes notification deliveries. Empty runs report an empty checks array. Manual Recheck makes a watch due. The next worker invocation performs it. Pausing a watch invalidates its running lease and cancels the associated scan job. A restarted worker can reclaim abandoned leases after two minutes. Inspection errors leave the last successful commit, report and reviewed baseline intact. Failed checks back off exponentially from one minute, or 15 minutes for a reported rate limit, up to 24 hours.

Upstream, analysis configuration and installed integrity changes carry separate labels. Alerts cover changed credential destinations, expanded operations, dependency metadata, new policy violations and coverage regressions. Multiple conditions on the same new access are grouped into one evidence-linked alert. Read, acknowledge, snooze and resolve apply to the alert. The reviewed baseline is retained throughout.

Notification delivery is opt-in. Configure a destination in Integrations and enable its channel. Queued events and delivery state persist in the workspace database. Workspace backups should include watches, alerts, scan jobs and notification state. After restoring a database, start the worker again and inspect Monitoring and Integrations for failures.
