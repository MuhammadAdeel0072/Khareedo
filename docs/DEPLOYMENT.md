# Deployment (what actually runs, and what does not)

This is the deployment model as evidenced in the repository. Anything not
listed here is unverified — do not assume it.

## Build and start

- `npm run build` generates the PostgreSQL Prisma client
  (`npm run db:generate:postgres`) and produces a Next.js **standalone**
  build (`output: "standalone"` in `next.config.ts`).
- The production server is started with
  `bun .next/standalone/server.js` (the `start` script). Bun is the
  **runtime** here, not the package manager — dependencies are installed
  with `npm` only (`package-lock.json` is the only lockfile; see
  `docs/PRISMA.md`).
- The standalone build omits `.env`, so runtime secrets must be injected
  through the deployment platform. The database CA certificate (when
  `SUPABASE_DB_CA_CERT` is set) must be present at its configured path.
- `next.config.ts` also serves the security headers (report-only CSP) and,
  only when `LOCAL_STORAGE_PROXY_URL` is set, a storage proxy for
  sandbox/CI previews. That proxy is unset in production.

## Vercel deployment

Import `MuhammadAdeel0072/Khareedo` in Vercel (framework preset: Next.js,
default build command `npm run build`, production branch `main`; PR branches
get Preview deployments). Enable **System Environment Variables** in project
settings — the app detects Vercel via `VERCEL`/`VERCEL_ENV`.

Platform behaviour implemented in code:

- **Trusted proxy:** Vercel's edge overwrites `X-Forwarded-For` (anti-spoofing)
  and sets `X-Real-IP` / `X-Vercel-Forwarded-For` to the client IP, so
  `TRUSTED_PROXY_IPS` is not required (and must not be set to a guess) on
  Vercel. Off Vercel, production still fail-boots without it. Never set
  `VERCEL`/`VERCEL_ENV` manually elsewhere, and never set the
  `KHAREEDO_ALLOW_UNSET_TRUSTED_PROXY_IPS` escape hatch on Vercel.
- **Database TLS:** set `SUPABASE_DB_CA_CERT_PEM` to the Supabase CA PEM
  content (Dashboard → Database Settings → SSL Configuration). It is
  materialised to a private temp file; verification stays `verify-full`.
  `SUPABASE_DB_CA_CERT` (file path) remains for Windows/VPS and is ignored on
  Vercel, so without the PEM variable the build stops with an error naming it.
- **Do not import a local `.env` into Vercel.** It contains machine-specific
  values (`SUPABASE_DB_CA_CERT`, a localhost `NEXTAUTH_URL`). The Vercel CLI
  does not read `.gitignore` and uploads `.env` by default; `.vercelignore`
  excludes env files, certificates and database dumps. Keep it in step with
  `.gitignore`.
- **Pooling:** use the Supabase **transaction pooler** (port 6543) in
  `SUPABASE_POSTGRES_URL` on Vercel. Code defaults `connection_limit=1` per
  function instance and adds `pgbouncer=true` on :6543 (explicit URL params
  win). Persistent runtimes keep session pooler + limit 3.
- **Workers/cron:** in-process interval workers are auto-disabled on Vercel.
  `vercel.json` schedules `GET /api/cron/email-outbox` (03:00 UTC daily) and
  `GET /api/cron/payment-maintenance` (04:00 UTC daily), authorized by
  `CRON_SECRET` bearer (fail closed if unset/short). **Plan limit:** Hobby
  cron jobs run at most once per day (within the scheduled hour); per-minute
  schedules need Pro. Daily-only means password-reset/verification mail and
  payment reconciliation can lag up to a day — a known limitation, not a
  silent one; upgrade the plan or use an external scheduler hitting the same
  secured endpoints more often if that lag is unacceptable. Cron only fires
  on the Production deployment.
- **Origin:** pin `NEXTAUTH_URL` to the production https origin in
  Production. In Preview it may be left unset: the app derives the origin
  from `VERCEL_BRANCH_URL`/`VERCEL_URL` (always HTTPS, Secure cookies on).
  Google OAuth redirect URIs must be registered per exact origin
  (`{origin}/api/auth/callback/google`); ephemeral preview URLs cannot be
  wildcard-registered — register a stable branch alias or leave Google unset
  in Preview.
