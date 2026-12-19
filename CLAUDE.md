# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 0. Ground rules (read first)

**The existing implementation is the starting point.** Preserve and improve it. Do not rebuild working modules, replace the framework, ORM, auth, payment provider or service layering, or add a second way to do something that already exists.

**Plan work in this order:**

1. Critical bugs and payment correctness
2. Security vulnerabilities and data integrity
3. Authentication and authorization
4. Ecommerce business logic and missing functionality
5. Admin dashboard and operational workflows
6. UI/UX consistency and responsive design
7. Performance, SEO and accessibility
8. Testing, documentation and production readiness

Do not start UI polish while a known payment or security defect in the same area is open.

**Needs the owner's explicit approval every time** (approval for one action does not carry over to the next):

- Running anything against a non-local database: `db:postgres:deploy`, `db:postgres:transfer:*`, `scripts/admin-account.mjs --apply`, `prisma migrate resolve`, or raw SQL
- Resetting or pushing any database schema (`db:reset`, `db:push`, `db:migrate`), even locally. `npm run test:db` is fine: it only creates disposable databases
- Deploying, or changing hosting, proxy or Supabase configuration
- Any real payment or refund, any call to Safepay (including the sandbox), and any change to payment settings or gates
- Git: switching/creating branches, commit, push, merge, rebase, reset, clean, stash, or discarding changes
- Adding, removing or upgrading dependencies. Never run `npm audit fix --force`; it proposes a next-auth downgrade and breaking majors

**Never:** run destructive operations on a database that holds real data; commit `.env` or any secret; hide an error, skip or weaken a failing test, or claim success without having run the check.

**Always:**

- Check `git status` before editing. Uncommitted changes belong to the owner: keep them, and do not reformat or "tidy" unrelated files.
- Never print, log or commit secrets. Do not open `.env` to display values; check only whether a variable is set. `.env.example` documents the variables.
- If a guard script refuses, it is working as designed. Report it; do not bypass it.
- Do not assume a fix described in a doc, worklog, PR or branch is on `main`. Check the code.

## 1. Project overview

Khareedo is a Pakistani ecommerce store: a customer storefront plus an admin panel, priced in PKR only, being prepared for production. Business rules that shape the code:

- Browsing and the cart are open to guests; **checkout and order tracking require sign-in**.
- Payment is Cash on Delivery or Safepay. Bank transfer is not offered. Safepay is sandbox-only until the owner clears the production blockers (§10).
- Delivery fees, free-delivery threshold, gift wrap, WhatsApp number and similar settings are edited in Admin → Settings, not in code.
- WhatsApp links are inquiries, never orders. Tax is reserved and zero until a policy is confirmed.

## 2. Stack and architecture

Next.js 16 App Router (standalone output), React 19, TypeScript, Tailwind 4 + shadcn/ui, Prisma 6, Supabase PostgreSQL + Storage, NextAuth v4 (JWT sessions), Safepay, Vitest, Playwright.

`src/app` (pages, route handlers) → `src/services` (business logic, transactions) → `src/lib/db.ts` (Prisma). Keep business rules in services; pure helpers live in `src/lib`.

- **Databases.** The app always uses PostgreSQL via `SUPABASE_POSTGRES_URL`. `DATABASE_URL` is SQLite, for tests and local tooling only. `npm run dev` uses the Supabase database as well, so anything done in the local app, including Playwright runs, writes real data; keep both workers off in `.env.development.local`, and do not override the URL there. Supabase hosts also need `SUPABASE_DB_CA_CERT`, or the app refuses to start.
- **Supabase is server-only.** The browser never talks to it. Storage goes through the service-role key in `src/lib/storage.ts`. Supabase Auth is not used.
- **Background work.** `src/instrumentation.ts` starts the payment maintenance worker and the email outbox worker (60 s sweeps) inside the server process. Rate limits and worker heartbeats are in memory, so the design assumes **one long-running instance**.
- **Email** is enqueued to the outbox after the transaction commits, never sent inline.

