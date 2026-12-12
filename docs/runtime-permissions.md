# Local runtime permissions

The optional NIMOROS runtime can broker a bounded HTTPS request on behalf of an approved WebAssembly module. Its only guest input is the index of a capability chosen in the local configuration. The module receives an integer HTTP status or -1 on denial or failure. A response body, response headers, environment values and an underlying socket never cross into WebAssembly.

Save an owner-controlled JSON file outside the installed skill. Keep the directory and file writable only by their owner. The example below grants the ability to request a permission prompt. Its example domain is for illustration. Choose a service you control before running a brokered request.

```json
{
  "schemaVersion": 1,
  "policy": {
    "name": "Reader runtime permissions",
    "version": 1,
    "operations": { "external_api": "review", "transaction": "deny" },
    "unresolved": "deny",
    "credentials": [{
      "reference": "MARKET_API_KEY",
      "origins": ["https://api.example.org"],
      "placements": ["authorization"],
      "allowedUses": [{
        "origin": "https://api.example.org",
        "placement": "authorization",
        "method": "GET",
        "headerName": "Authorization"
      }]
    }]
  },
  "capabilities": [{
    "operation": "external_api",
    "url": "https://api.example.org/prices",
    "method": "GET",
    "credential": "MARKET_API_KEY",
    "reason": "Check the market endpoint status"
  }]
}
```

Use an empty capabilities array for a run with no brokered requests. An optional uppercase credential field names one host environment variable. The host uses this value in a Bearer authorization header following approval. The guest cannot supply paths, hosts, query strings, request bodies or headers. GET and HEAD requests use an exact HTTPS hostname, port 443, and a fixed plain resource path. Each call resolves DNS again, rejects private/reserved or mixed answers, establishes TLS directly to a validated IP, and rejects redirects. Responses expose only status. The broker allows at most 32 requests per run and one outstanding request. Network requests time out after eight seconds.

Each prompt identifies the skill, approved SHA-256 digest, operation, exact destination, resource, method, credential reference and reason. Deny policy takes precedence over grants. Allow once applies to the current call. Always allow creates an owner-local grant for this exact skill, approval generation, configuration and capability index. Changing policy or capabilities invalidates earlier grants when the next run opens. Reapproving a skill clears its grants, including when content is changed and then reverted. Without input a prompt denies after 15 seconds or earlier when the run stops. Disconnecting the runtime aborts in-flight network operations. Revocation prevents later requests and cancels an active persistent-grant request when the broker next checks its permission.

A local `approve --policy <file>` saves the normalized policy with the approved digest. The broker evaluates the original rules and the runtime configuration for every request. A denial in either policy takes precedence. A web review attests the digest of its normalized policy. For `approve --from-report`, place that same exported project policy in the runtime configuration. The paired approval response contains a digest and version, keeping workspace rules private. An older approval that recorded a policy version without the rules or digest remains available for scan, verification and restore. For runtime use, review it again with its original policy file or current web approval proof.

Permissions are stored in the owner-only approval database under `NIMOROS_STATE_DIR`. Use the runtime CLI to inspect and revoke grants. The local audit records events such as requests, allowed or denied operations and failures. Its export omits resource paths, destination names, header values and response data.

Run `NIMOROS_TEST_BROKER_LOOPBACK=1 node_modules/.bin/jiti lib/runtime/broker.test.ts` to exercise the full local fixture. The approved synthetic module requests capability zero, a test-only transport sends a dummy credential to an ephemeral loopback HTTP server, and the module receives status 202. Production transport requires public HTTPS.
