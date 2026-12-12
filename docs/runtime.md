# Local runtime

NIMOROS can execute one approved `skill.wasm` inside a disposable WebAssembly instance on macOS or Linux using Node.js 22.13 or later. Enable it in the shell that invokes the local CLI. A backend self-test must pass in that process. The web workspace can display an exported audit file in the current tab. Static scans, CI checks, imports, publications, and monitoring use the static analyzer.

## Try the synthetic counter

Run these commands from the repository root. They create a private temporary directory for the sample, approval database, configuration, and audit export. The sample's complete source is in its SKILL.md. Its entry point returns 7 without requesting a capability.

```sh
runtime_demo_dir=$(mktemp -d)
cp -R samples/runtime-counter/skill "$runtime_demo_dir/skill"
cp samples/runtime-counter/policy.json "$runtime_demo_dir/policy.json"
chmod 600 "$runtime_demo_dir/policy.json"
export NIMOROS_STATE_DIR="$runtime_demo_dir/state"
node bin/flowmead.mjs runtime status
node bin/flowmead.mjs approve --path "$runtime_demo_dir/skill"
```

Review the manifest digest and static evidence printed by `approve`. A binary module can have partial static coverage. Enter the exact 64-character digest from that review.

```sh
read -r reviewed_digest
node bin/flowmead.mjs approve --path "$runtime_demo_dir/skill" --digest "$reviewed_digest" --confirm
NIMOROS_RUNTIME_ENABLED=1 node bin/flowmead.mjs runtime status
NIMOROS_RUNTIME_ENABLED=1 node bin/flowmead.mjs runtime run --path "$runtime_demo_dir/skill" --policy "$runtime_demo_dir/policy.json" --confirm
node bin/flowmead.mjs runtime audit --json --out "$runtime_demo_dir/audit.json"
```

The run prints a fresh run ID, `"status":"completed"`, `"value":7`, and `"fuelUsed":2`. Open **Runtime activity** in the workspace at `/app/runtime` and select the exported file to inspect the event timeline. Export writes a new file with mode 0600. Choose a new filename for the next export. Unset `NIMOROS_STATE_DIR` when finished to return to the usual local state.

## Enforced profile

- The host copies the exact entry bytes from a complete, matching installed-skill approval. Capture rejects symlinks, hardlinks, ambiguous paths, incomplete files, and unsupported directory entries. The guest receives a compiled module made from that capture.
- Guest code runs in a separate V8 worker with an empty environment and two integer imports, `nimoros.fuel()` and `nimoros.request(index)`. It exports `run(): i32`. Direct filesystem access, direct sockets, process creation, host control sockets, WASI and shared guest memory have zero capabilities in this profile. Guest scratch space is private linear memory, initially zero or populated by admitted module data, with a maximum of 1 MiB.
- The restricted integer ABI accepts modules up to 64 KiB, at most 32 local functions, bounded nesting, and acyclic direct calls. Admission instruments executable instructions to enforce 100,000 units of fuel. Each run has a 15-second wall deadline and at most 32 indexed broker requests. Worker limits bound the V8 heap and stack. The worker is terminated on completion, failure, wall timeout, fuel exhaustion, or stop.
- Only a host-defined HTTPS GET or HEAD capability can produce an outbound request. The host checks the exact operation, approved digest, resource, method, origin, credential reference, and current review policy. Only an integer HTTP status can reach the guest. Headers, response bodies, host secrets, and arbitrary URLs cannot cross the guest ABI. Broker policy, scopes and examples are documented in [Runtime permissions](./runtime-permissions.md).
- A trusted terminal can select `once`, `always`, or `deny` when prompted. The prompt displays the skill identity, approved digest, runtime policy digest, operation, path, destination, credential reference, and reason. A missing TTY, unrecognized choice, aborted prompt, or timeout denies a new request. A policy denial takes precedence over saved grants. A previously reviewed, current scoped grant can satisfy the same capability without prompting.
- Supported isolation applies to executions started through `runtime run`. JavaScript, Python, shell programs, and general WASI binaries require different execution environments. Unavailable backends and incompatible modules cause the CLI to refuse the run.

## Inspect and stop

```sh
node bin/flowmead.mjs runtime permissions --json
node bin/flowmead.mjs runtime revoke --id GRANT_ID
node bin/flowmead.mjs runtime stop --id RUN_ID
node bin/flowmead.mjs runtime audit --json
```

Use Ctrl+C in the terminal that started a run, or invoke `stop` from a second terminal using the same local state directory. The CLI displays the run ID before starting the guest. A stop targets only that run. The broker cancels outstanding work and the host joins the terminated worker. A second invocation can inspect the locally recorded events while the first is waiting on a permission.

The audit stores event types, operation categories, timestamps, run IDs and hashes locally in `approval.sqlite`. Its export contains the latest 100 runs and up to 128 recent events per run. Local permission review includes the exact scoped origins and resource paths. Audit exports omit these fields, credential names/values, repository and skill paths, reviewer notes, output bodies and guest source. A denied operation produces exit 2, an emergency stop produces 130, wall timeout produces 124, and other failures produce 1.

A failed integrity check requires a fresh static review. A revised runtime policy invalidates previous scopes. If backend verification fails, run `runtime status` with the opt-in environment variable on a supported host. Running without the environment variable leaves the feature disabled. Exported audits can be inspected while execution is disabled.

## Local checks

```sh
node_modules/.bin/jiti lib/runtime/cli.test.ts
node_modules/.bin/jiti lib/runtime/backend.test.ts
node_modules/.bin/jiti lib/runtime/broker.test.ts
python3 scripts/test-runtime-tty.py
```

The CLI and backend tests execute synthetic modules with a real local WebAssembly engine. The POSIX terminal test requires Python 3 and exercises deny, a second terminal's stop request, Ctrl+C, and expiry while waiting for permission. Broker transport tests use local fixtures and dummy credentials. Live external delivery and arbitrary installed skills are outside these checks.
