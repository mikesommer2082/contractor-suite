# Contractor Financial Suite (web)

Multi-tenant web version of the Contractor Financial Suite: pricing database,
estimates, customers and billing for general contractors. Built with Next.js
and MySQL, hosted on Hostinger (Business plan, Node.js web app) and deployed
from this repository.

The Windows PC app (Flask + SQLite) is the blueprint for features and rules.

## Status

Phase 1 (accounts): sign-up creates a company and its owner; login/logout;
password reset, email confirmation and invites by email link; team page with
Owner / Estimator / Viewer roles; company settings. All company data goes
through `src/server/*` functions that take a `TenantContext` and filter by its
`companyId`. Tests in `tests/` prove one company can't read or change another's.

## Run locally

1. Node.js 22 or newer.
2. `npm install`
3. Copy `.env.example` to `.env.local` and fill in the `DB_*` settings.
4. `npm run db:migrate` to create tables.
5. `npm run dev` and open http://localhost:3000

## Deploy on Hostinger

hPanel > Websites > Add website > Node.js app > import from GitHub, pick this
repository and the `main` branch.

- Framework: Next.js (build `npm run build`, start `npm start`)
- Node version: 22
- Environment variables: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`,
  `DB_NAME` from the database's Connection page in hPanel (see `.env.example`).
- After the first deploy, run the migrations once (see below), then open
  `/api/health`. It should show `"database": "ok"`.

Hostinger limits to keep in mind: each request is cut off at 120 seconds, and
always-running background workers are not supported. Long work (price
refreshes) runs on Apify and reports back by webhook, with an hPanel cron job
as a backup.

## Tests

Tests need a MySQL or MariaDB server. They wipe and rebuild the database named
by `TEST_DB_NAME` (default `suite_test` on 127.0.0.1, user `suite`, password
`suitepass`; override with `TEST_DB_HOST`, `TEST_DB_USER`, `TEST_DB_PASSWORD`).

    npm test

## Database migrations

- Change `src/db/schema.ts`, then `npm run db:generate` to write a migration
  into `drizzle/`. Commit it.
- Pending migrations run automatically when the server starts
  (`src/instrumentation.ts`), so a deploy updates the database by itself.
  `npm run db:migrate` does the same by hand.

## Rules

- Money is stored as integer cents.
- Every business table has `company_id`, and all queries go through the data
  layer that filters by the signed-in user's company.
- Secrets live only in environment variables, never in the repository.