- **Safepay stays sandbox.** Register the webhook in the Safepay sandbox
  dashboard (Developers → Endpoints) as
  `POST https://<production-domain>/api/webhooks/safepay` with
  `SAFEPAY_WEBHOOK_SECRET` + `PAYMENT_PAYLOAD_KEY` set in that environment.
  Do not register ephemeral preview URLs as the production endpoint.
- **Preview database:** never point Preview at the production database by
  default. Use a separate Supabase project/branch for Preview
  `SUPABASE_POSTGRES_URL` (+ its CA PEM); if none exists, Preview deploys
  must wait or run without DB-backed features — decide explicitly.
- **Migrations** are never run from the Vercel build. Apply reviewed
  migrations separately (`db:postgres:deploy`) only after the migration
  checkpoint is reconciled.

Environment variables (names only; set values in Vercel, never in git/chat):
Production + Preview: `SUPABASE_POSTGRES_URL` (secret, env-specific DB),
`SUPABASE_DB_CA_CERT_PEM`, `NEXTAUTH_SECRET` (secret, ≥32, different per env),
`NEXTAUTH_URL` (Production pinned; Preview optional), SMTP set
(`SMTP_HOST/PORT/SECURE/USER/PASSWORD/FROM`) for auth mail, optional Google
pair, Safepay sandbox set (`SAFEPAY_ENVIRONMENT=sandbox`,
`SAFEPAY_ENTRY_MODE`, `SAFEPAY_MERCHANT_API_KEY`, `SAFEPAY_SECRET_KEY`,
`SAFEPAY_RETURN_STATE_SECRET`, `SAFEPAY_WEBHOOK_SECRET`,
`PAYMENT_PAYLOAD_KEY`), `NEXT_PUBLIC_SUPABASE_URL` +
`SUPABASE_SERVICE_ROLE_KEY` (secret) for storage. Production only:
`CRON_SECRET` (secret, ≥16). Development: local `.env` equivalents.
Never set on Vercel: `TRUSTED_PROXY_IPS` (unneeded), escape hatches,
`DATABASE_URL`, `SUPABASE_DB_CA_CERT`, seed vars, `VERCEL*` system vars manually.

## Database

- Supabase PostgreSQL is the application database
  (`SUPABASE_POSTGRES_URL`, server-side only). SQLite is test-only.
- Schema changes reach Supabase **only** through the reviewed Prisma
  migrations in `prisma/migrations/`, applied with
  `npm run db:postgres:deploy` (`prisma migrate deploy`, with its own
  project-target check). See `docs/DATABASE-MIGRATION.md` and
  `docs/SQL-SAFETY.md`. Never run `db:push`, `migrate dev`, or `migrate
  reset` against the application database — those go through the guarded
  wrapper and refuse anything but a local `file:` target.
- Rollback is redeploying the previous release against the same
  PostgreSQL database (see `docs/DATABASE-MIGRATION.md`). There is no
  production SQLite fallback.

## Runtime assumptions

- **Single instance.** The payment-maintenance worker is in-process
  (`src/instrumentation.ts`) and rate limiting is in-memory, so each
  instance reports its own worker state and enforces its own limits. A
  multi-instance or serverless deployment needs a shared store for the
  worker and the limiter, and should call
  `POST /api/admin/payments/maintenance` on a schedule instead of relying
  on the in-process worker (set `PAYMENT_MAINTENANCE_WORKER=off` there).
- Health is exposed at `GET /api/health` (public, no-store). Errors are
  captured centrally and, when configured, emailed (see
  `docs/ERROR-MONITORING.md`). The worker health check, monitoring
  checklist, and recovery procedure are in `docs/WORKER-HEALTH.md` (D15).
