# Contributing to NIMOROS

For a bug report, include the version or commit, a minimal example, and the expected and actual results. For a suspected vulnerability, follow [the private reporting guide](SECURITY.md).

## Make a change

1. Fork [Nimoros/nimoros](https://github.com/Nimoros/nimoros) and create a topic branch from `main`.
2. Keep the pull request focused on one change. Add a regression test for a bug fix. Use synthetic examples and keep credentials, workspace data, and private source files out of commits and screenshots.
3. Push the branch to your fork and open a pull request against `Nimoros/nimoros:main`. Describe what changed, why it matters, and which checks you ran.

## Run the checks

Use Node.js 24 to match CI. From the project root, run the following commands.

```sh
npm ci --legacy-peer-deps
npm run lint
npm run typecheck
npm test
npm run build
```

For browser changes, run `npm run test:browser` after building. Set `CHROME_BIN` if Chrome or Chromium is outside the default locations. For database changes, run `npm run test:postgres` with PostgreSQL tools on your path or set `NIMOROS_PG_BIN` to their directory. Both suites use temporary storage.

## Review and release

Check the `verify` job on your pull request and address any failures or review comments. A maintainer reviews changes before merging. Public commits are never automatically copied into the private core. A public merge does not guarantee a production release.
