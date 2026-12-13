# Monitoring a reviewed skill

Open a completed public GitHub report in the workspace. Accept the report after review or choose it as the reviewed project baseline. Select Watch skill. Choose a branch, tag or the latest stable published GitHub release, a policy version, and a cadence of 5 minutes to 7 days. A commit hash always identifies the same snapshot. Choose a moving reference to detect upstream updates.

The worker resolves branches and tags in their own Git ref namespaces and follows annotated tags to the pinned commit. The release channel follows GitHub's latest stable published release and resolves its tag. Each changed snapshot goes through the existing static inspection worker and scan-job history. Open an alert to review the report or exact finding. The workspace records installed integrity through paired local observations independently of upstream updates. [Git references](https://docs.github.com/en/rest/git/refs#get-a-reference), [annotated tags](https://docs.github.com/en/rest/git/tags#get-a-tag), [latest release](https://docs.github.com/en/rest/releases/releases#get-the-latest-release).

## Run manual inspections in the background

Run the workers from the project root with the same database and GitHub settings as the web server. For PostgreSQL, run `npm run db:migrate` before starting any process. For local SQLite, use the same `FLOWMEAD_DB_PATH` and keep one shared database file on persistent storage.

Start a supervised Node process on the same application revision as the web server.

```sh
npm run worker
```

The server can start a queued GitHub inspection immediately after replying. The worker continues processing saved jobs when the browser closes or a web server restarts. It checks every two seconds while idle. Up to three manual inspections run concurrently across processes. A lost lease expires after 75 seconds. A new worker can then reclaim the job. Temporary gateway and timeout errors retry after two and four seconds, with a maximum of three attempts including the first. A GitHub quota error reports the provider's retry time directly. Cancelling a job prevents any late result from being saved.

If the hosting service only offers scheduled jobs, run `npm run --silent worker:once` every minute. One invocation starts at most 30 jobs in batches, stops claiming new work after 45 seconds and waits for the last batch to finish. Delayed retries wait for the next invocation. Give the scheduler enough time to finish active work. For the continuous process, SIGTERM and SIGINT stop new claims after the current batch.

## Schedule watch checks and maintenance

```sh
npm run monitor:once
```

Schedule this command every minute using a service manager or cron. For example, replace /path/to/nimoros with the checkout and ensure the scheduler's PATH contains Node.js and npm.

```cron
* * * * * cd /path/to/nimoros && npm run --silent monitor:once
```

At most two watches run concurrently across workers. A run takes additional batches while work is due, up to 32 checks or 45 seconds of new claims. Then it processes notification deliveries and purges expired items under configured retention policies. Empty runs report an empty checks array. Manual Recheck makes a watch due. The next worker invocation performs it. Pausing a watch invalidates its running lease and cancels the associated scan job. A restarted worker can reclaim abandoned leases after two minutes. Inspection errors leave the last successful commit, report and reviewed baseline intact. Failed checks back off exponentially from one minute, or 15 minutes for a reported rate limit, up to 24 hours.

Both workers update `nimoros.worker_heartbeats` in UTC. Track the last successful `inspections` and `monitor` check timestamps along with the age of the oldest pending job. Investigate missing heartbeats, repeatedly overdue watches, or rising queue age. Keep the monitor scheduler running even when no watches exist so retention and email delivery continue.

Upstream, analysis configuration and installed integrity changes carry separate labels. Alerts cover changed credential destinations, expanded operations, dependency metadata, new policy violations and coverage regressions. Multiple conditions on the same new access are grouped into one evidence-linked alert. Read, acknowledge, snooze and resolve apply to the alert. The reviewed baseline is retained throughout.

Notification delivery is opt-in. Configure a destination in Integrations and enable its channel. Queued events and delivery state persist in the workspace database. Workspace backups should include watches, alerts, scan jobs and notification state. After restoring a database, start the worker again and inspect Monitoring and Integrations for failures.

## Weekly security summaries

In Integrations, configure the email channel and select **Enable weekly summary**. This schedules a separate summary every seven days, starting one week after enrollment. The email includes counts of saved reports dated within that period, new monitoring alerts and failed inspections. It excludes code, findings, repository names and workspace identifiers. If the worker misses several weeks, it sends only the latest completed interval. Disable it at any time to cancel pending summaries. Changing or disconnecting the email channel clears enrollment.
