# BiasLens — AI Data & Decision Intelligence

An academic-oriented dashboard for CSV/Excel analysis, statistical-risk indicators,
Gemini-assisted decision support, and document scanning. Findings are signals, not proof
of bias or a substitute for domain expertise.

## Local development

Use Node.js 22 or later. Install both packages:

```sh
npm ci
(cd backend && npm ci)
cp .env.example .env
cp backend/.env.example backend/.env
```

Set the frontend Supabase project URL and **publishable** key in root `.env`.
Set the same project's server URL/publishable key and a **new** Gemini key in
`backend/.env`. Never commit these files or put a Gemini key in a VITE_ variable.

In separate terminals:

```sh
cd backend && npm start
# From the repository root:
npm run dev
```

The Vite development server uses port 8080; the Express API uses port 5000.

## Security rollout (required before enabling the new API)

- Revoke/rotate the previously exposed Gemini key in Google AI Studio. Removing a file
  in this branch does not remove it from earlier commits or forks. Review usage and
  billing, and coordinate a separately approved history cleanup if appropriate.
- Apply the checked-in Supabase migrations, including
  `20261228180000_ai_quota_and_blog_security.sql`, to a **staging** database first.
  The migration adds an atomic quota of 12 AI calls per minute and 100 per UTC day per
  authenticated user. The follow-up `20261228200000_private_ai_quota_implementation.sql`
  moves the privileged implementation into a non-exposed schema behind an invoker
  wrapper. A missing or failing quota RPC blocks AI access.
- The hosted legacy database has no recorded migration versions and already has
  incomplete chat tables. Do **not** blindly replay the April migrations over it.
  `20261228190000_reconcile_legacy_auth_and_user_data.sql` adds missing schema,
  owner-only access, and a private signup trigger while preserving legacy data.
  On a new staging database apply all migrations in order; on a legacy-schema
  replica test the three December migrations only. Review the existing schema,
  constraints, policies and migration history before planning a production rollout;
  never mark the April migrations applied without verifying equivalent schema.
  Existing orphaned legacy chat messages, if any, are not deleted; investigate and
  validate the new foreign key before release. The reconciliation migration is not
  intended to be run repeatedly.
- The migration creates a blogs table/bucket if absent and adds restrictive write
  policies. Review compatibility with the existing live table, bucket and policies.
  Existing blog data is not deleted. Public blog reads remain permitted.
- Grant admin privileges only through trusted Supabase administration. In the SQL editor
  use the verified account UUID, not a user-supplied email or browser variable:
  ```sql
  update auth.users
  set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
  where id = 'REPLACE_WITH_VERIFIED_ADMIN_UUID'::uuid;
  ```
  The administrator must sign out and sign back in to receive a refreshed JWT.
  Regular users are not admins, even if they edit their own user_metadata.
- Allowlist the exact local and production `/login` and `/reset-password` URLs
  in Supabase Authentication > URL Configuration. Configure the Google OAuth provider.
- In Vercel, configure `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and **server-only** `GEMINI_API_KEY`.
  Use the same Supabase project for frontend and backend. For cross-origin Express/API
  hosting, set `ALLOWED_ORIGINS` to exact comma-separated frontend origins and set
  `VITE_BACKEND_URL` appropriately. Same-origin Vercel calls need no separate API URL.
- Deploy and test a preview first: regular/admin logins, OAuth and password reset,
  API success/401/429, account switching, blog writes/RLS, and direct route refreshes.
  Set provider spending limits/alerts as a further defense against multi-account abuse.

## Privacy and limitations

AI requests send user-submitted chat text, document text, or dashboard metadata to Gemini.
Do not submit sensitive data without permission. Dashboard workspace/history remains
on-device; its browser storage keys are namespaced by user ID, not encrypted. Previous
unscoped keys are deliberately not loaded or automatically attributed to an account.
Clear site data on shared devices if necessary (this removes local saved analyses).
Dashboard history remains device-local by design; chat and document history sync to the authenticated account. BiasLens now includes explicit dataset validation (CSV/XLSX first worksheet (convert legacy XLS to XLSX), 5 MB, 10,000 rows, 80 columns), valid-only column profiles, row-count distribution, rule-based risk indicators and mitigation prompts. Charts display at most the first 500 rows; no inference of temporal trends is made from row order. CSV and paginated PDF exports are available. The public preview uses fixed synthetic data; there are no claimed user counts, accuracy metrics or paid plans.

Document scanner supports TXT, text-bearing PDF (40 pages maximum) and DOCX, with a 24,000-character limit. Local English keyword rules can flag limited language patterns without an external AI request; this is distinct from optional Gemini review. OCR and calibrated fairness/cognitive-bias evaluation are not implemented. Scanner results are saved to the authenticated account. Dashboard AI review is opt-in and sends only limited aggregate profiles and findings, never individual rows. Gemini chat and AI scanning require a configured server-only key; if missing, the API responds with an explicit unavailable message. No paid subscription or provider is required for local analysis.

## Verification

```sh
npm run test:security
npm run test:database
npm test
npm run typecheck
npm run build
npm run lint
```

Security tests use mocked Supabase and Gemini responses; they do not consume API credits.
The database test runs embedded PostgreSQL against fresh and reconstructed legacy
schemas, including signup-trigger and cross-account row-policy assertions; it does
not call or modify the hosted database. For an empty disposable hosted staging
project only, `supabase/tests/hosted-phase1.sql` verifies real database roles,
RLS, signup-trigger behavior and quotas inside a rollback-only transaction.
Do not run that script on production.
Live OAuth, SQL policy enforcement, deployment, and provider behavior require staging
credentials and manual verification. 
