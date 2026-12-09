# Submission checklist

Use this before you submit. For each area it shows where the evidence is, and what is left for you to do. This version includes the individual-submission path.

## Files the brief says will be checked

| File or evidence | State in this project | Left before submission |
|---|---|---|
| `README.md` | Features, tech stack, setup, screenshots, advanced feature and limitations are documented | Replace the live-address placeholders with the real deployed address; verify every link and screenshot |
| `DEPLOYMENT.md` | Deployment approach, API/frontend arrangement and previously resolved issues are documented | Complete the deployment record with the real host, region, database, URL, date and deployed commit; add only issues you actually encountered |
| `api/test/*.e2e-spec.ts` | 7 end-to-end suites; documentation reports 111 tests | Run against a dedicated PostgreSQL test database and record the actual result |
| `api/src/**/*.spec.ts` | 14 unit suites; documentation reports 118 tests | Run and record the actual result |
| `CONTRIBUTIONS.md` | Individual/solo contribution template | Complete every section truthfully, including AI assistance and areas you did not personally build |
| GitHub repository | CI workflow and pull-request template are included in the ZIP | Push to your real repository; retain a genuine, understandable commit history under your own account |
| Live application | Deployment instructions are included | Deploy frontend/API and database; verify public access and the health endpoint |

## Rubric

| Area (weight) | Evidence in the project | What remains |
|---|---|---|
| Core functionality (25%) | Registration, listings, offers, orders, payments, delivery, settlement, refunds, disputes, admin, USSD | Deploy and manually demonstrate the full journey. Record any unavailable live integrations honestly |
| Code quality and Git (5%) | Strict TypeScript configuration, modular structure, Prettier configuration, CI workflow, pull-request template, `CONTRIBUTING.md` | Run checks on a clean checkout. Push real commits. For a solo submission, show a clear single-author history; do not invent teammates or peer reviews |
| Testing and deployment (5%) | Unit and end-to-end test suites, PostgreSQL CI service, deployment guide | Run tests locally and confirm a green GitHub Actions run after pushing; verify the deployed site |
| UI and UX (10%) | Shared styles, responsive layouts, English/Swahili interface, screenshots | Inspect all key flows at desktop and mobile widths; capture final screenshots from the deployed version |
| Advanced feature (5%) | M-Pesa STK Push flow, double-entry ledger, reconciliation, USSD | Demonstrate the sandbox flow and explain the ledger; only perform a live payment if you have authorised live credentials and can safely make the transaction |
| Presentation and documentation (50%) | README, architecture, decision records, API reference, Postman collection, data model, security, operations, testing, deployment, demo script | Complete placeholders and records, prepare the Google Doc submission, rehearse the demo and explain limitations accurately |

## Before you press submit

1. The live website and API/health endpoint work from a phone on mobile data.
2. `npm run format:check`, `npm run typecheck`, `npm run build`, `npm run test:unit` and `npm run test:e2e` pass on a clean checkout. The end-to-end tests use a dedicated database whose name contains `test` because they erase its schema.
3. GitHub Actions has a successful run for the submitted commit.
4. The repository contains no `.env` file, passwords, tokens or private credentials. Search before pushing.
5. `CONTRIBUTIONS.md` is complete and truthful, including AI/tool assistance and work not personally completed.
6. `DEPLOYMENT.md` records what actually happened, not just the intended deployment procedure.
7. The README contains real URLs and final screenshots.
8. The Google Doc links the GitHub repository, live application and individual contribution record, and is accessible to the assessors.
9. Rehearse [the demo script](demo-script.md) and be ready to explain the architecture, tests, payment flow, known gaps and your own contribution.
