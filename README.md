# Contractor Financial Suite (web)

Multi-tenant web version of the Contractor Financial Suite: pricing database,
estimates, customers and billing for general contractors. Built with Next.js
and MySQL, hosted on Hostinger (Business plan, Node.js web app) and deployed
from this repository.

The Windows PC app (Flask + SQLite) is the blueprint for features and rules.

## Status

Phase 0 (setup): starter app, MySQL connection, `/api/health` check.

## Run locally

1. Node.js 22 or newer.
2. `npm install`
3. Copy `.env.example` to `.env.local` and set `DATABASE_URL`.
4. `npm run db:migrate` to create tables.
5. `npm run dev` and open http://localhost:3000

## Deploy on Hostinger

hPanel > Websites > Add website > Node.js app > import from GitHub, pick this
repository and the `main` branch.

- Framework: Next.js (build `npm run build`, start `npm start`)
- Node version: 22
- Environment variables: `DATABASE_URL` (see `.env.example`). The database
  host for an app on the same Hostinger plan is usually `localhost`.
- After the first deploy, run the migrations once (see below), then open
  `/api/health`. It should show `"database": "ok"`.

Hostinger limits to keep in mind: each request is cut off at 120 seconds, and
always-running background workers are not supported. Long work (price
refreshes) runs on Apify and reports back by webhook, with an hPanel cron job
as a backup.

## Database migrations

- Change `src/db/schema.ts`, then `npm run db:generate` to write a migration
  into `drizzle/`. Commit it.
- `npm run db:migrate` applies pending migrations to the database in
  `DATABASE_URL`.

## Rules

- Money is stored as integer cents.
- Every business table has `company_id`, and all queries go through the data
  layer that filters by the signed-in user's company.
- Secrets live only in environment variables, never in the repository.