- Process supervision is systemd: `deploy/khareedo.service` runs the
  standalone server (`bun .next/standalone/server.js`, `NODE_ENV=production`)
  as a single service, restarts it on failure, and routes logs to the
  journal (see `docs/WORKER-HEALTH.md` §8). The unit's VPS-specific
  values (user, checkout path, bun path, env file) are marked
  **operator to confirm** in the file — it has been syntax-checked
  locally (`systemd-analyze verify`) but not installed or tested on the
  VPS, which this repo cannot access.
- CI is the `Khareedo CI` workflow (`.github/workflows/ci.yml`): `npm ci`,
  both Prisma clients, typecheck, lint, `test:db`, production build.

## Production security configuration (Phase 2)

Complete these once the hosting environment is chosen (Q-01). Until
then the app runs in its fail-safe posture: secure by default, with
per-IP features degraded rather than spoofable.

- **HTTPS + `NEXTAUTH_URL`.** Production must be HTTPS with `NEXTAUTH_URL`
  set to the production `https://` origin. Without it the session cookie
  is served without `Secure` and NextAuth derives the origin from request
  headers; the app logs a loud warning at startup. A non-localhost
  `http://` `NEXTAUTH_URL` in production fails fast at startup. See
  `src/lib/auth.ts` and `src/lib/site-url.ts`.
- **`NEXTAUTH_SECRET` ≥ 32 characters** (`openssl rand -base64 32`). A
  shorter secret works but logs a loud `SECURITY` warning at startup.
  The CI build step still uses an 18-character dummy — lengthen it in
  `ci.yml` (a one-line change; the GitHub App cannot edit workflows, so
  the operator applies it).
