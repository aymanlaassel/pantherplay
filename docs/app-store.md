# App Store listing

Every answer we give Apple in **App Store Connect** (the website where an app's store page, privacy answers and review requests live), and where in the code each answer comes from. When the app changes what it collects or what users can do, update this file **and** App Store Connect in the same PR, so PantherSoft can keep them in step later.

Filling in App Store Connect is done by hand; see the [checklist](#checklist-what-is-still-done-by-hand) at the end.

## App info

| Field | Answer | Source |
|---|---|---|
| Name | PantherPlay | `app/app.json` (`expo.name`) |
| Bundle ID | `edu.fiu.pantherplay` | `app/app.json` (`expo.ios.bundleIdentifier`) |
| Devices | iPhone only | `app/app.json` has no `ios.supportsTablet`, so the app is not built for iPad |
| Primary language | English (U.S.) | All app text is English |
| Primary category | **Sports** (recommended) | Posting and joining pickup games is the core of the app |
| Secondary category | Social Networking | Friends and chat are a second feature, not the main one |
| Price | Free, no in-app purchases | Payments are out of scope |
| Sign-in required | Yes | The auth gate in `app/src/app/_layout.tsx` sends anyone without a session to Sign in |

Why Sports over Social Networking: a reviewer who sees Social Networking expects a social feed and judges the app against that; Sports describes what people come for.

## Privacy label

The App Privacy section ("nutrition label") asks, for each kind of data Apple lists: do we collect it, is it **linked** to the user's identity, is it used for **tracking** (combining it with other companies' data for ads), and **why** we collect it.

Short answers that apply to every row below:

- **Tracking: No, for everything.** There are no ads, no ad ids and no tracking SDKs, so the app doesn't need the App Tracking Transparency prompt.
- **Linked to the user: Yes, for everything we collect.** Every row is stored against the Supabase user id (`auth.users.id`).
- **Purpose: App Functionality only.** We use nothing for analytics, ads, personalization by third parties or marketing.

### Data we collect

| Apple data type | What it is in PantherPlay | Where it lives |
|---|---|---|
| Contact Info → **Name** | Display name from Google or Apple at sign-in, editable in Edit profile | `profiles.display_name` (`supabase/migrations/20261106174523_init.sql`); name comes from `app/src/lib/auth.ts` (`getProviderProfile`, Apple's `FULL_NAME` scope) |
| Contact Info → **Email Address** | The sign-in email (or Apple's private relay address). Never shown to other users | Supabase Auth (`auth.users`); Apple's `EMAIL` scope in `app/src/lib/auth.ts` |
| User Content → **Photos or Videos** | Profile photo: Google's photo, or one the user picks from their library | `profiles.avatar_url`; files in the public `avatars` Storage bucket (`supabase/migrations/20261203100000_avatars_bucket.sql`); picker in `app/src/features/profile/pick-photo.ts` (`expo-image-picker`, library only, no camera) |
| User Content → **Emails or Text Messages** | Chat messages in direct and game group chats | `messages`, `conversations`, `conversation_members` (`supabase/migrations/20261130031558_chat.sql`) |
| User Content → **Other User Content** | Games a user posts (sport, spot, time, length, level, max players, notes); games joined or waitlisted; campus (MMC/BBC); sports and skill levels; friend requests; blocks; reports and their details | `games`, `game_players` (`20261106174523_init.sql`), `profile_sports` (`20261126000000_profile_signup.sql`), `friendships` (`20261130024516_friendships.sql`), `blocks`, `reports` (`20261130023114_blocks_reports.sql`) |
| Identifiers → **User ID** | The Supabase user id that every row is keyed on, and the public **username** (Apple counts a screen name or handle as a User ID) | `auth.users.id`, `profiles.id`, `profiles.username` (`20261130220000_public_usernames.sql`) |
| Identifiers → **Device ID** | The Expo push token (an address for sending notifications to one phone), stored only if the user allows notifications | `push_tokens` (`supabase/migrations/20261130210000_notifications.sql`) |
| Other Data → **Other Data Types** | When the user confirmed they're 18 or older; in-app notifications and whether they were read; who can start a direct chat (`dm_privacy`) | `profiles.adult_confirmed_at` (`20261128160000_adult_confirmed.sql`), `notifications` (`20261130210000_notifications.sql`), `profiles.dm_privacy` (`20261130190000_block_and_chat_rules.sql`) |

Apple does not say for sure whether a push token counts as a Device ID. We declare it to be safe; it costs nothing and matches the Privacy Policy, which lists push tokens.

### Data we do not collect

Answer **"not collected"** for: Health & Fitness, Financial Info, **Location** (precise and coarse: there's no GPS; campus is MMC or BBC, which the user picks, not the phone's location, and the map shows fixed spots from the `locations` table), Sensitive Info, Contacts, Phone Number, Physical Address, Other Contact Info, Audio Data, Gameplay Content, Customer Support, Browsing History, Search History (the Home search box is not stored), Purchases, Usage Data (Product Interaction, Advertising Data, Other Usage Data), Diagnostics (Crash Data, Performance Data, Other Diagnostic Data), Surroundings, Body.

**There is no analytics or crash-reporting SDK.** `app/package.json` has no Sentry, Firebase Analytics, Amplitude, Segment or similar. If one is ever added, the Usage Data and Diagnostics rows above must change, and so must the Privacy Policy.

### Checked against the Privacy Policy

The label above is meant to match [`docs/legal/privacy-policy.md`](legal/privacy-policy.md) (ticket #110). These are the places where the policy (last updated November 30) is behind the code and needs a fix before it is published:

1. **Uploaded profile photos are missing.** The policy says the photo comes "from your sign-in". Since W8-53 users can also pick a photo from their library, stored in the public `avatars` bucket (anyone with the link can open it) and deleted with the account.
2. **Usernames are missing.** `profiles.username` is public (decided Dec 1) but the policy's "Your profile" list doesn't mention it.
3. **Apple is written as "later" / "once available".** Sign in with Apple is in the code now (`app/src/lib/auth.ts`, `app/app.json` `usesAppleSignIn`).
4. **"For FIU students"** in "Who can use PantherPlay": the team decided on no students-only restriction (Nov 25). The policy should say who it is for in the same words as the Terms.
5. `[contact email]` is still a placeholder throughout.

Everything else lines up: no GPS, no analytics or ad trackers, email never shown to others, push tokens, reports, blocks, chat, and what account deletion removes.

## Age rating

**Target: 18+.** The app's first onboarding step asks people to confirm they're 18 or older (`app/src/app/(onboarding)/adult.tsx`, saved as `profiles.adult_confirmed_at`), and nobody reaches the tabs without it (`app/src/app/(tabs)/_layout.tsx`).

Apple's questionnaire works out a rating from the answers. With these answers it will come out lower than 18+, so after the questionnaire choose a higher age rating (App Store Connect offers an override; check its exact wording on the form) and pick **18+**, so the store rating matches the in-app check.

| Apple question | Our answer | Why |
|---|---|---|
| Cartoon or Fantasy Violence | None | |
| Realistic Violence | None | |
| Guns or Other Weapons | None | |
| Prolonged Graphic or Sadistic Realistic Violence | None | |
| Profanity or Crude Humor | None | We write no such content (user posts are covered by the user-generated content answer) |
| Mature or Suggestive Themes | None | |
| Horror/Fear Themes | None | |
| Medical or Treatment Information | None | |
| Alcohol, Tobacco, or Drug Use or References | None | |
| Simulated Gambling | None | |
| Sexual Content or Nudity | None | |
| Graphic Sexual Content and Nudity | None | |
| Contests | None | |
| Loot Boxes | No | |
| Gambling (real money) | No | |
| Unrestricted Web Access | No | The in-app browser only opens our own Terms and Privacy pages and the Google sign-in sheet |
| **User-Generated Content** | **Yes** | Users post games with notes, names, usernames and photos |
| **Messaging and Chat** | **Yes** | Direct chats and game group chats between users (`app/src/app/chat/[id].tsx`) |
| Advertising | No | |
| Age Assurance | No | The 18+ step is a self-confirmation, not a verified age check |
| Parental Controls | No | |
| Health or Wellness Topics | No | Pickup sports, but no health or fitness tracking |
| Made for Kids | No | |

## Review notes

Paste this into **App Review Information → Notes** (edit the bracketed parts):

> PantherPlay helps students at Florida International University (FIU) organize pickup sports games. Players post a game (sport, time, campus spot, skill level, headcount) or join one. FIU has two campuses, MMC and BBC; Home has an MMC | BBC toggle, and the Map tab shows the fixed game spots on each campus.
>
> **Signing in:** tap "Continue with Apple" (or "Continue with Google") on the Sign in screen. Sign in with Apple works with your own Apple ID. New accounts go through a short setup: confirm you're 18 or older, pick a campus, pick sports and levels, an optional photo, and a notifications explanation.
>
> **Report and Block:**
> - Game detail: the More (…) button in the header → Report game, Report the host, or Block the host.
> - Player profile (tap a host or player on Game detail): More (…) → Report or Block that player.
> - Chat: long-press someone else's message (or tap its options button) → Report message, or Block the sender.
> - Blocked players can be reviewed and unblocked in Profile → Settings → Blocked players.
>
> **Delete account:** Profile → Settings → Delete account (at the bottom), type DELETE and confirm. This deletes the account and its data in the app.
>
> **Moderation:** reports go to the PantherPlay team, who review them; see our moderation process [link to the published docs/moderation.md].
>
> [Demo account, if Apple asks for one: email / password of a Google test account.]

Where each part comes from in the code:

| Note | Code |
|---|---|
| Apple and Google sign-in | `app/src/app/(auth)/sign-in.tsx`, `app/src/lib/auth.ts` |
| 18+ step | `app/src/app/(onboarding)/adult.tsx` |
| Report and Block on Game detail | `app/src/app/game/[id].tsx` (`ReportSheet` with game and host) |
| Report and Block on Player profile | `app/src/app/player/[id].tsx` |
| Report and Block in Chat | `app/src/app/chat/[id].tsx` (`ReportSheet` for the selected message) |
| Blocked players list | `app/src/app/settings/blocked.tsx` |
| Delete account | `app/src/app/settings/index.tsx` → `app/src/app/settings/delete-account.tsx`, Edge Function `supabase/functions/delete-account/` |
| Moderation process | `docs/moderation.md` (being written in its own ticket) |

Two tips for the review: post a few real-looking games on both campuses before submitting, so the reviewer doesn't land on an empty board; and check the Report flow and the reports table work in the production project.

## Screenshots

Apple needs screenshots for the largest iPhone size, and uses them for smaller iPhones too.

- **Size:** 6.9-inch iPhone display, **1290×2796** pixels, portrait, PNG.
- **Source:** the five framed screenshots already designed in Figma (file `P7ciyMsulyJf7Rq35z7cBY`, section "App Store assets"). Find each frame by its name, not its position on the page.
- **Export:** select each frame → Export → **PNG at 1×**. Check the file is exactly 1290×2796; App Store Connect rejects any other size.
- **Order** in App Store Connect (the first two show in search results, so they matter most):

| # | Title on the screenshot |
|---|---|
| 1 | Find a game on campus |
| 2 | Grab a spot before it fills |
| 3 | Host a game in seconds |
| 4 | Chat with your squad |
| 5 | Your sports. Your level. |

If a screen in the app changes a lot, update the matching Figma frame and upload it again.

## URLs

| Field | Required? | Status |
|---|---|---|
| Privacy Policy URL | Yes | **Missing.** Waits on #110: publishing `docs/legal/privacy-policy.md` (steps in [`docs/legal/README.md`](legal/README.md)). The app also still points at placeholders: `PRIVACY_URL` and `TERMS_URL` in `app/src/app/(auth)/sign-in.tsx`, and the Terms & Privacy Policy row in `app/src/app/settings/index.tsx` opens `https://example.com`. Use the same URL in all three places. |
| Support URL | Yes | **Missing.** There is no support page yet. It can be a simple published page with the contact email; it must keep working after the handover to PantherSoft (so not a personal page). |
| Marketing URL | No | Leave empty. |

## Checklist: what is still done by hand

In App Store Connect (`appstoreconnect.apple.com`), once the blockers are done:

- [ ] **Blockers:** Privacy Policy published with a URL (#110), a build uploaded from EAS (PR #190 / W8-59), Sign in with Apple turned on in the production Supabase project (#149).
- [ ] Fix the Privacy Policy mismatches listed under [Checked against the Privacy Policy](#checked-against-the-privacy-policy).
- [ ] Put the real Privacy and Terms URLs in the app (`sign-in.tsx` and `settings/index.tsx`) in a PR.
- [ ] Settings → **Help & feedback** and **Report a problem** must do something (#151): today tapping them does nothing, which App Review can reject as incomplete (Guideline 2.1).
- [ ] Create the app record: name, bundle ID `edu.fiu.pantherplay`, primary language, SKU.
- [ ] App Information: categories (Sports, then Social Networking), Privacy Policy URL, age rating questionnaire as above and override to 18+.
- [ ] App Privacy: enter every row from the privacy label, "No" to tracking, then **Publish** the label.
- [ ] Version page: the five screenshots in order, description, keywords, support URL.
- [ ] App Review Information: paste the review notes, add contact details, and a demo account if needed.
- [ ] Pick the uploaded build.
- [ ] Have a teammate check this file against the app (ticket's definition of done).
- [ ] Submitting for review is Felipe's call and is not part of this checklist.
