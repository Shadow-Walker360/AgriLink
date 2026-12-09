# AgriLink Deployment Record

## 1. Project Overview

AgriLink is an agricultural marketplace connecting farmers and buyers through a digital platform. It consists of a React frontend, a NestJS backend, and a PostgreSQL database.

The frontend and backend are deployed together as one Render Web Service.

## 2. Actual Deployment Details

| Item | Deployed Configuration |
|---|---|
| Hosting platform | Render |
| Service | AgriLink Web Service |
| Hosting plan | Free |
| Region | Oregon, USA (US West) |
| Repository | https://github.com/Shadow-Walker360/AgriLink |
| Deployment branch | `main` |
| Database | PostgreSQL hosted on Neon |
| Live application | https://agrilink-40fk.onrender.com |
| API health endpoint | https://agrilink-40fk.onrender.com/api/v1/health |
| First deployment date | 7 December 2026 |
| First deployment time | Approximately 11:47 AM |
| Deployed commit | `c48495c1e13f21dcf0c4e3c567543c792668cd04` |
| Developer | Collins Joshua |
| Development approach | Individual / Solo Project |

### Render service configuration

| Setting | Actual Value |
|---|---|
| Root Directory | Repository root |
| Build Command | `npm run setup && npm run build` |
| Pre-Deploy Command | Not configured |
| Start Command | `npm run migrate && npm start` |
| Auto-Deploy | On Commit |
| Branch | `main` |
| Pull Request Previews | Off |
| Health Check Path | Not configured in Render dashboard |

The application health endpoint is available at `/api/v1/health`, although a Render health-check path has not been configured in the dashboard.

**Free-plan limitation:** Render may spin down the service after inactivity. The first request after a period of inactivity can therefore take longer to respond.

## 3. Deployment Architecture

| Component | Technology | Responsibility |
|---|---|---|
| Frontend | React, TypeScript, Vite | User interface and marketplace experience |
| Backend | NestJS, TypeScript | API, authentication, business logic and application services |
| Database | PostgreSQL on Neon | Persistent application data |
| Hosting | Render | Application hosting and deployment |
| Payments | M-Pesa integration | Payment workflow support |

The backend serves the built frontend, allowing the application to operate from one public address.

The website is served from `/`, while API endpoints are served under `/api/v1`.

## 4. Deployment Process

1. The application source code was maintained in the GitHub repository.
2. The repository was connected to Render.
3. Render was configured to use the `main` branch.
4. The build command installed API and frontend dependencies and built both applications.
5. The application connected to the hosted PostgreSQL database.
6. Database migrations were executed through the configured start command.
7. Render started the application.
8. The live application and API health endpoint were checked.

### Deployment commands

**Build:**

```bash
npm run setup && npm run build
```

**Start:**

```bash
npm run migrate && npm start
```

## 5. Deployment Verification

The following checks were performed:

| Check | Result |
|---|---|
| Render deployment completed | Successful |
| Live application accessible | Verified |
| API health endpoint | Returned `{"status":"ok"}` |
| Database connection | Verified |
| Database migrations | Applied successfully |
| Production frontend build | Passed locally |
| Backend TypeScript typecheck | Passed |
| Backend production build | Passed |
| Backend unit tests | 14 suites passed, 118 tests passed |

### End-to-end testing

An earlier full end-to-end test run passed all seven suites, with 111 tests passing.

A later repeat encountered intermittent Neon database connectivity failures, including DNS resolution and connection-reset errors. Database connectivity was subsequently verified, and after correcting SSL configuration in the database test helpers, the targeted database-integrity suite passed all 13 tests.

The later full end-to-end run was not confirmed successful after those changes. This limitation is recorded rather than presenting an unverified result as a successful final run.

## 6. Deployment Issues and Resolutions

| Issue | Cause | Resolution |
|---|---|---|
| Hosted database connection failures during testing | Intermittent DNS and connection-reset errors | Verified database connectivity and corrected SSL handling in test helpers |
| Database-integrity tests initially had SSL configuration inconsistencies | Test helpers did not use the same SSL configuration as the application | Updated test helpers to use the shared database pool configuration |
| Frontend and backend needed to deploy together | Separate application build and serving requirements | Configured the backend to serve the built frontend |
| Render free instance may be slow after inactivity | Free hosting instances can spin down | Documented the cold-start limitation |

## 7. Current Repository and Deployment Status

The first live deployment uses commit:

`c48495c1e13f21dcf0c4e3c567543c792668cd04`

The project has since undergone additional local submission preparation and verification on the branch:

`submission-sync-20261209`

These newer local changes have not yet been pushed to GitHub `main` or deployed to Render.

Therefore, the currently live application still represents the earlier deployed commit. The final submission repository and live deployment must be synchronized before claiming that the latest prepared version is deployed.

## 8. Issues Encountered During Development

The project required troubleshooting across frontend integration, backend configuration, database connectivity, deployment and automated testing.

One important lesson was that a successful local build does not automatically guarantee a successful hosted deployment. Environment variables, database SSL requirements, deployment configuration and hosted database availability all need to be verified.

## 9. Updating and Rollback

The deployment is configured to automatically deploy new commits pushed to the `main` branch.

Before a production update:

1. Verify that the intended changes are committed.
2. Run the relevant local build and test checks.
3. Confirm that environment variables and database configuration are correct.
4. Push the approved changes to the deployment branch.
5. Monitor the Render deployment.
6. Verify the live application and API health endpoint.

If a deployment introduces a problem, redeploy the previous stable commit through Render.

Database backups should be considered before migrations because rolling back application code does not automatically reverse database schema changes.

## 10. Developer Declaration

AgriLink was developed as an individual project by Collins Joshua.

The deployment was configured using GitHub, Render and Neon PostgreSQL. The deployment record reflects the actual hosting configuration and the verification work performed during project preparation.

**Developer:** Collins Joshua
**GitHub:** Shadow-Walker360
**Repository:** https://github.com/Shadow-Walker360/AgriLink
**Live Application:** https://agrilink-40fk.onrender.com
