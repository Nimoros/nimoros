---
name: runtime-counter-fixture
description: A synthetic integer-only module for testing the local NIMOROS runtime.
---

The approved entry point returns the integer 7. It does not call either imported function, access memory, or request a capability. The backend instruments its instructions before execution.

The complete source of the accompanying skill.wasm is this WebAssembly text.

```wat
(module
  (import "nimoros" "fuel" (func))
  (import "nimoros" "request" (func (param i32) (result i32)))
  (func (export "run") (result i32) i32.const 7))
```
