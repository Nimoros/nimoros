# Evidence explanations

Open `/app/analyst` and select a saved report. To investigate a change, select
a second snapshot from the same project and source scope. The Explain and
Explain comparison links open these selections directly. Sample reports and unsaved previews can be explained in the current browser tab. A citation opens its
redacted evidence in the source report. The local answer uses the report's
recorded policy result, findings, coverage and comparison. Missing evidence
and differences from the current evaluation engine appear in the explanation.

## Optional OpenAI ranking

The default local explanation needs no external account. To enable model
ranking, set both server-side environment variables and restart the app.

| Variable | Value |
| --- | --- |
| `NIMOROS_ANALYST_OPENAI_KEY` | An OpenAI API key that can create Responses |
| `NIMOROS_ANALYST_MODEL` | A model available to that key with strict JSON Schema support on the Responses API |

A user opts in separately for each answer. The server classifies the question
locally. It sends the topic, broad coverage status and at most six temporary
evidence IDs with their operation types, policy outcomes, change flags,
credential presence, request placement and destination resolution. Source
code, filenames, hostnames, variable names, policy text, user questions,
report IDs, review decisions and cookies stay out of this request.

The server calls `https://api.openai.com/v1/responses` with `store: false`
and an empty tool list. The model ranks citations. NIMOROS generates the
conclusion, rationale, limitations and next steps from the selected snapshots.
Unknown, repeated or omitted IDs, additional claims, refusals and timeouts
produce a local answer. Model ranking is limited to four concurrent requests
and thirty attempts per minute per server process. Consult the official
[Responses API reference](https://developers.openai.com/api/reference/resources/responses/methods/create)
and [structured output guide](https://developers.openai.com/api/docs/guides/structured-outputs).

Run `npm test` to exercise workspace authorization, minimization, invalid
citations, model refusals, timeouts and local fallback with a fake transport.