### Commands

npm is the only package manager (`package-lock.json` is the only lockfile). `bun` is only a runtime for the built server and TS scripts. CI uses Node 22.

```bash
npm ci
npm run db:generate:postgres && npm run db:generate   # both clients are needed before tsc or tests
npm run dev                                           # localhost:3000 and LAN; do not add -H 0.0.0.0 (breaks CSRF on localhost)
npx tsc --noEmit
npm run lint
npm test                                              # unit tests (needs placeholder env vars, see §13)
npm run test:db                                       # integration tests on disposable SQLite
npm run build                                         # regenerates the PG client, then builds standalone
```

Single tests:

```bash
npx vitest run tests/unit/pricing.test.ts
npx vitest run tests/unit/pricing.test.ts -t "name fragment"
npm run test:db -- tests/unit/integration.orders.test.ts     # integration.* files only run through this harness
npx playwright test tests/e2e/guest-journey.spec.ts          # starts `bun run dev` unless E2E_BASE_URL is set
```

## 3. Repository structure and conventions

- `src/app/(store)` storefront, `src/app/admin/(panel)` admin, `src/app/api` route handlers, `src/proxy.ts` Next 16's middleware
- `src/components/ui` shadcn primitives; feature components sit in sibling folders (`cart`, `checkout`, `products`, `admin`, ...)
- `src/lib/safepay`, `src/lib/payments` provider client and evidence contracts; `src/lib/constants.ts` statuses and transitions
- `prisma/` two schemas and migrations; `generated/` Prisma clients (gitignored, never edit)
- `tests/unit` unit and `integration.*` tests, `tests/postgres`, `tests/e2e`
- `docs/legacy/` quarantined SQL; never apply it

Conventions: import through `@/`, except the Prisma client, which comes from `generated/postgres-client` (never `@prisma/client`). Files are kebab-case, services are `*.service.ts`. Server-only modules import `"server-only"`. Comments explain why, often citing a finding ID; keep those when editing. ESLint has most rules switched off, so a clean lint proves little; rely on `tsc`, tests and reading.

## 4. Frontend standards

- Server Components by default. Pages call services directly; add `"use client"` only to the interactive leaf, and pass it plain serializable data.
- Client components change data through `/api/*` routes and show the server's error message. Never compute authoritative prices, totals or stock in the browser.
- Reuse `src/components/ui`, `formatPKR`/`formatDate`/`cn` from `src/lib/utils.ts`, and `STATUS_BADGE_CLASSES` from `constants.ts`.
- Toasts use `sonner`. `use-toast.ts` and `ui/toast.tsx` are unused leftovers; do not build on them.
- Product images use `ProductImage` (fallback and URL checks), banners use `banner-image.tsx`. A new remote image host must be added to both `next.config.ts` and the CSP in `src/lib/security-headers.ts`.
- Load heavy client code such as charts with `next/dynamic`, as the dashboard and reports pages do.

## 5. UI/UX standards

The target is a calm, premium, trustworthy store, reached by refining the existing design system rather than replacing it.

- **Colour:** deep green brand, cream accents, defined as tokens in `src/app/globals.css`. Use tokens (`primary`, `brand-50`, `cream`, `warning`, `destructive`, `star`), not hex or Tailwind palette classes. A few admin components still use raw `amber`/`green`/`red`; do not copy them.
- **Type and layout:** Plus Jakarta Sans, `container-khd` for page width, existing radius and spacing. Status colours stay limited to the four semantic tones.
- **Theme:** light only. `.dark` tokens exist but nothing activates them.
- **States:** every data view needs loading, empty, error and success states; every mutation needs a pending state that prevents double submission.
- **Trust:** show delivery fee, discounts and total before commitment. Never show a payment as successful, failed or refunded without server-verified state. No fake urgency, reviews or stock counts.
- **Motion:** restrained, and respects `prefers-reduced-motion`.

## 6. Backend and API standards