- **Trusted proxy — `TRUSTED_PROXY_IPS`.** Comma-separated list of the
  production proxy's IPs. Accepted entries: a single IPv4 address
  (`127.0.0.1`), a single IPv6 address (`::1`), or a CIDR range
  (`10.0.0.0/24` for a proxy subnet; `10.0.0.1/32` means exactly one host
  and is normalised to the bare IP). Whitespace is tolerated and duplicate
  entries are removed. Every entry is validated: a hostname, a malformed
  address, an out-of-range prefix, or a `/0` range (which would trust
  everyone) is logged with a loud `SECURITY` warning and **ignored — never
  trusted**. If every entry is invalid, the configuration behaves exactly
  as if the variable were unset. In production, an unset (or
  all-invalid) value logs a `SECURITY` warning once per process at
  startup/first use — log only, the app still boots in its fail-safe
  posture. The proxy **must overwrite** `X-Forwarded-For`,
  `X-Real-IP`, `X-Forwarded-Host` and `X-Forwarded-Proto` (not append to
  them — the Caddyfile does overwrite them, if it is the proxy). When
  `TRUSTED_PROXY_IPS` is unset, forwarded headers are **ignored**: every
  client is reported as `"unknown"`, per-IP rate limits collapse into one
  shared bucket, and request origins fall back to the Host header. That
  is the fail-safe posture — it cannot be spoofed, but it also means a
  single abusive client shares a bucket with everyone else. Set the
  variable to the production proxy's IPs as soon as the proxy is named.
  See `src/lib/trusted-proxy.ts`, `src/lib/rate-limit.ts` (`clientIp`),
  `src/lib/request-origin.ts`.
  - **Operator steps (once the production proxy is named — Q-01, still
    open; no proxy IP has been supplied yet, so do not guess one):**
    1. Find the proxy's IP(s) as the app sees them: if the proxy runs on
       the same host as the app (Caddy on the VPS), that is `127.0.0.1`;
       if it is a separate host, use that host's private IP; for several
       proxies on one subnet, use the subnet CIDR (only if the subnet
       contains proxies and nothing else).
    2. Confirm the proxy overwrites the four forwarded headers (step
       above) — in the Caddyfile those are the `header_up` lines. A
       proxy that appends must be fixed first; otherwise a client can
       spoof its own IP into the front of `X-Forwarded-For`.
    3. Set the value in the production environment file (the systemd
       unit's `EnvironmentFile`): e.g.
       `TRUSTED_PROXY_IPS="127.0.0.1"` — an example only, replace it
       with the real proxy IP(s). Never put a client IP, a public range,
       or `0.0.0.0/0` here.
    4. Restart the service (`sudo systemctl restart khareedo`) and check
       the journal (`journalctl -u khareedo`): no `[trusted-proxy]`
       warning means the value parsed cleanly; a warning names the
       invalid entries that were ignored.
    5. Verify end to end: requests through the proxy from two different
       client IPs must be recorded under distinct client IPs (e.g. in
       the admin audit log), not both as `"unknown"`.
- **Rate limits are per instance** (in-memory). The login limiter
  (10/min per IP + 5/min per email hash, failures only), the API limits
  (quote/cart/wishlist 60/min per IP; upload 10/min, import 5/min,
  export 30/min per admin; webhook 600/min global + 60/min per IP;
  health 300/min global) and the CSRF check all run in process. A
  multi-instance deployment needs the shared store (PR-11, blocked on
  Q-01/Q-02) before per-IP limits mean anything across instances.
- **Administrators sign in with email and password only** (no second
  factor). Use a long, unique password; see `docs/ADMIN-ACCOUNT.md`.

## The Caddyfile (retained, status unverified)

The repo's `Caddyfile` listens on plain HTTP `:81` and proxies to
`localhost:3000` only. The `XTransformPort` query handler that used to
forward to an arbitrary localhost port was removed (V-01, 2026-11-26):
it was an unauthenticated SSRF / local-service exposure primitive.
**Nothing in the repo establishes that this file is the production proxy** (see `docs/SECURITY-HEADERS.md` for the
full trust analysis), and it dates from the initial project checkpoint.
It appears to serve the sandbox preview, not production. It is retained
because its production use cannot be established, and deleting a proxy
config on a guess would be worse than keeping it. Do not assume it fronts
production, and do not rely on it for `X-Forwarded-For` trust: the
production server may be directly reachable on `:3000`.

## What was removed (deployment legacy cleanup)

- `project-structure.txt` — a stale Windows-generated snapshot (BOM,
  backslashes) listing deleted files (`bun.lock`, 24 removed shadcn
  components, `tailwind.config.ts`, the pre-PR-07 `supabase/migrations/`
  paths) and missing everything added since PR-03. Unreferenced anywhere.
  The README's `## Architecture` section is the maintained structure
  reference.
- `project-audit.txt` — an empty tracked file (0 lines), unreferenced.
- `tests/database-runtime-build.sh`, `tests/python-runtime-build.sh`,
  `tests/python-runtime-container.sh` — tests for the platform's
  `.zscripts` runtime builder, which is absent from this repo. Invoked
  by nothing (no package script, CI step, or doc) and unable to run (the
  first `cd` into `../.zscripts` fails). The app has no Python code and
  no Docker-based deploy; these tested the scaffolding platform's
  builder, not the app.
- `.env.example`: removed `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (never
  read anywhere — the browser never talks to Supabase directly, and
  Storage uses the server-side service-role key) and documented
  `LOG_LEVEL` (read by `src/lib/performance-timing.ts`, previously
  absent from the template).

## Remaining deployment concerns

- The production host/platform and any reverse proxy in front of it are
  not documented anywhere in the repo. The trust model for forwarded
  headers is now settled in code (`TRUSTED_PROXY_IPS`, fail-safe when
  unset — see "Production security configuration" above), but the proxy
  itself still needs naming here with its IPs, so `TRUSTED_PROXY_IPS`
  can be set and per-IP rate limiting can work as designed instead of
  collapsing into one shared bucket.
- The README tagline still calls the platform "complete,
  production-ready" — the audit found it is not yet production-ready for
  online payments (Safepay is sandbox-only by design). That claim is a
  product statement, not a deployment instruction, and was left alone.
- `scripts/probe-prod.sh` and `scripts/verify-*.sh` hardcode the original
  dev machine's path (`/home/z/my-project`) and target a local build on
  `localhost:3000`. They are one-off diagnostics, not deployment, and
  were kept — but they do not run on any other machine as written.
