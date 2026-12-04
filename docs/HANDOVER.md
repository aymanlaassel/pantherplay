# PantherPlay handover guide (for PantherSoft)

Start here. This page gets you from a fresh laptop to a running app, then covers how the database and secrets are managed, how login is built to be swapped for FIU login, which accounts change hands, and what is still unfinished.

For the "why" and the "what", read these rather than this page:

- [`ARCHITECTURE.md`](./ARCHITECTURE.md): diagrams of the system, folders, screens, database and who owns what.
- [`adr/`](./adr/): one short note per big decision (ADR = Architecture Decision Record).
- [`google-sign-in-setup.md`](./google-sign-in-setup.md): the Google Cloud and Supabase dashboard setup for sign-in.
- [`production-supabase.md`](./production-supabase.md): create, secure and hand over the production Supabase project (Free plan).
- [`legal/README.md`](./legal/README.md): the Terms and Privacy Policy drafts, review checklist and publishing steps.
- [`../CLAUDE.md`](../CLAUDE.md): the project rules every change follows.

Items marked **(confirm with Felipe)** were not written down anywhere in the repo when this guide was written; ask the team lead before relying on them.

## Prerequisites

Install these once:

| Tool | Why | Notes |
|---|---|---|
| [Node.js](https://nodejs.org) 22 | Runs the app tooling | CI uses Node 22 (`.github/workflows/ci.yml`). The repo has no `.nvmrc`, so 22 LTS is the safe choice. |
| [Expo Go](https://expo.dev/go) on your phone, or the iOS simulator (Xcode) | Opens the app while you develop | |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Local Supabase runs inside Docker | Must be running before `supabase start`. |
| [Supabase CLI](https://supabase.com/docs/guides/cli) v3 | Local database, migrations, SQL tests | `brew install supabase/tap/supabase`. CI pins 3.1.0; v2 can't read our `supabase/config.toml`. |
| Git | | |

## Run the app

1. **Clone and install.**

   ```bash
   git clone <repo-url>          # the URL is in the root README
   cd pantherplay/app
   npm install
   ```

2. **Create your env file.** From `app/`:

   ```bash
   cp .env.example .env
   ```

   Fill in the two values the app reads (`app/src/lib/supabase.ts`):

   | Variable | What it is |
   |---|---|
   | `EXPO_PUBLIC_SUPABASE_URL` | The hosted project URL, `https://<your-project-ref>.supabase.co` (Supabase dashboard → Project Settings → API). |
   | `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The publishable key, starts with `sb_publishable_` (same page). |

   `.env` is git-ignored. Never commit it.

3. **Start the app.**

   ```bash
   npx expo start --tunnel
   ```

   Scan the QR code with Expo Go. Use `--tunnel` (or `--localhost` on the iOS simulator): with plain `npx expo start`, Google sign-in can never finish on a phone. [`google-sign-in-setup.md`](./google-sign-in-setup.md#testing-sign-in-in-expo-go) explains why. To sign in, your Google account must be on the consent screen's **Test users** list while the Google app is in Testing.

You should land on Welcome, sign in with Google, and reach Discover.

## Run Supabase locally

Local Supabase is a full copy of the backend on your laptop, built from `supabase/migrations/` and filled with fake data from `supabase/seed.sql`. Use it to write and test database changes without touching the real project. Run these from the repo root (where `supabase/` is):

```bash
supabase start      # first run downloads images and takes a while
supabase status     # prints the local URLs and keys
supabase db reset   # wipe local data, rerun every migration, then seed.sql
supabase test db    # run the SQL tests in supabase/tests/
supabase stop       # when you're done
```

The local dashboard (Studio) is at http://127.0.0.1:54323.

The app normally points at the hosted project, not local. Local Supabase doesn't have Google sign-in set up (`supabase/config.toml` has no Google provider), and on a real phone `127.0.0.1` means the phone itself, so pointing the app at local only works on the simulator and only for screens that don't need sign-in.

## Run the checks

Run these from `app/` before every PR. All must pass. CI runs lint, typecheck, tests, the smoke test and the SQL tests on every PR.

| Check | Command |
|---|---|
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Tests | `npm test` |
| Smoke test (bundles the app) | `npx expo export --platform ios --output-dir /tmp/export-check` |
| SQL tests (from the repo root, local Supabase running) | `supabase test db` |

## Build the app

Expo Go is fine for most work, but some things only work in a real build of the app: Sign in with Apple, push notifications and TestFlight. Those builds are made by **EAS Build**, Expo's cloud service that turns the code into an iPhone app. You run it from `app/`.

**Who owns it:** the Expo project `pantherplay` belongs to the Expo organization `felipetrujilllos-team`. Its project id is saved in `app/app.json` (`extra.eas.projectId`), and push tokens read it from there. Ask Felipe to add your Expo account to the organization, then:

```bash
npm install -g eas-cli   # once
eas login                # the Expo account Felipe added
cd app
```

**The three build profiles** (in `app/eas.json`):

| Profile | Use it for | Command |
|---|---|---|
| `development` | Your own test app with the developer tools built in (`expo-dev-client`). Use it to test Apple sign-in and push on a real iPhone; it loads your code from `npx expo start` like Expo Go does. | `eas build --profile development --platform ios` |
| `preview` | A normal-looking app to hand to teammates for testing, no developer tools. | `eas build --profile preview --platform ios` |
| `production` | The App Store / TestFlight build. The build number goes up by itself on every build. | `eas build --profile production --platform ios` |

**Installing on an iPhone:** `development` and `preview` builds are "internal": they only install on iPhones registered with the Apple Developer team. To get yours on the list, ask to be added to the Apple Developer team, then run `eas device:create` and open the link it gives you on your phone. Build again after registering a new phone; old builds don't include it.

**Icon:** the PantherPlay icon comes from Figma (App Store assets → App icon). The 1024×1024 master is `app/assets/images/icon.png` (square, no transparency; iOS rounds the corners). The Android foreground, splash image and favicon are made from it. To change the icon, replace `icon.png` and regenerate those three.

## Change the database and deploy migrations

A **migration** is a SQL file that changes the database one step at a time. Every database change, including its Row Level Security (RLS) policies, goes in `supabase/migrations/` and nowhere else. RLS is the set of database rules deciding which rows each signed-in user can read or write.

1. Create a file: `supabase migration new <short_name>` (from the repo root).
2. Write the SQL, with matching RLS policies for any new table.
3. Test locally: `supabase db reset`, then `supabase test db`. Add a test in `supabase/tests/` for new database functions.
4. Merge the PR.
5. Deploy to the hosted project:

   ```bash
   supabase login
   supabase link --project-ref <your-project-ref>
   supabase db push --dry-run   # shows which migrations would run
   supabase db push
   ```

**Never hand-edit production.** No table edits or SQL in the hosted dashboard: anything not in a migration is lost the next time someone rebuilds from the repo.

Pushing needs the database password and a Supabase role that can manage the project. Who pushes, and when, is **(confirm with Felipe)**: there is no deploy step in CI today.

## Where secrets live

| Secret | Where it lives | OK in the app? |
|---|---|---|
| Supabase publishable key (`sb_publishable_…`) | `app/.env` as `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes. It's protected by RLS and ships inside the app. |
| Supabase secret key (`sb_secret_…`, formerly "service role") | Supabase dashboard; the `send-push` Edge Function's secrets | **Never.** It skips RLS. |
| Database password | Supabase dashboard; needed for `supabase link` / `db push` | Never. |
| Google OAuth client secret | Supabase dashboard → Authentication → Providers → Google, only | Never. |
| Apple Sign in key (when added) | Supabase dashboard; locally via `SUPABASE_AUTH_EXTERNAL_APPLE_SECRET` (see `supabase/config.toml`) | Never. |

Rules:

- Anything named `EXPO_PUBLIC_*` is bundled into the app and readable by anyone. Only put public values there.
- The repo is **public**. Never commit `.env` files or keys. `.gitignore` already ignores `.env` and `.env.*` except `.env.example`.
- If a secret leaks, rotate it in the dashboard it came from right away.
- `supabase/functions/send-push/` sends the eligible game notifications through Expo Push. Its service key, webhook secret and optional Expo access token belong in Edge Function secrets, never in the app or repo. See [`push-notifications-setup.md`](./push-notifications-setup.md).

## How login is built to be swapped

- **One file knows the provider.** `app/src/lib/auth.ts` is the only file that knows we sign in with Google. Screens only call its functions: `signIn`, `signOut`, `getSession`, `getUserId`, `onAuthChange` and `getProviderProfile`. No screen imports a provider SDK.
- **Everything is keyed on the Supabase user id** (`auth.users.id`), never on the Google email or Google account id. `profiles.id` is that same id, and so are `games.host_id` and `game_players.user_id`. Changing providers doesn't change anyone's data, as long as Supabase still issues the user id.
- **The auth gate** in `app/src/app/_layout.tsx` only asks "is there a session?" It doesn't care which provider created it.

Outline for the FIU login swap (PantherSoft's job, not done here):

1. Find out what FIU offers (for example SAML SSO or an OpenID Connect provider) and whether Supabase Auth supports it directly. Supabase supports SAML SSO on paid plans and many OAuth providers.
2. Turn the provider on in the Supabase dashboard (Authentication → Providers) and add its redirect URLs, the same way Google is set up in [`google-sign-in-setup.md`](./google-sign-in-setup.md).
3. Change `signInWithGoogle()` in `auth.ts` to the new provider, and update `getProviderProfile()` if FIU puts the name and photo in different `user_metadata` fields.
4. Update the button label and logo on the Sign in screen (`app/src/app/(auth)/sign-in.tsx`).
5. Decide what happens to existing Google accounts. A new provider creates a **new** Supabase user unless the accounts are linked (Supabase identity linking), so existing users would start fresh otherwise.
6. Turn Google off in Supabase once nobody needs it, and update `app/__tests__/auth.test.ts`.
7. Write an ADR for the switch.

## Accounts to transfer

| Account | What it holds | Notes |
|---|---|---|
| **Supabase** organization and project | Database, Auth, Realtime, API keys, auth settings | Transfer the organization, or add PantherSoft as Owner. Saving auth settings needs Owner or Administrator. Production stays on the **Free plan** (decided Dec 3): it pauses after a week with no activity and has to be unpaused in the dashboard. |
| **Google Cloud** project `PantherPlay` | The OAuth consent screen and OAuth client used for Google sign-in | Owned by a shared team Google account (not personal, not `@fiu.edu`). Add PantherSoft as project Owner, or hand over the shared account. |
| **Apple Developer** program | App Store Connect, TestFlight, Sign in with Apple (service id and key) | Needed to publish on iOS. Sign in with Apple is built, but the Team capability and production credentials still need setup. See [`apple-sign-in-setup.md`](./apple-sign-in-setup.md). Who holds the membership is **(confirm with Felipe)**. |
| **Expo / EAS** | Builds and over-the-air updates | The EAS project `pantherplay` belongs to the Expo organization `felipetrujilllos-team` (project id in `app/app.json`). Add PantherSoft as organization Owner, or transfer the project. See [Build the app](#build-the-app). |
| **GitHub** repository | Code, issues, PRs, CI (GitHub Actions) | Transfer the repo or add PantherSoft as admin. CI needs no secrets today. |
| **Figma** file | Screen designs and the component library | Component names in the code match the Figma library. Transfer or share edit access. |
| **Google Play Console** | Android publishing | Only if Android ships. Production Android builds also need a Google Maps API key ([ADR 0004](./adr/0004-map-tab.md)). **(confirm with Felipe)** |
| **Domain / hosting for the privacy policy and terms** | The pages linked from Sign in and Settings | The drafts are in [`legal/`](./legal/), but the app still uses `https://example.com` placeholders. Have qualified reviewers approve the drafts, publish them at real stable URLs, then replace those placeholders. **(confirm with Felipe)** |

## Open items and known limits

**Decided:**

- **Sign-in:** no `@fiu.edu` limit. Any Google account can sign in today; FIU login replaces Google later.
- **Social:** Chats and Friends. The database and access rules exist; the Social app screens are still a later ticket. See [`social-page-scope.md`](./social-page-scope.md).
- **My Games:** a section pinned on the Profile page, not a tab; it is built.
- **Waitlist:** first come, first served. When a joined player leaves, the earliest waitlisted player gets the spot automatically (`leave_game` already does this). Someone who leaves and rejoins goes to the back. Waitlisted players see their position in line.
- **Scheduling:** games can be posted up to 14 days ahead; the form enforces it.
- **Confirm threshold:** a game should count as `confirmed` once half its spots are filled, with a minimum of 2 players. This automatic status change is not built yet.
- **No reliability score.**
- **Backend:** Supabase only, no custom server ([ADR 0007](./adr/0007-supabase-only-remove-server.md)).

**Still open** (ask Felipe, don't pick):

- The v1 sport list (flag football vs pickleball) and the min/max players per game.
- The ADRs still waiting to be written are listed in [`adr/README.md`](./adr/README.md), including 0006 (server-state library).

**Not built yet, or still on mock data:**

- Notifications still return mock data (`app/src/api/notifications.ts`). Profile, onboarding, games, joining, leaving, creating and locations use Supabase.
- The Social tab has no chat or friend-request app screens yet, although their Supabase tables, RLS rules and Realtime setup are ready. Settings does include the "Who can message me" control (friends only or everyone).
- Settings: the Help & feedback and Report a problem rows do nothing yet.
- The Terms and Privacy Policy are drafts, not published pages; the app still opens a placeholder URL.
- Push registration and the `send-push` Edge Function are built, but production needs its Supabase webhook/secrets and a real-device check before push delivery works.
- The sport list is a hard-coded copy in `app/src/api/sports.ts`.
- The automatic confirmed-at-half-full rule is not built yet.

**App Store must-haves still missing:**

- [x] In-app account deletion: Delete account deletes the account and its data, then signs out.
- [x] Report and block for users and games: reports and blocks use Supabase, and blocked games are hidden.
- [ ] Someone acts on reports within 24 hours: the team checks them daily with the steps in [`moderation.md`](./moderation.md). At handover, PantherSoft names its own person and backup there.
- [ ] Real privacy policy and terms URLs (now `example.com` placeholders in `sign-in.tsx` and `settings/index.tsx`).
- [x] The "I'm 18 or older" confirm step.
- [x] Sign in with Apple (production setup is still required; Apple can require it when an app offers Google sign-in).
- [x] Push permission asked only after an explain-first screen (`(onboarding)/enable-notifications.tsx`).
- [ ] The Google sign-in launch checklist in [`google-sign-in-setup.md`](./google-sign-in-setup.md#before-launch): publish the consent screen, remove the `exp://**` and `exps://**` redirect URLs, set a real Site URL.
- [ ] Demo data removed (`supabase/demo/cleanup.sql`): run it in the hosted SQL editor before App Store review. See [`../supabase/demo/README.md`](../supabase/demo/README.md).
- [x] The PantherPlay app icon is in `app/assets/images/`, `eas.json` and the EAS project are set up. (Name, slug and bundle ids are set: `PantherPlay`, `pantherplay`, `edu.fiu.pantherplay`.)