- Route handlers use `handleRoute`, `parseBody` + zod (`src/lib/validation.ts`), and `jsonOk`/`jsonError` from `src/lib/api.ts`. A few auth, webhook and health routes have their own error contract; keep it.
- Order inside a handler: authenticate, rate limit, validate, call one service, map its result to a status.
- Database contention returns 503 with `Retry-After`, not a 4xx. Raw Prisma or provider errors never reach the client.
- `parseBody` caps JSON at 1 MiB. Uploads and imports have their own limits.
- Services re-check ownership and state themselves; they do not trust the route or page that called them.
- List endpoints clamp page numbers and page sizes.
- Unexpected errors go through `captureError` (`src/lib/error-monitoring.ts`), which sanitises them.
- Any route that returns `HostedCheckoutRedirect.response()` must also be added to the `no-referrer` rules in `next.config.ts`.

## 7. Database, Prisma and migrations

- Two schemas, `schema.postgres.prisma` (app) and `schema.sqlite.prisma` (tests), must stay identical apart from provider settings; a unit test enforces it. Edit both and add a PostgreSQL migration. There is no default schema, so always pass `--schema`.
- CHECKs, partial unique indexes and expression indexes exist only as raw SQL in migrations. Mirror them in `prisma/sqlite-safepay-test-constraints.sql`, and do not let a generated migration drop them.
- Migrations are additive and forward-only. Never edit one that may have been applied.
- New tables must `REVOKE` from PUBLIC/anon/authenticated (guard the role lookup as in `20261120000002`) and enable RLS.
- **Raw SQL must work on both engines.** SQLite accepts SQL that PostgreSQL rejects: comparing columns with bare `IS`, or an uncast `$n IS NULL` parameter. Both have broken production code paths before, so cover raw SQL with `test:pg`.
- The pooler connection limit is 3 and statements time out at 30 s. Keep transactions short, and make no provider or email calls inside one.
- Before proposing a deploy: rehearse on disposable PostgreSQL, check existing rows against new constraints, note lock impact, confirm a backup, and give the owner the read-only `migrate status` result. Then wait for approval.
- **Migration state:** on 2026-12-19 a read-only check of the Supabase project showed all 20 repo migrations applied, none pending or failed; some docs still say otherwise. Recheck with `npm run db:postgres:status` (read-only, still needs approval) before planning any deploy, and never "fix" history with `migrate resolve` on a guess.
- `schema.postgres.prisma` reads `DATABASE_URL` on purpose, not `SUPABASE_POSTGRES_URL`: Prisma auto-loads `.env`, so a bare `migrate reset` would otherwise hit Supabase. Use `npm run db:postgres:validate` / `db:postgres:status`, which map the variable safely.
- On Windows, `prisma generate` fails with EPERM while a dev server has the engine DLL loaded. Stop that server; do not delete `generated/`.
- Never apply `docs/legacy/supabase-migrations/`.

## 8. Authentication, authorization and roles

Roles are `CUSTOMER` and `ADMIN`. `src/proxy.ts` does CSRF origin checks and a coarse `/admin` and `/account` gate. It is not the authorization boundary: each handler must check for itself.

- Admin routes: `requireAdmin()` in every handler. Admin pages: `await requireAdminPage()` as the first line of every page, because layouts do not re-run on in-app navigation. Administrators use email and password only: the owner removed MFA in December 2026. The `AdminMfa` tables and migrations stay, unused; do not drop them.
- "Is someone signed in?" is always `getSessionUser()`, also in headers and footers. Reading the raw session shows people as signed in whose session is dead.
- Customer routes: `requireUser()`/`getSessionUser()`, with ownership in the query so non-owners get 404.
- The guards re-read the role from the database on every request. Never authorize from JWT claims or client input.
- Sessions are 7-day JWTs. A password change invalidates older sessions. Keep that property.
- Admin mutations are recorded through `admin-audit.service.ts`, inside the transaction where possible.
- Password reset, verification and login responses must not reveal whether an account exists.
- New custom routes under `/api/auth/*` are CSRF-checked by default. Do not widen the exemptions in `src/lib/csrf.ts`.
- Locked-out or new admins: `docs/ADMIN-ACCOUNT.md`. Running its script with `--apply` needs approval.

