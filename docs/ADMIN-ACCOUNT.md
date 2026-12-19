# Administrator accounts

Administrators sign in at `/admin/login` with an email address and a password.
There is no second factor, so the password is the only thing protecting the
admin panel: make it long, unique and stored in a password manager.

There is no built-in password. `src/lib/seed.ts` creates `admin@khareedo.pk`
only in a local SQLite database, and only when `SEED_ADMIN_PASSWORD` is set.

## Protection

- Every admin page and `/api/admin/*` handler re-reads the role from the
  database (`requireAdmin()`), so a customer gets 403 and a guest 401 whatever
  their cookie says.
- Repeated failed sign-ins are blocked per email address and per IP for a while
  (`src/lib/login-rate-limit.ts`).
- A password change signs the administrator out of every existing session.
- Sign-ins and admin changes are recorded in the audit log.

## Forgotten password

Use **Forgot password?** on the sign-in page. It needs working SMTP settings and
the email worker (`EMAIL_OUTBOX_WORKER` not `off`).

If email does not work, set a new password from a terminal in the project
folder. Node 22.18 or newer is required, as is the generated client
(`npm run db:generate:postgres`).

```bash
# 1. Check the target. Changes nothing.
node --env-file=.env scripts/admin-account.mjs --email admin@khareedo.pk

# 2. Set the password. It is asked for twice and never shown.
node --env-file=.env scripts/admin-account.mjs --email admin@khareedo.pk --apply
```

## Another administrator

```bash
node --env-file=.env scripts/admin-account.mjs --email new@example.com --create --name "Full Name" --apply
```

The script writes to the Supabase project named in `.env`, accepts 12 to 72
characters, refuses common passwords, never promotes a customer account, and
records the change in the audit log.

## Former MFA

Authenticator codes were removed in December 2026. The `AdminMfa` and
`AdminMfaRecoveryCode` tables and their migrations remain, because migrations
are forward-only, but nothing reads or writes them. `ADMIN_MFA_ENCRYPTION_KEY`
and `ADMIN_MFA_RESET_ALLOW` can be deleted from `.env`.
