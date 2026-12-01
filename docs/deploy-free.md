# Deploying the prototype on free plans (no card)

**Status:** Written and tested locally, not deployed yet. The account owner (Glenn) does every step that needs a sign-in. Nothing here has been created on Render, Supabase or Vercel.

Last updated: 2026-11-29

The paid staging setup in `render.yaml` and [Deployment](deployment.md) is unchanged. This guide is the free one: no service here asks for a payment card.

## 1. What runs where

| Part | Service | How |
|---|---|---|
| Web | Vercel Hobby, function region Singapore (`sin1`) | Deployed by the owner with the Vercel CLI. `/api/*` is rewritten to the Render API, so cookies stay on the Vercel site ([Architecture §4.3](architecture.md#43-sessions)) |
| API and jobs | One Render free web service in Singapore (`render-free.yaml`) | NestJS with `RUN_WORKER_IN_API=true`: the pg-boss queues and schedules run in the API process, and every start catches up on what the sleep skipped |
| Database | Supabase free, through the Supavisor **session** pooler on port 5432 | Prisma (app and `migrate deploy`) and pg-boss share it: at most 4 + 3 connections |
| Files | Supabase Storage (`STORAGE_DRIVER=supabase`) | Objects through its S3 endpoint; signed upload, signed download and public addresses through its REST API |
| Email | Gmail SMTP with an app password, sent by the web app's `/internal/email` route | The API's outbox posts each rendered email there (`EMAIL_DRIVER=vercel`) |
| Maps | MapLibre GL JS with OpenFreeMap tiles, place search by LocationIQ through the API | Google Maps only when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set (it needs billing) |
| Sign-in | Google OAuth, published as In production | openid, email and profile scopes only |

Why each choice: Render's free web services can't send on ports 25, 465 or 587, have no background workers, and sleep; Supabase's direct connection is IPv6 only and Render has no outbound IPv6; R2 and Google Maps need a card or billing. The sources are in section 2.

## 2. Free-tier limits

All read 2026-11-29.

| Service | Limit | Source |
|---|---|---|
| Render free web service | Spins down after 15 minutes without inbound traffic; waking takes about one minute | https://render.com/docs/free |
| | 750 free instance hours a month per workspace, enough for one service | same |
| | Outbound ports 25, 465 and 587 blocked (no SMTP) | same |
| | No background workers or cron jobs on free; no shell or one-off jobs; can't receive private network traffic | same |
| | Pre-deploy command is for paid services only, so migrations run in the build | https://render.com/docs/deploys |
| | No outbound IPv6 | https://render.com/articles/how-to-connect-a-render-service-to-supabase-postgres |
| Supabase free | 500 MB database, 1 GB file storage, 50 MB per file, 5 GB egress | https://supabase.com/pricing |
| | Paused after 1 week of inactivity; at most 2 active projects | same |
| | Pooler pool size 15, 200 clients | https://supabase.com/docs/guides/platform/compute-and-disk |
| | Direct connection is IPv6 only; the shared pooler is IPv4 | https://supabase.com/docs/guides/database/connecting-to-postgres |
| | S3 endpoint has no `PutBucketCors` | https://supabase.com/docs/guides/storage/s3/compatibility |
| Vercel Hobby | "You shall only use the Services under a Hobby plan for your personal or non-commercial use": **a risk for a company prototype, for Glenn to judge** (no ruling found) | https://vercel.com/legal/terms |
| | No collaboration on private repos: the owner deploys with the CLI | Troika's hosting research, 2026-11-29 |
| | One function region | https://vercel.com/docs/functions/configuring-functions/region |
| | SMTP allowed except port 25; the send must be awaited | https://vercel.com/kb/guide/serverless-functions-and-smtp |
| | Waits up to 120 seconds for an external origin (covers Render's one-minute wake) | https://vercel.com/changelog/cdn-origin-timeout-increased-to-two-minutes |
| LocationIQ free | 5,000 requests a day, 2 a second, 60 a minute; commercial use with a prominent "Search by LocationIQ.com" link | https://locationiq.com/pricing |
| OpenFreeMap | No key, no limits on views or requests; attribution required (MapLibre shows it); no warranty or SLA | https://openfreemap.org, https://openfreemap.org/tos/ |
| Gmail app password | Needs 2-Step Verification; not offered for work or school accounts, Advanced Protection, or security-key-only 2-Step Verification | https://support.google.com/accounts/answer/185833 |
| Not used | R2 needs a subscription and may preauthorize a card; Google Maps answers `BillingNotEnabledMapError` without billing | Troika's hosting research; https://developers.google.com/maps/documentation/javascript/error-messages |

First paid upgrades, if ever needed: a Render instance at $7 a month (no sleep) and Vercel Pro at $20 a seat (removes the commercial-use risk).

## 3. Before you start

- Accounts: GitHub (owner of `Trioka-Inc/creavent-prototype`), Supabase, Render, Vercel, Google (the Cloud project with the OAuth client, and a Gmail account for sending). Optional: LocationIQ. Maya's sandbox keys need no account (section 10).
- Two random secrets, each made once and pasted in two places: `REVALIDATE_SECRET` and `EMAIL_ROUTE_SECRET` (`openssl rand -hex 32`, one run for each).
- Pick the Vercel project name now, for example `creavent-prototype`. Its address is then `https://creavent-prototype.vercel.app` (the **web URL** below). If the name is taken, use the address Vercel gives and put it everywhere the web URL goes.

Secret values are typed into the dashboards or the CLI, never committed.

## 4. Supabase (database and files)

1. **New project**, region **Southeast Asia (Singapore)**. Save the database password.
2. **Database URL.** Click **Connect** at the top of the project, choose the **Session pooler** string (it ends in `:5432/postgres`), and put the password in it. That is `DATABASE_URL`:
   `postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres`
   Prisma needs no `DIRECT_URL` here: the session pooler runs `prisma migrate deploy`, and the transaction pooler (6543) is not used, because it breaks migrations and pg-boss (https://supabase.com/docs/guides/database/prisma).
   **Row level security** is on for every table in `public`, with no policies (migration `20261130090000_rls_on_public_tables`), so Supabase's Data API (the `anon` and `authenticated` roles) reads and writes nothing. The API connects as `postgres`, the role that owns the tables, which RLS does not restrict. A new table gets RLS on in its migration: the integration test `database.int-spec.ts` fails for any table in `public` without it.
3. **Buckets.** Storage, New bucket, twice:
   - `creavent-public`: **Public bucket on**. File size limit 10 MB. Allowed MIME types `image/webp, image/jpeg, image/png` (uploads are re-encoded to WebP, but duplicating a pop-up copies a picture with its recorded type).
   - `creavent-private`: **Public bucket off**. File size limit 10 MB. Allowed MIME types `image/jpeg, image/png, image/webp, application/pdf` (uploads land here first).
4. **Policies: add none.** Storage refuses uploads without policies, but the API's secret key and S3 keys bypass them, public-bucket reads through the public URL skip them, and browsers only use addresses the API signed (https://supabase.com/docs/guides/storage/security/access-control). Leave row level security on.
5. **S3 connection.** In Storage's S3 settings, turn the S3 connection on, copy the **Endpoint** (`https://<project-ref>.storage.supabase.co/storage/v1/s3`) and the **Region**, and create an access key. These are `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`. S3 keys have full access: server only (https://supabase.com/docs/guides/storage/s3/authentication).
6. **API keys.** Project Settings, API keys: copy the project URL (`SUPABASE_URL`, `https://<project-ref>.supabase.co`) and a **secret** key (`sb_secret_...`, or the legacy `service_role` key) as `SUPABASE_SECRET_KEY`. The API sends a secret key on the `apikey` header, and a legacy key also as the bearer token (https://supabase.com/docs/guides/api/api-keys).

A free project pauses after a week without activity. Restore it from the dashboard before a demo.

## 5. Render (API and jobs)

Create the service by hand, not as a Blueprint: a Blueprint reads `render.yaml` on the chosen branch (the paid staging services) before it lets you change the Blueprint Path, then asks for a payment card. `render-free.yaml` holds the exact values below for reference.

1. **New > Web Service**, connect `Trioka-Inc/creavent-prototype`, branch `main`.
2. **Language:** Node. **Region:** Singapore. **Root Directory:** empty.
3. **Build Command:**
   `pnpm install --frozen-lockfile --prod=false && pnpm --filter @creavent/api exec prisma generate && pnpm --filter "@creavent/api..." run build && pnpm --filter @creavent/api exec prisma migrate deploy`
   (`--prod=false`: with `NODE_ENV=production` pnpm would skip the build tools. Migrations run last in the build because the pre-deploy command is for paid services; a failed migration fails the build, so the running version stays.)
4. **Start Command:** `cd apps/api && node dist/main.js`
5. **Instance Type:** Free.
6. **Environment variables:** write them into a local file (never committed) and use **Add from .env**, then delete the file:

   | Key | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `RUN_WORKER_IN_API` | `true` |
   | `DATABASE_URL` | The session pooler string (section 4, step 2) |
   | `DATABASE_POOL_MAX`, `BOSS_POOL_MAX` | `4`, `3` |
   | `BETTER_AUTH_SECRET` | A new random value: `openssl rand -base64 32` |
   | `WEB_URL` | The web URL, for example `https://creavent-prototype.vercel.app` (no trailing slash) |
   | `REVALIDATE_SECRET`, `EMAIL_ROUTE_SECRET` | The two secrets from section 3 |
   | `EMAIL_DRIVER` | `vercel` |
   | `STORAGE_DRIVER` | `supabase` |
   | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Section 4, step 6 |
   | `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Section 4, step 5 |
   | `S3_PUBLIC_BUCKET`, `S3_PRIVATE_BUCKET` | `creavent-public`, `creavent-private` |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The existing OAuth client (section 7) |
   | `LOCATIONIQ_KEY` | Section 9, or leave out (no search box) |
   | `PAYMENTS_MODE` | `test` |
   | `MAYA_PUBLIC_KEY`, `MAYA_SECRET_KEY` | Maya's shared sandbox keys (section 10), or leave out (Pay answers 503) |
   | `SUPPORT_EMAIL` | The address shown in emails and on the support page |
   | `TRUSTED_PROXY_HOPS` | `2` (measured behind Vercel and Render, step 9) |

7. **Advanced > Health Check Path:** `/api/health`.
8. **Create Web Service.** The logs should show Node 24, the migrations, then `Worker started inside the API`. Note the service address, for example `https://creavent-api.onrender.com` (the **API URL**).
9. **Client addresses behind Vercel.** Sign-in limits count each visitor's address, but behind Vercel and Render's proxies the API sees a proxy's address unless it is told how many public proxies to skip. **Set `TRUSTED_PROXY_HOPS=2`** (measured live on 2026-11-30, below). To measure again after a change of hosting:
   1. Add `LOG_FORWARDED_FOR=true` and save (the service restarts).
   2. Open the web URL and sign in once.
   3. In the Render logs, find `X-Forwarded-For: N entries, public at ...`. It shows only how many addresses there are and which are public, never the addresses.
   4. Set `TRUSTED_PROXY_HOPS` to the number of public entries after the first, and remove `LOG_FORWARDED_FOR`.

   The 2026-11-30 measurement: through Vercel the chain is `4 entries, public at 1, 2, 3` (the visitor, Vercel, Render's edge, then a Render private address), so 2 public proxies. A forged `X-Forwarded-For` sent to Vercel is dropped by Vercel. Straight to the onrender.com address it is `3 entries, public at 1, 2`.

   **Risk with the hops set:** a request sent straight to the onrender.com address, not through Vercel, can put any address in front and so choose any rate-limit key, including someone else's. It can then use up that person's sign-in limit and lock their sign-ins out for the window (5 minutes). The per-email lockout still allows each account at most 5 failed tries. Direct callers that forge nothing all land in one shared bucket, which logs `Rate limiting could not determine a client IP`. Keep the API URL out of public links. The proper fix, not built yet: the web app adds a shared-secret header on `/api`, and the API applies the hops only when it matches.
10. Optional demo data: from your machine, with `apps/api/.env` holding the Supabase `DATABASE_URL`, the storage settings above (`STORAGE_DRIVER=supabase` and the `S3_*` settings; without them the seed adds no pictures) and `SEED_PASSWORD`, run `ALLOW_SEED=staging pnpm db:seed`. It creates accounts with a known password, so only on a demo database. Running it again is safe. It fills the site with sample photos (fictional) and a demo market, Kalachuchi Weekday Market (`<web URL>/events/kalachuchi-weekday-market/shop`), that takes orders every day from 6 AM to 10:30 PM Manila, from the day of the seed to 6 days later. The demo accounts, all with `SEED_PASSWORD`:

   | Role | Email |
   |---|---|
   | Shopper (a phone, and a Home and an Office address in Davao City) | `consumer@creavent.test` |
   | Vendors at the demo market, taking orders | `vendor@creavent.test` (Lola's Ukay), `vendor7@creavent.test` (Kalye Kicks), `vendor6@creavent.test` (Habi Mindanao), `vendor4@creavent.test` (Paper Bayani), `vendor2@creavent.test` (Tahi-Tahi PH), `vendor3@creavent.test` (Thrift Kingdom), `vendor5@creavent.test` (Tanim Plant Co.), `organizer2@creavent.test` (Tiangge Finds; the same account organizes Tiangge Davao) |
   | Vendor at the demo market, food, "Buy at the booth" | `vendor33@creavent.test` (Kape Dabaw) |
   | Organizer of the demo market | `organizer@creavent.test` |
   | Staff (admin) | `admin@creavent.test` |

The pool caps: Supabase's free pool is 15 connections. Each API instance opens at most 4 for Prisma and 3 for pg-boss, so the old and the new instance during a deploy stay at 14.

If the database is unreachable when the API starts (a paused Supabase project, for example), the API still starts and answers; the jobs start when the database answers, tried again after 5 seconds, then longer waits up to 5 minutes.

## 6. Vercel (web app, CLI as the owner)

Run these from the **repo root**, not `apps/web` (https://vercel.com/docs/monorepos):

```bash
pnpm dlx vercel@latest login
pnpm dlx vercel@latest link            # create the project, named as in section 3
```

Then in the Vercel dashboard, the project's **Settings**:

- **Build and Deployment > Root Directory:** `apps/web`. `apps/web/vercel.json` sets the install (`pnpm install --frozen-lockfile --filter @creavent/web...`), the build (`pnpm --filter "@creavent/web..." run build`, which builds `packages/shared` first) and the function region (`sin1`, Singapore; Hobby allows one).
- **Node.js Version:** 24.x, as `.nvmrc`.

Environment variables (Production), with `pnpm dlx vercel@latest env add <KEY> production`, or in Settings > Environment Variables:

| Key | Value |
|---|---|
| `API_URL` | The API URL from section 5, no trailing slash. Read at build time for the `/api` rewrite, so redeploy after changing it |
| `REVALIDATE_SECRET`, `EMAIL_ROUTE_SECRET` | The same two secrets as on Render |
| `SMTP_USER` | The Gmail address that sends |
| `SMTP_PASS` | Its app password (section 8). Glenn types it in; nobody else sees it |
| `EMAIL_FROM` | `Creavent <the same Gmail address>` |

Leave `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` unset: the map is MapLibre. Then deploy to production:

```bash
pnpm dlx vercel@latest --prod
```

If the address differs from the web URL you gave Render, update `WEB_URL` on Render.

## 7. Google sign-in

In the Google Cloud console, APIs & Services:

1. **Credentials**, the existing OAuth client: add the web URL to **Authorized JavaScript origins**, and `<web URL>/api/auth/callback/google` to **Authorized redirect URIs**.
2. **Branding:** the app name (Creavent) and a support email. Keep the scopes to openid, email and profile.
3. **Audience:** **Publish app** so it is **In production**. With these basic scopes there is no unverified-app warning and no user cap. Don't ask for brand verification: it needs a domain we own, and `vercel.app` is on the public suffix list.
4. The client ID and secret go on Render (section 5).

## 8. Gmail app password

1. Sign in to the sending Gmail account. Turn on **2-Step Verification** (an app password needs it).
2. Open https://myaccount.google.com/apppasswords, create one named, for example, "Creavent Vercel", and copy the 16-character password.
3. Put it in Vercel as `SMTP_PASS` (section 6). Use the same Gmail address in `EMAIL_FROM`, so the sender matches the account that signs in.

The route uses `smtp.gmail.com` on port 465 (TLS). Set `SMTP_PORT=587` on Vercel for STARTTLS instead.

## 9. LocationIQ (optional place search)

Sign up for the free plan at https://locationiq.com, copy the access token, and set it as `LOCATIONIQ_KEY` on Render. It never reaches the browser. The API allows each signed-in user 2 searches a second, 30 a minute and 500 a day, and the results show the "Search by LocationIQ.com" link the free plan asks for. Without the key, the map has no search box; the pin and Use my location still work.

## 10. Maya sandbox keys (test payments)

Payments stay in test mode with Maya Checkout's sandbox (`PAYMENTS_MODE=test`, section 5, step 6; `docs/prototype/03-payments-and-delivery.md` §2). No account is needed: copy **Sandbox Party 2**'s public key (`pk-...`) and secret key (`sk-...`) from https://developers.maya.ph/reference/sandbox-credentials-and-cards into `MAYA_PUBLIC_KEY` and `MAYA_SECRET_KEY` on Render. They are public test keys, but keep them out of the repo. Leave `MAYA_API_BASE` unset: the API refuses to start with any host but Maya's sandbox.

The API asks Maya for each result itself, so payments work without webhooks. To also receive Maya's webhooks, register the web address once from a computer with the same two keys in `apps/api/.env`: `pnpm --filter @creavent/api maya:webhooks register https://<web URL>/api/webhooks/maya`. It never deletes or replaces another user's webhook on the shared keys; an event someone else already registered is reported as taken.

## 11. Check it works

1. Open the web URL. The first request after a sleep takes about a minute.
2. `<web URL>/api/health` answers `{"status":"ok"}`.
3. Sign up with an email you can read: the verification email arrives from the Gmail account. On Render, the logs show the send job; on Vercel, the `/internal/email` function log.
4. Upload an avatar. This is the one path not tested locally: the browser PUTs the file straight to Supabase's signed upload address. If it fails, the browser console shows why (for example CORS); tell the developer.
5. Add a delivery address: the MapLibre map loads, tap to place the pin, the barangay shows, **This is my door**, save.
6. Sign in with Google.
7. `TRUSTED_PROXY_HOPS=2` is set (section 5, step 9), so sign-in limits count each visitor, not a proxy ([Architecture §4.1](architecture.md#41-sign-in)). `Rate limiting could not determine a client IP` in the Render logs can be noise from bots calling the onrender.com address directly (step 9). It matters only if it shows for sign-ins made through the web URL; then tell the developer.

## 12. Before a demo

The demo market takes orders for 7 days from the last seed (section 5, step 10), from 6 AM to 10:30 PM Manila: an event runs 7 days at most. For a demo later than that, run the seed again first. It moves the market to the next 7 days and leaves the accounts as they are.

The API sleeps after 15 minutes without requests and takes about a minute to wake. About two minutes before a demo, open the site or `<web URL>/api/health`, and wait for it to answer. While it sleeps, no jobs run; on waking it completes events that ended, runs the retention and file cleanup, and sends the waiting emails of the last day. Keep-alive pings: no rule was found for or against them, so none are set up.

## 13. Emails that used up their retries

Each email is tried 6 times over about 15 minutes. If sending was broken for longer (a wrong `SMTP_PASS`, a missing `EMAIL_ROUTE_SECRET`), those emails stay `failed`, and the start-up catch-up leaves them alone so a bad address isn't tried on every start. After fixing the setting, send the ones from the last day again by hand. In Supabase, SQL Editor:

1. See them:
   ```sql
   select id, to_email, type, error, created_at from email_notifications
   where status = 'failed' and created_at > now() - interval '1 day';
   ```
2. Remove their spent send jobs, so the next start queues them again:
   ```sql
   delete from pgboss.job
   where name = 'send-email' and state = 'failed'
     and data->>'emailId' in (
       select id::text from email_notifications
       where status = 'failed' and created_at > now() - interval '1 day');
   ```
3. Restart the API (Render, the service's **Manual Deploy > Restart service**), or let it sleep and wake. On start it queues every email of the last day that has no job.

Older emails aren't sent again: their links have expired. Those people can ask for a new one: **Send a new link** on the expired verification page, or **Forgot password**.

## 14. Not covered

| Item | Why |
|---|---|
| Nightly database backup | The backup job needs `pg_dump` and an R2 backups bucket; it stays off here (the API logs that). |
| Domain and sending domain | Open questions H1 and E1. Until then `*.vercel.app`, `*.onrender.com` and Gmail. |
| Production | This is a prototype demo setup. |
