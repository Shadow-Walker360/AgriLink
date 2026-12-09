# 0002. One deployable modular monolith that also serves the web app

Status: Accepted.

## Context

The team is small, the product is early, and the target machines are modest. The design documents already recommend a modular monolith. The web app is a static single-page app that talks only to this API.

## Decision

- One NestJS process containing all server modules, with one-way dependencies between them (see [architecture.md](../architecture.md)).
- The same process serves the built web app (`client/dist`) and the API under `/api/v1`.
- Background work runs in the same process, guarded by a database advisory lock so only one instance runs it.

## Consequences

Good:

- One thing to build, deploy and monitor. No cross-origin configuration.
- Transactions can span modules, which payments, ledger and orders rely on.
- Runs comfortably in 100 MB.

Costs:

- The web app and API release together.
- A heavy job could compete with requests for the same process. The job is light and bounded (50 payments per run).
- Rate-limit counters live in process memory, so with several instances limits are per instance.

## Alternatives considered

| Option | Why not |
|---|---|
| Separate web host and API | More moving parts and a CORS surface, for no benefit at this size |
| Microservices | Distributed transactions across payments, ledger and orders would be hard to make correct, and would multiply deployment work |
| Separate worker process | Reasonable later. The advisory lock already makes the job safe to move |

## When to revisit

If request volume needs the job isolated, or the web app needs a different release cadence, split the web app onto static hosting and run the job as a second process. No code boundaries need to change.