## 9. Cart, checkout, orders, coupons and inventory

**Pricing.** Prices are computed on the server from database rows (`src/lib/pricing.ts`); the client never supplies amounts. `Order`/`Payment.amount` are whole rupees (Int). Safepay fields ending in `Minor` are paisa (BigInt). Convert with `wholePkrToMinor`, never with floats. Orders snapshot prices and addresses; later catalogue edits must not change them.

**Two order flows**, told apart by `Order.paymentFlowVersion`:

- **`null` = COD/legacy** (`checkout.service.ts`, `orders.service.ts`): confirmed at placement and stock decremented immediately. Payment becomes PAID on delivery.
- **`1` = managed Safepay** (`safepay-*`, `payment-*` services): stock and coupon are HELD for 15 minutes, then CONSUMED/COMMITTED at settlement or RELEASED.

Never send a managed order through the legacy branch.

- **Cart.** Guest carts are keyed by an httpOnly cookie and merged into the user's cart at sign-in. Lines are unique per product and variant. Checkout locks the cart and re-checks every line.
- **Inventory.** Stock is one row per product, or one per variant; `variantId: null` means the product-level row. `Inventory.quantity` means *available* stock and already drops at HELD, so consuming a hold must not decrement it again. Decrement only with a conditional update (`quantity >= n`) and check the affected row count.
- **Coupons.** One live redemption per user per coupon, and one first-order claim per user, are enforced by partial unique indexes; the code checks are only friendly pre-checks. `reservedCount` moves at hold, `usedCount` at commit.
- **Idempotency.** Every order placement carries an idempotency key: the same key and input replays, the same key with different input is rejected.
- **Status changes** follow `ORDER_STATUS_TRANSITIONS`, are claimed with compare-and-set, and write `OrderStatusHistory`. Cancellation is allowed from PENDING, CONFIRMED or PROCESSING and restores stock exactly once.

## 10. Safepay payments and refunds

Read `docs/CHECKOUT-LIFECYCLE.md` before changing anything here.

- Money state changes only from authenticated provider evidence: webhook HMAC or a server-side reporter fetch → encrypted inbox → `payment-settlement.service.ts`. Redirects, client input and admin clicks are never proof of payment.
- Only `TRACKER_ENDED` with the exact expected PKR amount counts as captured. Unknown or contradictory facts go to review; never guess.
- Writers use Serializable transactions plus `version` compare-and-set, locking **Order → Payment → coupon → inventory**. Keep that order.
- Tracker creation and refund submission are claimed in the database before the provider call and are **never retried automatically**; Safepay documents no idempotency key.
- A possibly-payable order keeps its holds when closed. Only `payment-review.service.ts` may resolve them.
- Do not call a reversal/void API or treat `payment.failed` as final. Safepay documents neither.

**Refunds and paid cancellation**

- Cancelling a paid order restocks it and frees the coupon but **does not refund**. The payment stays PAID and an admin must request the refund separately. Never imply otherwise in the UI or emails.
- Requests within 24 hours of capture are parked as `REVIEW_REQUIRED` and released by the worker afterwards; requests after 90 days are parked for manual handling.
- A 2xx from the refund endpoint means submitted, not refunded. Only verified evidence moves `refundedAmountMinor`.
- Before changing refunds, work through risks 1–4 in §17.

**Production is blocked in code** by `src/lib/safepay/readiness.ts`, `src/lib/payments/verification-registry.ts` and the session route. Do not loosen these gates without explicit approval. `readiness.ts` lists the open blockers; automated tests use mocks, so they do not prove provider behaviour. The manual procedure is `docs/SAFEPAY-REFUND-SANDBOX-VERIFICATION.md`.

