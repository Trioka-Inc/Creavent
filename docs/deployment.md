# Creavent Deployment

**Status:** The pilot setup (decided 2026-12-04). A few testers, test payments only. Production is added before launch. The background is in [Architecture §9](architecture.md#9-environments-deploys-and-backups).

Last updated: 2026-12-05

## 1. The pilot

| Piece | Where | Notes |
|---|---|---|
| Web (Next.js) | Vercel, project root `apps/web`, functions in `sin1` (Singapore) | Free plan for the pilot. Vercel's free plan is for non-commercial use: move to Pro before real customers or real money. `apps/web/vercel.json` sets the region and builds from the monorepo root. |
| API (NestJS) | Render web service `creavent-api-pilot`, Singapore | Public. Runs migrations before each deploy. Health check at `/api/health`. |
| Worker (NestJS) | Render background worker `creavent-worker-pilot`, Singapore (Docker) | Emails, scheduled jobs, the nightly backup. Serves no HTTP. |
| Database | Supabase project `creavent-pilot` (ref `rzrjscbrsypilzlcgovt`), Singapore, Postgres 17 | Free plan: pauses after 7 days with no activity, 500 MB, no Supabase backups (our nightly backup covers it). Temporary: its data is exported to the production database later. |
| Files | Cloudflare R2: `creavent-public`, `creavent-private`, `creavent-backups` | The production buckets, kept after the pilot (section 4). |
| Email | Resend, sending from the pilot domain | |

How they connect:

- **Browser to API:** the browser only talks to the web app. Its `/api/*` rewrite forwards to `API_URL`, the Render API's public address, so login cookies stay on one site ([Architecture §4.3](architecture.md#43-sessions)).
- **The visitor's address:** requests reach the API from Vercel's public addresses, not Render's private network. The web app's proxy (`apps/web/src/proxy.ts`) sends the visitor's address and `PROXY_SECRET`; the API believes the address only when the secret matches (`apps/api/src/auth/trusted-proxy.ts`). Without the secret, every visitor would share one sign-in limit, and market views would count as one visitor.
- **API and worker to database:** `DATABASE_URL`, the Supabase **session pooler** address as the `creavent_api` role (section 6) (Supabase Dashboard, Connect, Session pooler). Not the direct address (IPv6 only, which Render can't reach) and not the transaction pooler (port 6543), which breaks pg-boss and migrations.
- **Deploys:** a merge to `main` (a release from `staging`, or a hotfix, `CONTRIBUTING.md`) deploys the API and worker on Render and the web app on Vercel. Render's build filters skip changes outside the API and `packages/shared`, and Markdown changes never trigger a build. Vercel builds `main` only (`git.deploymentEnabled` in `apps/web/vercel.json`): no previews, because a preview would run unreleased code against the pilot's API and database.

## 2. One-time setup

1. **Domain:** buy it and put its DNS on Cloudflare (needed for `files.<domain>` on R2).
2. **R2:** the buckets, rules and tokens in section 4.
3. **Resend:** add the domain, add its DNS records in Cloudflare, and make an API key.
4. **Google sign-in (optional):** an OAuth client with the redirect URI `https://<domain>/api/auth/callback/google`.
5. **Supabase:** reset the database password (Project Settings, Database) and copy the session pooler address. Turn off the Data API (Project Settings, Data API) and leave it off: the app never uses it, and our tables are in `public`, which it exposes. Row level security is a second lock behind it (section 6).
6. **Render:** New, Blueprint, this repo, branch `main`. Fill `creavent-pilot-secrets` and `creavent-pilot-worker-secrets` (section 3), with `DATABASE_URL` set to the `postgres` address for now, then deploy. The pre-deploy step creates the tables and the `creavent_api` role in Supabase. Then give the app its own role (section 6).
7. **Vercel:** import the repo, root directory `apps/web`, Node 24, add the web settings (section 3), add the domain. Point the domain's DNS at Vercel from Cloudflare (DNS only, not proxied).
8. **Seed (optional):** run the seed once against the pilot database from a laptop, with `DATABASE_URL`, `ALLOW_SEED=staging`, `SEED_PASSWORD` and the R2 settings ([Architecture §5.3](architecture.md#53-migrations-and-seed-data)). Its demo pictures go into `creavent-public`.

Changes after setup go through `render.yaml` and `apps/web/vercel.json` on `main`, except secret values.

## 3. Settings

Secret values are typed into the Render and Vercel dashboards only, never committed. `apps/api/.env.example` and `apps/web/.env.example` describe each one.

**Vercel (web)**

| Key | Notes |
|---|---|
| `API_URL` | `https://creavent-api-pilot-pq7a.onrender.com`. Read at build time too: change it, then redeploy. |
| `SITE_URL` | `https://<domain>`. Canonical links, the sitemap, and share images use it. Read at build time too: change it, then redeploy. |
| `REVALIDATE_SECRET` | The same value as on Render. |
| `PROXY_SECRET` | `openssl rand -base64 32`. The same value as on Render. |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Optional. Built into the page: redeploy after a change. Restrict it to the domain. |
| `EVENT_SHOP_ENABLED` | The event shop (`docs/beta-hidden-features.md`). Unset or `false` on production for the beta, `true` on staging. Only exactly `true` turns it on. Set the same on Render, then redeploy both. |

**Render, `creavent-pilot-migration-secrets` (API only)**

| Key | Notes |
|---|---|
| `MIGRATION_DATABASE_URL` | The session pooler address as `postgres`. Only the pre-deploy migration sees it: the API starts without it, and the worker never loads this group. |

**Render, `creavent-pilot-secrets` (API and worker)**

| Key | Notes |
|---|---|
| `DATABASE_URL` | The Supabase session pooler address as `creavent_api` (user `creavent_api.<project ref>`), with its password. |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32`. |
| `WEB_URL` | `https://<domain>`. Email links and Google's redirect use it. |
| `PROXY_SECRET`, `REVALIDATE_SECRET` | The same values as on Vercel. |
| `AUTH_IP_LIMIT_MULTIPLIER` | `5` for the pilot: testers often share a venue Wi-Fi or carrier NAT address. The per-email lockout stays at 5 tries in 15 minutes. |
| `RESEND_API_KEY`, `EMAIL_FROM` | `Creavent <notifications@<domain>>`. The worker refuses to start without the key. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | The `creavent-app` token (section 4). |
| `R2_PUBLIC_BUCKET`, `R2_PRIVATE_BUCKET`, `R2_PUBLIC_URL` | `creavent-public`, `creavent-private`, `https://files.<domain>`. Leave `R2_PUBLIC_URL` empty until the custom domain is live: the API then serves pictures itself. |
| `SUPPORT_EMAIL` | Required in practice: the default is a placeholder. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional. |
| `LOCATIONIQ_KEY` | Optional: address search without Google Maps. |
| `PAYMENTS_MODE`, `MAYA_PUBLIC_KEY`, `MAYA_SECRET_KEY`, `MAYA_WEBHOOK_KEYS` | `test` and Maya's sandbox keys only. The API and worker refuse anything else. |
| `DELIVERY_PROVIDER`, `STAFF_ALERT_EMAILS` | Optional, see `apps/api/.env.example`. |
| `EVENT_SHOP_ENABLED` | The event shop. Unset or `false` on production for the beta: its endpoints answer not found. `true` on staging. The same value as on Vercel. |

**Render, `creavent-pilot-worker-secrets` (worker only)**

| Key | Notes |
|---|---|
| `R2_BACKUPS_BUCKET` | `creavent-backups` |
| `R2_BACKUPS_ACCESS_KEY_ID`, `R2_BACKUPS_SECRET_ACCESS_KEY` | The `creavent-backups` token, which can reach no other bucket. |

**Never set on the pilot or production:** `SEED_PASSWORD`, `ALLOW_SEED`, `EMAIL_DRIVER=log`, `MAYA_API_BASE`.

## 4. Cloudflare R2

The pilot uses the production buckets, so its files stay where the production database will point after the export (decided 2026-12-04, an exception to spec §11.2's one set of buckets per environment). If production starts from an empty database instead, the pilot's files stay behind and nothing deletes them on its own. All buckets use the Asia-Pacific location hint.

| Bucket | Access | Rules |
|---|---|---|
| `creavent-public` | Public through the custom domain `files.<domain>` only. The r2.dev address stays off. | None. Paths are random and never reused, so long caching is safe. |
| `creavent-private` | None | CORS: `PUT` from `https://<domain>`, header `Content-Type`, max age 3600. Lifecycle: delete `incoming/` after 1 day. |
| `creavent-backups` | None | Lifecycle: delete after 30 days. |
| `creavent-dev-public`, `creavent-dev-private` | Local development | The same CORS rule for `http://localhost:3100`. |

| Token | Permission | Goes to |
|---|---|---|
| `creavent-app` | Object Read and Write, `creavent-public` and `creavent-private` only | `creavent-pilot-secrets` |
| `creavent-backups` | Object Read and Write, `creavent-backups` only | `creavent-pilot-worker-secrets` |

## 5. Checks after the first deploy

1. `https://creavent-api-pilot-pq7a.onrender.com/api/health` answers, and the deploy log shows the migrations ran.
2. Sign up on `https://<domain>`: the verification email arrives.
3. Sign-in limits are per visitor: failed tries from one phone don't block another on a different network.
4. A photo upload works, and the picture loads.
5. The next morning, `creavent-backups` has `db/creavent-<date>.dump`.

## 6. Migrations

- The API's pre-deploy command runs `prisma migrate deploy`. It runs after the build and before the new version starts.
- A failed migration stops the deploy, and the old version keeps running.
- Migrations are never edited after merge. Risky changes are split into two releases ([Development plan §6](development-plan.md#6-branches-pull-requests-and-deploys)).
- Every new table turns on row level security in its own migration (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`), with no policies. `database-security.int-spec.ts` fails if one doesn't.

### Database roles

Migration `20261205090000_rls_and_api_role` sets them up:

- **`postgres`** owns the tables and runs migrations, through `MIGRATION_DATABASE_URL`. Nothing else uses it.
- **`creavent_api`** is what the API and worker connect as (`DATABASE_URL`). It reads and changes rows in `public` but can't create, alter, drop or empty tables, and only reads `_prisma_migrations`. It owns the `pgboss` schema, which pg-boss creates and upgrades itself. It bypasses row level security, because the API does every access check.
- **`anon` and `authenticated`**, Supabase's Data API roles, have nothing in `public`, and every table has row level security with no policies, so they see no rows even if the Data API is turned on.

The migration makes `creavent_api` without a password, so it can't sign in until it gets one. Once per database, after the deploy that runs the migration:

1. In Supabase, SQL Editor, run `ALTER ROLE creavent_api LOGIN PASSWORD '<password>';` with a password from `openssl rand -hex 32`. Keep it in the password manager, not in the repo.
2. In `creavent-pilot-migration-secrets` on Render (made by the Blueprint), add `MIGRATION_DATABASE_URL` with the current `DATABASE_URL` value (the `postgres` one).
3. Change `DATABASE_URL` to the same session pooler address with user `creavent_api.<project ref>` and the new password. Saving redeploys the API and worker.
4. Check: sign in, open a market, and see the worker log start with no errors. The next morning, the backup file is in `creavent-backups`.

To undo, set `DATABASE_URL` back to the `MIGRATION_DATABASE_URL` value.

## 7. Not covered yet

| Item | Brought by |
|---|---|
| Restore drill | Item 6.5. Restore a dump into a fresh database once before launch. |
| Production | Item 6.3: a second environment in `render.yaml`, its own database and environment groups. The pilot database is exported into it. |
| Sentry | Listed in architecture §10, not in the code yet. |
