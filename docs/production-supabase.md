# Production Supabase

How the **production** Supabase project is set up, and how to change it safely. Production is the database the App Store app talks to, with real students' data. Why it's on the Free plan in a shared account: [ADR 0008](./adr/0008-production-supabase.md).

**The one rule: never hand-edit production.** No clicking in the Table Editor to add columns, no pasting SQL into the SQL Editor. Every database change is a file in `supabase/migrations/`, reviewed in a PR, then pushed with the Supabase CLI. That way the repo always says exactly what production looks like, and PantherSoft can rebuild it from scratch.

*A **migration** is a SQL file that changes the database one step (add a table, add a column). The CLI remembers which ones production already has and only runs the new ones.*

## What you need

- The **shared team account's** login (not your personal one), or an invite to its Supabase organization.
- The Supabase CLI: `brew install supabase/tap/supabase` (macOS), then `supabase --version`.
- Docker is **not** needed for pushing to production (only for `supabase start` locally).

## 1. Create the shared account and organization (one time)

The project must belong to an account PantherSoft can take over, not to a teammate's personal account.

1. Create a team email (for example a shared Google account), and save its password in the team's password manager.
2. Sign up at [supabase.com](https://supabase.com) **with that email**.
3. Create an **organization** named `PantherPlay`.
4. **Organization → Team → Invite** each teammate who needs access, by their own email. Give `Developer` to most people and `Owner` to the lead (two owners, so nobody gets locked out).

At handover, PantherSoft gets the shared account's password (or is invited as Owner), and the old members are removed.

## 2. Stay on the Free plan

Production stays on the **Free** plan; there is no paid plan. Don't add a payment card.

The Free plan **pauses a project after a week with no activity**, and the app stops working until someone unpauses it. If the app can't reach the database, open the project in the dashboard and choose **Restore project**.

## 3. Create the production project (one time)

1. **New project** inside the `PantherPlay` organization.
2. **Name:** `pantherplay-prod`. **Region:** East US (closest to Miami).
3. **Database password:** generate a strong one and save it in the password manager. You need it for `supabase link`.
4. Wait for it to finish setting up, then copy the **project ref** from **Project Settings → General** (the short id in the project URL, like `abcdefghijklmnop`).

If a project already exists in someone's personal account, it's usually simpler to create a fresh one here and push the migrations (there are no real users yet). Supabase can also transfer a project between organizations: **Project Settings → General → Transfer project**.

## 4. Apply the migrations

From the repo root, on an up-to-date `main`:

```sh
git checkout main && git pull
supabase login                              # opens the browser: sign in with the shared account
supabase link --project-ref <project-ref>   # asks for the database password from step 3
supabase db push --dry-run                  # lists the migrations it would run; read the list
supabase db push                            # runs them
```

Check: **Database → Migrations** in the dashboard lists every file in `supabase/migrations/`, and `supabase migration list` shows the same versions under both **Local** and **Remote**.

`supabase db push` never runs `supabase/seed.sql`: the seed file is fake test data for local use only. The sports and campus locations the app needs come from a migration, so production gets them anyway.

## 5. Turn on Google sign-in

Follow [google-sign-in-setup.md](./google-sign-in-setup.md) for the production project, with these differences:

- In Google Cloud, add the **production** project's callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) to the OAuth client's **Authorized redirect URIs**.
- In **Authentication → URL Configuration → Redirect URLs**, add only `pantherplay://**`. Do **not** add `exp://**` or `exps://**` in production (see that guide's Security section).
- Set the **Site URL** to the published Privacy Policy page or another page you control, not `localhost`.

The Apple provider comes later, after the Apple developer account.

## 6. Server code and secrets

Some features run on Supabase as **Edge Functions** (small pieces of server code in `supabase/functions/`), for example push notifications and account deletion. They aren't migrations, so deploy them separately when they change:

```sh
supabase functions deploy <function-name>
supabase secrets set NAME=value          # for each secret the function's setup doc lists
```

Each function's setup doc (for example `docs/push-notifications-setup.md`) says which secrets and database webhooks it needs. Secrets go only into Supabase, never into the repo.

| Function | Secrets | What they are |
|---|---|---|
| `send-push` | `PUSH_WEBHOOK_SECRET` (and `EXPO_ACCESS_TOKEN` only if Expo's Enhanced push security is on) | See `docs/push-notifications-setup.md` |
| `delete-account` | `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Sign in with Apple revocation (W8-58). From the Apple Developer account: the Team ID, and a key with **Sign in with Apple** turned on (its Key ID, and the contents of its `.p8` file as `APPLE_PRIVATE_KEY`). Until all three are set, deleting an Apple user's account fails on purpose (Apple requires the revoke); Google users aren't affected. |

For the `.p8` file, run `supabase secrets set APPLE_PRIVATE_KEY="$(cat AuthKey_XXXXXXXXXX.p8)"` so its line breaks are kept, then delete your local copy or keep it only in the password manager.

## 7. Where the keys go

In the dashboard, **Project Settings → API Keys** shows the project URL and keys.

| Value | Where it goes | Secret? |
|---|---|---|
| Project URL | `EXPO_PUBLIC_SUPABASE_URL` in `app/.env` and the EAS build environment | No |
| **Publishable** key (`sb_publishable_...`, or the old `anon` key) | `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `app/.env` and the EAS build environment | No |
| **Secret** key (`sb_secret_...`, or the old `service_role` key) | Nowhere in the app. Only in Supabase function secrets if a function needs it. | **Yes** |
| Database password | Password manager only | **Yes** |

Anything starting with `EXPO_PUBLIC_` is **bundled into the app**: anyone who downloads it can read it. That's fine for the URL and publishable key, because RLS (row level security, the database rules in each migration) decides what each user may do. The secret key **skips RLS entirely**, so it must never be in the app, `.env`, the repo, or chat. If it leaks, rotate it in **Project Settings → API Keys**.

`app/.env` is ignored by git; `app/.env.example` shows the names.

## 8. Changing production from now on

Every database change goes the same way:

1. Make the migration locally: `supabase migration new <what_it_does>`, write the SQL (with RLS policies for any new table), test with `supabase db reset` and the SQL tests in `supabase/tests/`.
2. Open a PR. Get it reviewed and merged into `main`.
3. Push from an up-to-date `main`:

   ```sh
   git checkout main && git pull
   supabase link --project-ref <project-ref>   # only if this computer isn't linked yet
   supabase db push --dry-run                  # should list only the new migration(s)
   supabase db push
   ```

4. If the change came with an Edge Function, deploy it (step 6).
5. Ship the app update that uses it. Push the database first: an old app keeps working against a newer database far more often than the other way round.

Rules:

- **Never edit a migration that's already in production.** Fix it with a new migration.
- **Never change production in the dashboard.** If someone did by accident, write a migration that matches it, or undo it, so the repo and production agree again. `supabase db diff --linked` shows differences.
- Only push from `main`, never from a feature branch.
- Destructive changes (dropping a column or table) delete real data. Say so in the PR and have the lead approve it.
- The Free plan has no daily backups. Before a risky change, save a copy with `supabase db dump --linked -f backup.sql` (keep it out of git).

## Troubleshooting

| What you see | Likely cause | Fix |
|---|---|---|
| `db push` says a remote migration isn't found locally | Someone pushed from a branch, or edited production by hand | Pull `main`; if the file truly isn't in the repo, ask the lead before running `supabase migration repair` |
| `db push` fails halfway | A migration has an error | Migrations before it stay applied. Run `supabase migration list` to see where it stopped, fix the error in a new PR, and push again |
| `password authentication failed` | Wrong database password | Use the one from the password manager, or reset it in **Project Settings → Database** |
| The app shows no data after switching to production | `.env` still points to another project, or the app wasn't restarted | Check the URL and key, then restart `npx expo start` with `--clear` |
