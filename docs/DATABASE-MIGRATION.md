# SQLite to Supabase PostgreSQL cutover

## Current state

- The PostgreSQL import is complete: 18,014 records were independently
  reconciled. Do not rerun a data-transfer/import command as part of this
  cutover.
- The app runtime uses the generated client from
  `prisma/schema.postgres.prisma` and connects through
  `SUPABASE_POSTGRES_URL`.
- `DATABASE_URL` remains the SQLite URL for local Prisma operations and the
  disposable SQLite test harness. It is not the application runtime URL.
- `npm run dev` uses Supabase too. Do not set `SUPABASE_POSTGRES_URL` in
  `.env.development.local`: that file overrides `.env` and silently switches the
  database. To check a running dev server, open `/api/db-target`;
  `{"databaseIsLoopback":false}` means it is not a local database.
- Keep `PAYMENT_MAINTENANCE_WORKER=off` and `EMAIL_OUTBOX_WORKER=off` in
  `.env.development.local`, so that starting a dev server does not change orders
  or send queued emails on the shared database by itself.
- Keep `db/custom.db` and its verified backup unchanged.

## Do not use the legacy SQL files

`docs/legacy/supabase-migrations/0001_schema.sql`, `0002_rls.sql`, and
`seed.sql` (quarantined there in PR-07) describe a different snake_case schema
based on Supabase Auth profiles. They do not match the current Prisma/NextAuth
models. Do not run these files for this migration. Use the reviewed Prisma
migrations under `prisma/migrations/`.

The application accesses the database only from server-side Prisma code and
continues to use NextAuth. The access migration revokes table access from
`PUBLIC`, `anon`, and `authenticated`; no Supabase browser client or service-role
key is required for application database access.

## TLS and schema changes

The application enforces `sslmode=verify-full` for its Supabase connection.
`SUPABASE_DB_CA_CERT` is **required** when connecting to a Supabase host
(pooler or direct): Supabase Postgres presents a certificate signed by
Supabase's private CA (Supabase Root 2021 CA), which is not in the runtime's
trusted roots, so verify-full TLS fails without it. When the variable is set,
its certificate is supplied to Prisma as the trusted root (`sslrootcert`); when
it is unset for a Supabase host, the application fails fast with a clear error
instead of a cryptic TLS failure. Configure `SUPABASE_POSTGRES_URL` and
`SUPABASE_DB_CA_CERT` in the deployment environment. The standalone build
omits `.env`, so inject runtime secrets through the deployment platform and
include the CA certificate file at the configured path. Keep the URL
server-side and never print it.

Download the database CA certificate from Supabase **Database Settings →
SSL Configuration** and set its runtime path in `SUPABASE_DB_CA_CERT`.
`db:postgres:deploy` is only for a separately reviewed future schema change; it
is not required to complete the application cutover:

```powershell
npm run db:postgres:validate   # no connection
npm run db:postgres:status     # read-only; lists pending migrations
npm run db:postgres:deploy
```

That script uses `prisma migrate deploy`; it does not reset or push the schema.
Do not run schema-changing commands against production as part of this
application-only cutover.

## Completed data transfer

The PostgreSQL import has already completed and its 18,014 records were
independently verified. The transfer scripts remain available for controlled
recovery work, but do not use them against the production database for this
cutover.

## Cutover and rollback

The regular application runtime now uses the PostgreSQL Prisma client and
`SUPABASE_POSTGRES_URL`. SQLite tests select their generated SQLite client only
when launched through the marked disposable-database harness. Keep
`DATABASE_URL` pointed at SQLite and keep `db/custom.db` and its backup.

To roll back application traffic, redeploy the previous release against the
same PostgreSQL database. Do not switch back to SQLite: the cutover is
complete, production data lives in PostgreSQL, and the SQLite file is now
test-only (disposable isolated databases + local development). Do not delete
PostgreSQL data or the SQLite backup; reconcile writes made after cutover before
attempting another switch.