## 11. Security standards

Check each change against the OWASP risks that matter here:

- **Access control (A01):** per-handler guards, ownership in the query, CSRF origin check (§8).
- **Injection (A03):** Prisma or parameterised `$queryRaw` only; never `$queryRawUnsafe` with input. Escape user text in email HTML. Exports are XLSX/PDF with text cells; a CSV export would also need formula escaping.
- **SSRF (A10):** any server fetch of a user- or admin-supplied URL goes through `fetchRemoteImage`/`assertPublicHttpUrl`, with manual redirects re-validated per hop, a timeout and a size cap.
- **Uploads:** decide type from file bytes (`product-image-validation.ts`), never from the name or declared MIME type.
- **Secrets and cookies (A02/A05):** no secret in `NEXT_PUBLIC_*`, logs or client props. Payment payloads are encrypted at rest; losing or rotating the key makes stored data unreadable.
- **Rate limiting:** every new mutation and every expensive read needs a limit (`src/lib/rate-limit.ts`). Prefer the user ID as key once authenticated. `clientIp()` returns `"unknown"` unless `TRUSTED_PROXY_IPS` is set, so a per-IP limit alone can block all customers at once.
- **Trusted proxy:** set `TRUSTED_PROXY_IPS` only to the real proxy, and only if it **overwrites** the forwarded headers. The app must not also be reachable directly.
- **Logging:** no personal data, tokens or payloads. CSP is report-only; tighten it from reports, not guesses.

## 12. Performance, accessibility, SEO and responsive design

- **Caching:** storefront pages are `force-dynamic`. Only banners and the category tree are cached across requests (60 s, `unstable_cache`) and expire through `revalidateTag` on admin writes. Never cache anything user-specific, or stock and prices used for checkout.
- **Queries:** avoid N+1, select only needed fields, batch independent reads with `Promise.all`. Measure before and after; past HTTP timings here varied widely between identical runs.
- **Web vitals targets:** LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1. Give images `sizes`, and `priority` only above the fold.
- **Accessibility:** WCAG 2.1 AA. Semantic elements, labelled inputs, errors tied to fields, visible focus, keyboard access, accessible names on icon buttons, about 44 px touch targets on mobile.
- **Responsive:** design mobile first; check 320, 375, 768, 1024 and 1440 px with no horizontal scroll, including admin tables and checkout.
- **SEO:** public pages need a unique title and description through `metadata`/`generateMetadata`. Private and token pages should be `noindex`. Missing today: sitemap, canonical URLs, product structured data, and more `noindex` coverage for private pages.

## 13. Testing, debugging and quality

**Definition of done** for any meaningful change:

1. Bug fixes start with a test that fails for the right reason; new behaviour ships with tests.
2. `tsc`, lint, unit tests, `test:db` and `npm run build` all pass. Run independent checks in parallel, but not alongside `npm run build`, which regenerates the Prisma client.
3. Changes to payments, checkout, inventory, coupons, raw SQL or migrations also need `test:pg`. If no disposable PostgreSQL is available, say that this check was not run.
4. Report actual results, including failures and skipped checks. Update the matching file in `docs/` when behaviour changes.

`npm run test:pg` covers behaviour SQLite cannot show (locking, serializable conflicts, CHECKs). It needs `PG_VERIFY_URL` pointing at a disposable local PostgreSQL; the required database names and ports are in the headers of `tests/postgres/*.ts`.

**Test environment.** Many unit tests import `src/lib/db.ts`, which throws without `SUPABASE_POSTGRES_URL`. With no `.env`, set the same placeholders CI uses: `DATABASE_URL=file:./ci-placeholder.sqlite` and `SUPABASE_POSTGRES_URL=postgresql://ci:ci@127.0.0.1:5432/ci`. Never point tests at a real database.

