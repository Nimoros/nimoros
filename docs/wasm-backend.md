# Local WebAssembly runtime profile

NIMOROS provides a local execution path for approved skills that include a module built for its restricted WebAssembly ABI. The backend supports macOS and Linux with Node.js 22.13 or later and a working V8 WebAssembly engine. It requires `NIMOROS_RUNTIME_ENABLED=1`. An in-process capability check runs fixed, first-party probes before admitting a user module. The probes verify arithmetic, automatic fuel exhaustion, a failed memory expansion, broker denial and emergency-stop cleanup. A failing check refuses execution.

Only the explicit local run command can enter this backend. The web server, scheduler, continuous integration, imports and static analyzer work independently. A run takes a bounded copy of the selected bytes. Edits to the original buffer or installed file cannot alter the running module. Digest approvals and human permission decisions are applied by the local CLI and broker.

## Module interface

Declare these two function imports in this order and export a defined function `run(): i32`.

| Function | Meaning |
| --- | --- |
| `nimoros.fuel(): void` | Trusted execution counter. NIMOROS inserts a call before each original instruction during admission, including loop branches. Guest authors need only declare the import. |
| `nimoros.request(capabilityIndex: i32): i32` | Request an operation from the trusted broker using an index into the reviewed host configuration. The result is a bounded integer, such as an HTTP status or -1 for denial. Unknown indices are reported to the broker as a denied request. |

The module may declare one private linear memory, with an explicit maximum, for disposable scratch data. A fresh instance starts with zeroed memory and any bounded static data segments supplied in the admitted module. The worker is terminated and its memory discarded after every run. Filesystem and credential material are not mapped into WebAssembly memory. The guest cannot call host processes, raw sockets, filesystem APIs, clocks, environment APIs or WASI. The only host application operation available to the guest is a broker request. The broker decides what action, if any, to perform for a capability index. A guest cannot supply a hostname, filename, command or credential value through this ABI.

The admitted instruction set supports i32 constants, local variables, comparisons, integer arithmetic, direct acyclic function calls, structured control flow, and bounded 8/16/32-bit i32 memory operations. The validator rejects custom/start sections, tables, indirect calls, shared memory, threads, floats, SIMD, bulk memory and additional imports or exports. Ordinary JavaScript, Python and general-purpose WASI binaries require a different runtime and are ineligible here.

## Enforced limits

| Resource | Maximum |
| --- | --- |
| Module bytes | 64 KiB |
| Static instructions | 8,192 |
| Guest execution budget | 100,000 metered instructions |
| Wall-clock duration | 15 seconds, including permission waits and broker calls |
| Guest memory | 1 MiB (16 WebAssembly pages) |
| Defined functions and structured nesting | 32 each |
| Locals and parameters per function | 128 total, with at most 8 parameters |
| Broker requests | 32 |
| Active guest workers | One per local CLI process |

A trusted Node worker runs the admitted module with empty environment, empty execution arguments and capped V8 heap/stack settings. Worker heap limits constrain the trusted wrapper; the separate WebAssembly declaration check and native V8 memory maximum enforce guest linear memory. Fuel gives a deterministic upper bound on executed guest instructions. A separate deadline covers worker initialization, guest execution and waits. Stopping a run aborts the broker request lifetime and terminates the actual worker before returning to the CLI. Guest code cannot access the shared two-integer mailbox used by the host shim.

A runtime audit describes executions and requests initiated through this entry point. It has no visibility into a skill launched independently by another application. V8, Node.js and the operating system form part of the trusted runtime. [WebAssembly security model](https://webassembly.org/docs/security/), [WebAssembly instruction encodings](https://webassembly.github.io/spec/core/binary/instructions.html), [Node.js worker threads](https://nodejs.org/api/worker_threads.html).