**Windows (the owner's machine).** The full unit and `test:db` suites pass here, so treat any failure as real. `npm start` uses POSIX syntax and needs Git Bash.

**Speed.** The full `test:db` run takes several minutes. Splitting its file list into two or three `npm run test:db -- <files>` runs in parallel is safe, because each run creates its own database. Unit tests split with `--shard=1/2` and `--shard=2/2`.

**Test wiring that is easy to miss:**

- `test:db` runs a hardcoded file list in `scripts/run-isolated-sqlite-tests.mjs`. A new `integration.*.test.ts` must be added there, otherwise nothing runs it. Suites that assert absolute table counts also belong in its `ISOLATED_TEST_FILES`.
- `ssrf-guard.test.ts` runs in neither `npm test` nor CI. Run it directly when touching `ssrf-guard.ts` or `remote-image-import.ts`.
- CI does not run `test:pg` or Playwright.
- Older docs record SQLite write-contention failures in the settlement/webhook concurrency tests. Do not dismiss a failure as that flake without rerunning the file alone and checking unmodified code.

**Debugging:** reproduce first, find the root cause, then fix. Follow the `x-request-id` through the logs; `LOG_LEVEL=debug` adds Prisma and timing detail. For a stuck payment start with the admin order diagnostics and `docs/WORKER-HEALTH.md`, not with manual database edits.

## 14. Git workflow and code review

- `main` is the protected integration branch; changes reach it by pull request from `fix/…`, `feat/…`, `perf/…` or `docs/…` branches. All git writes need approval (§0).
- Commit messages follow `type(scope): summary`. Keep a PR to one concern, and list the checks run, the checks skipped, and any migration or environment change.
- CI (`.github/workflows/ci.yml`) runs typecheck, lint, `test:db`, unit tests and build. Do not merge on red, and do not weaken the workflow to get green.
- Review in this order: money and stock correctness, authorization, concurrency and idempotency, migration safety, error handling, tests, then style. Use `/code-review`, plus `/security-review` for auth, payment, upload or data-access changes.

## 15. Production deployment and monitoring

Follow `docs/DEPLOYMENT.md`. Deploying always needs approval. The intended model is one systemd-supervised server (`deploy/khareedo.service`) behind an HTTPS proxy; the repo does not prove what actually runs in production, so ask.

**Before a release:**

- CI green, production build verified, migration state known and rehearsed (§7)
- `NEXTAUTH_URL` is the HTTPS origin; `NEXTAUTH_SECRET` has at least 32 characters; `TRUSTED_PROXY_IPS`, SMTP, `SUPABASE_DB_CA_CERT` and `PAYMENT_PAYLOAD_KEY` are set. The standalone build omits `.env`, so inject them at runtime.
- A recent database backup exists **and a restore has been tested**, and Storage images and the payment encryption key are backed up separately

**Rollback** means redeploying the previous release against the same database. Migrations are not rolled back, so each one must work with the previous release too.

**Monitoring:** poll `GET /api/health` and alert on `degraded` as well as `down`: `degraded` returns HTTP 200 while a worker is dead, which means holds never expire, payments never reconcile or emails never send. Set `ERROR_MONITORING_ALERT_EMAIL`. Watch the payment review queue, failed outbox emails and expired holds on the admin dashboard.

## 16. Documentation and maintenance

`docs/` is detailed but partly outdated. When a doc and the code disagree, trust the code and say so. In particular, `PAYMENT-SETTLEMENT.md`, `SAFEPAY-PHASE3-DATABASE.md`, `SAFEPAY-RESERVATIONS.md`, `DECISIONS.md` and the README's limitations section describe earlier phases. Most reliable: `CHECKOUT-LIFECYCLE.md`, `PRISMA.md`, `SQL-SAFETY.md`, `ADMIN-ACCOUNT.md`, `WORKER-HEALTH.md`, `DEPLOYMENT.md`.

- Update the matching doc in the same change as the behaviour, and this file when a rule, command or risk changes. Remove a risk from §17 once its fix is merged and tested.
- `scripts/probe-prod.sh` and `verify-import-export.sh` hardcode `/home/z/my-project` and do not run here as written.
- Use Context7 for current framework and library documentation instead of memory.

**Skills.** The nine project skills in `.claude/skills/` are all about UI. `.claude` is gitignored, so they exist only on this machine.

| Need | Skill |
|---|---|
| Review a UI | `critique` (UX), `audit` (accessibility, performance, responsive) |
| Error, empty and edge states | `harden` |
| Slow pages, bundle size | `optimize` |
| Visual direction, components | `ui-ux-pro-max`, `design-taste-frontend`, `redesign-existing-projects` |
| Final pass | `polish`, `animate` |

- `audit` and `harden` are **not** security reviews. For auth, payment or data changes use `/security-review` and `/code-review`.
- For logic changes use the debugging, test-first and verification skills when available.
- This file overrides skill advice: keep the existing green/cream design system, shadcn/ui components and Server Components, and add no libraries because a skill suggests it.

## 17. Known risks (reviewed 2026-12-19)

Recheck each one against the code before acting on it, and remove it once fixed. Items marked † come from reading the code and have not been reproduced by a test.

**Payments**
1. † **Possible double refund.** Refunds parked as `CONFIRMATION_TIMEOUT` or `SUBMIT_OUTCOME_UNKNOWN` become `REVIEW_REQUIRED`, which `openStatuses` in `payment-refund.service.ts` leaves out. Their amount becomes refundable again although Safepay may already have paid it. Partial refunds are the likely case: the reporter gives no partial amount, so they time out after about six polls.
2. † **Review dead end.** Only settlement of a PENDING order and `resolvePaymentReviewHold` (CANCELLED + PENDING orders) clear `paymentReviewStatus`. A paid order flagged REQUIRED can no longer be fulfilled or cancelled in the app.
3. † **Partly refunded orders are stuck.** `canFulfilManagedOrder` requires zero refunds, and paid cancellation uses the same check.
4. Two genuine refunds with the same amount and provider timestamp are treated as one (`docs/PAYMENT-SETTLEMENT.md`).

**Migrations and data**
5. `20261121000000` and `20261121000001` are marked UNAPPLIED in their headers, but the Supabase project has them applied (checked 2026-12-19). The comments are stale.
6. `20261120000006` and `20261121000001` fail if duplicate live coupon orders exist. Run the duplicate check first.
7. Five migrations (`20261110000000`, `20261119000000`–`03`) revoke from `anon`/`authenticated` unguarded and fail on PostgreSQL without those roles; create the roles when rehearsing.
8. Tables from the first three migrations, including User, Order and Payment, rely on `REVOKE` alone; no migration enables RLS on them.
9. **No backup or restore procedure is documented.** `REQUIREMENTS-TRACEABILITY.md` (NFR-08) says the deployment guide covers backups; it does not. Backup schedule, retention and a tested restore are unconfirmed.
10. † Cart creation and the wishlist toggle read and then write without handling a unique-key conflict, so simultaneous first requests can return a 500.

**Security and operations**
11. `npm audit` reports 8 high-severity production advisories (nodemailer 7.0.13, and dependencies of exceljs and prisma) and 2 critical ones in dev tooling, including the vite dev server. Assess whether they are reachable, then plan upgrades.
12. Without `TRUSTED_PROXY_IPS`, all clients share one rate-limit bucket, including the Safepay webhook's 60/min.
13. † **SSRF guard gaps.** `assertPublicHttpUrl` checks the DNS result, but `fetch` resolves the name again, so DNS rebinding can get past it. Multicast (`224.0.0.0/4`) and the NAT64/6to4 IPv6 ranges are not blocked. Only admins can reach it.
14. The `Caddyfile` `XTransformPort` handler proxies to any localhost port. Never use it in production.
15. CSP is report-only.
16. `.env.example` suggests serverless cron can call the maintenance endpoint with only a token, but the route always requires an admin session. With the worker off, nothing sweeps payments.
