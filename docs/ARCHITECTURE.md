# PantherPlay Architecture — Visual Guide

This file is the team's map of how PantherPlay fits together. Every diagram is written in **Mermaid**, a tiny text language that GitHub turns into a picture automatically.

**New to this? Start here:**
- **To view:** open this file on GitHub. The diagrams draw themselves. In VS Code, install the extension **"Markdown Preview Mermaid Support"** and press `Ctrl/Cmd + Shift + V`.
- **To edit:** change the text inside a ` ```mermaid ` block. Paste it into **https://mermaid.live** to see the picture update as you type, then copy it back.
- **Shapes:** rectangles are things (a screen, a service, a folder), diamonds are yes/no questions, cylinders are databases, and arrows show who talks to whom or what happens next.
- **Under every diagram** there's a table explaining, in plain language, what each box is in charge of.
- **Dashed boxes and lines** mean *not decided yet* or *later*. Don't build them without checking with Felipe.
- **Rule:** if your PR changes the architecture (a new table, a new screen, a new service), update the matching diagram in the same PR.

**Diagrams in this file:**
1. [The big picture](#1-the-big-picture)
2. [Where code lives](#2-where-code-lives)
3. [Screen flow](#3-screen-flow)
4. [Which screen do I land on?](#4-which-screen-do-i-land-on-the-auth-gate)
5. [The database](#5-the-database)
6. [Joining a game, step by step](#6-joining-a-game-step-by-step)
7. [A game's life](#7-a-games-life)
8. [How my code reaches users](#8-how-my-code-reaches-users)
9. [Who owns what](#9-who-owns-what)

---

## 1. The big picture

**What it shows:** the pieces of the system and how they talk to each other.

**Key idea:** there is **no server we write ourselves.** The phone app talks directly to Supabase, which is our database, login system and live updates all in one.

```mermaid
flowchart LR
  subgraph Phone["📱 Student's phone"]
    App["PantherPlay app<br/>(React Native + Expo)"]
  end

  subgraph Supabase["☁️ Supabase (our backend)"]
    Auth["Auth<br/>who is signed in"]
    DB[("Postgres database<br/>games, players, profiles")]
    RT["Realtime<br/>live spot counts and chat"]
    Fn["Edge Functions<br/>push notifications and account deletion"]
    Store["Storage<br/>profile photos"]
  end

  Google["Google sign-in<br/>(used for now)"]
  FIU["FIU official login<br/>(later — PantherSoft)"]
  Push["Expo Push service"]

  App -- "1. sign in" --> Auth
  Auth -- "checks identity" --> Google
  Auth -.-> FIU
  App -- "2. read & write data" --> DB
  DB -- "3. changes stream back" --> RT
  RT -- "live updates" --> App
  DB -- "4. something important happened" --> Fn
  Fn --> Push
  Push -- "notification" --> App
  App -- "delete account" --> Fn
  App -- "upload photo" --> Store
  Fn -- "removes photos" --> Store

  classDef later stroke-dasharray: 5 5,color:#5A6B7D
  class FIU later
```

**What each box does:**

| Box | In charge of |
|---|---|
| **PantherPlay app** | Everything the student sees and taps. It shows screens, sends what the student does (join, post, leave) to Supabase, and redraws when data changes. It does **not** decide rules like "is this game full?". |
| **Auth** | Knowing who is signed in. After sign-in it gives the app a token (a digital ID card) that's attached to every request, so the database knows who is asking. |
| **Google sign-in** | Proving the person owns their Google account. Used until FIU login is ready. Setup: [google-sign-in-setup.md](./google-sign-in-setup.md). |
| **FIU official login** | Replacing Google later. PantherSoft builds this; we don't. |
| **Postgres database** | Storing everything that must survive closing the app: profiles, games, who joined. It also **enforces the rules**: Row Level Security (RLS) decides who may read or change each row, and functions like `join_game` stop overbooking. |
| **Realtime** | Watching the database and pushing changes to every phone with that screen open, so spot counts update without a refresh. Discover and Map listen to `games` (`onGamesChange`) and an open Game detail listens to its `game_players` rows (`onGamePlayersChange`), both in `src/api/games.ts`; each screen stops listening when it closes. New chat messages are published too (`messages`), and Realtime applies the same read rules, so a phone only hears messages from chats it's in. |
| **Edge Functions** | Supabase runs `send-push` to deliver Expo notifications. The app calls `delete-account` with the signed-in user's session. The function validates the token with Auth and calls a service-role-only SQL function that deletes the Auth user and empty hosted games in one transaction. Hosted games with other joined players keep their roster and lose their host. The function first removes the user's photos from the `avatars` bucket (W8-52), because the SQL function refuses while the user owns any Storage file. For someone who signed in with Apple, it first revokes their Sign in with Apple (W8-58, `delete-account/apple.ts`): the app sends a fresh Apple authorization code, the function trades it at Apple for a refresh token, checks it's the same Apple ID, and revokes it; if any of that fails, nothing is deleted. Google users skip this. The app half (asking Apple for the code) is still to come. Service credentials and the Apple key stay in the Edge runtime. |
| **Storage** | Keeping files. The public `avatars` bucket holds profile photos (W8-52): each player writes only in their own folder, and anyone can view a photo by its URL. See AVATARS in section 5. |
| **Expo Push service** | Delivering the notification through Apple and Google so it shows on the lock screen, even when the app is closed. |

For isolated testing, serve `delete-account` with `supabase functions serve delete-account --no-verify-jwt` against the local stack so the requests reach the function's own Auth check. Run `supabase test db` for the SQL tests. For the Edge integration test, set `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from the local stack and run `deno test --allow-env --allow-net=127.0.0.1:54321` from `supabase/functions/delete-account`. The join-race test (two players taking the last spot at once) runs the same way from `supabase/tests/integration`. CI runs both in the `database` job. The Apple revoke's unit tests (`deno test apple.test.ts` in `supabase/functions/delete-account`) need no stack: Apple is played by a fake `fetch`. CI runs them in the `functions` job.

---

## 2. Where code lives

**What it shows:** the folders in the repo and what goes in each.

**Key idea:** the phone app lives in `app/`. Screens go in `app/src/app/`, reusable pieces in the rest of `app/src/`, and database changes in `supabase/`. **Only `app/src/lib/auth.ts` knows we use Google**, so swapping in FIU login later touches one file.

```mermaid
flowchart TB
  Repo["📁 pantherplay repo"]

  Repo --> AppProj["app/<br/>the phone app (Expo project)"]
  Repo --> Supa["supabase/"]
  Repo --> Docs["docs/<br/>ARCHITECTURE.md, adr/"]

  AppProj --> Screens["src/app/<br/>one file = one screen<br/>(Expo Router)"]
  AppProj --> Comp["src/components/<br/>Button, Chip, Icon, CampusToggle,<br/>SpotsBar, Field, Stepper, Textarea, TabBar…<br/>(same names as Figma)"]
  AppProj --> Feat["src/features/<br/>one screen's own pieces<br/>(create-game/, home/, game-detail/, profile/)"]
  AppProj --> Theme["src/theme/<br/>colors, fonts, spacing"]
  AppProj --> Api["src/api/<br/>functions that read/write data"]
  AppProj --> Lib["src/lib/"]

  Screens --> AuthScreens["(auth)/<br/>welcome, sign-in"]
  Screens --> Onb["(onboarding)/<br/>campus, sports, photo, notifications"]
  Screens --> Tabs["(tabs)/<br/>discover, profile, …"]
  Screens --> Pushed["game/[id] · game/create · game/edit/[id] · player/[id] · notifications · settings"]

  Lib --> AuthTs["auth.ts ⚠️<br/>the ONLY file that knows<br/>about Google sign-in"]
  Lib --> Client["supabase.ts<br/>database client"]

  Supa --> Mig["migrations/<br/>every database change, in order"]
  Supa --> Seed["seed.sql<br/>sports + campus locations"]

  Comp --> Theme
  Screens --> Comp
  Screens --> Feat
  Feat --> Comp
  Screens --> Api
  Api --> Client
```

**What each folder does:**

| Folder | In charge of |
|---|---|
| `app/` | The whole phone app (the Expo project), with its own `package.json` and assets. Run `npx expo start` from here. |
| `app/src/app/` | **Screens.** Each file is one screen, and its path becomes the screen's address: `game/[id].tsx` is the Game detail page for any game id. Folders in parentheses like `(auth)` group screens without changing the address. A `_layout.tsx` file wraps a group (the tab bar, the auth gate). |
| `app/src/components/` | Reusable building blocks that many screens share (buttons, chips, icons). Named like the Figma components, so designers and developers mean the same thing. |
| `app/src/features/` | Pieces that belong to one screen only, too specific to be shared components. `create-game/` holds the Create game form: its sections, pickers, validation rules and form state. `home/` holds Discover's header, search bar, date chips, game card and filter modal. `game-detail/` holds the sections of the Game detail page. `profile/` holds the Profile tab's sections. `chat/` holds the Chat screen's data hook, the sender photo and the 1:1 header title. |
| `app/src/theme/` | Colors, fonts, text styles, spacing and radius in one place, mirroring the Figma variables. Components use names like `colors.text.primary` (Figma `text/primary`), never hex codes, so changing a color is one edit. Light mode only. |
| `app/src/api/` | The only place screens get data from: small functions like `getGames(campus)`, `getLocations(campus)` or `joinGame(id)`, so screens never write database queries themselves. `types.ts` holds the contract types (`Game`, `Player`, `Location`, `Profile`), which mirror the database tables. `joinGame`, `leaveGame` and `createGame` call the database functions `join_game`, `leave_game` and `create_game` (W5-03), so the database decides Joined or Waitlisted and `createGame` returns the new game's id. `getGames`, `getGame` and `getLocations` read Supabase (W5-02): one request brings a game with its host, sport, location and players, and `rows.ts` turns the snake_case rows into the contract types. `spotsFilled` and `myStatus` are still counted from the players, using the signed-in user's id from `lib/auth.ts`. Profile still returns mock data after a short fake delay. `notifications.ts` reads and marks your notifications and saves this phone's push token (W8-04). |
| `app/src/mock/` | Mock data for tests, and for the profile functions that aren't on Supabase yet. Screens never import it. `games-api.ts`, `locations-api.ts`, `safety-api.ts`, `privacy-api.ts`, `notifications-api.ts` and `profile-api.ts` are stand-ins for the matching `src/api/*.ts` over the mock data, so screen tests run without a database (`jest.mock('@/api/games', () => require('@/mock/games-api'))`). `__tests__/mock-contract.test.ts` keeps them honest (W8-50): every function a stand-in exports must take and return exactly what the real one does (checked by `npm run typecheck`), and anything else it exports must be listed there as a test helper. A stand-in may leave out functions no screen test uses. `games.ts` is the one mock games set, deliberately hostile (full, cancelled, starting in 5 minutes, very long names, 47 games on one day) so screens are tested against bad cases. |
| `app/src/lib/supabase.ts` | Creating the one Supabase connection the whole app shares. |
| `app/src/lib/auth.ts` | Sign in, sign out, and "who is signed in?". The only file that knows Google is involved. |
| `supabase/migrations/` | Every database change, as numbered SQL files applied in order. Like git history for the database: anyone can rebuild the same database from scratch. |
| `supabase/seed.sql` | The starter rows the app needs: the sport list and the campus locations. |
| `docs/` | This file and ADRs (one short file per big decision, explaining why). |

---

## 3. Screen flow

**What it shows:** every screen and how you move between them.

**Key idea:** solid boxes are designed in Figma. Dashed boxes are **pending a team decision** or not designed yet.

```mermaid
flowchart TD
  Welcome["Welcome<br/>Get started"] --> SignIn["Sign in<br/>Continue with Google"]
  SignIn --> Gate{"New user?"}
  Gate -- yes --> Campus["Onboarding 1<br/>Which campus?"]
  Campus --> Sports["Onboarding 2<br/>Sports & level"]
  Sports --> Photo["Onboarding 3<br/>Photo"]
  Photo --> Notif["Onboarding 4<br/>Allow notifications"]
  Notif --> Discover
  Gate -- no --> Discover

  subgraph TabBar["Tab bar: a floating glass pill with 4 tabs, Create beside it (ADR 0011)"]
    Discover["Discover / Home"]
    MapTab["Map"]
    Social["Social<br/>(Chats + Friends)<br/>badge: unread chats"]
    Profile["Profile"]
  end
  Plus(("＋<br/>Create"))

  Discover -- "tap a game card" --> Detail["Game detail"]
  MapTab -- "tap a game twice" --> Detail
  Discover -- "tap the bell" --> Notifications["Notifications"]
  Discover -- "tap your avatar" --> Profile
  Plus -- "opens full-screen" --> Create["Create game"]
  Create -- "Post game" --> Detail
  Profile -- "gear icon" --> Settings["Settings"]
  Profile -- "Edit profile" --> EditProfile["Edit profile<br/>change display name and photo"]
  Settings -- "profile card" --> EditProfile
  EditProfile -- "Save" --> Profile
  Settings -- "Delete account" --> DeleteAccount["Delete account<br/>type DELETE, then delete-account deletes it"]
  DeleteAccount -- "Cancel" --> Settings
  DeleteAccount -- "Delete my account, then signed out" --> Welcome
  Settings -- "Blocked players" --> Blocked["Blocked players<br/>list and Unblock"]
  Settings -- "Who can message me" --> DmSheet["Who can message me sheet<br/>Friends only or Everyone"]
  Settings -- "Sports & levels / Home campus" --> EditAccount["Sports or Campus screen<br/>from onboarding, in edit mode: Save goes back"]
  Settings -- "Notifications" --> PhoneSettings["The phone's settings for PantherPlay"]
  Settings -. "later ticket" .-> NotifPrefs["Notification preferences<br/>(not implemented)"]
  Social -- "tap a conversation" --> Chat["Chat"]
  Chat -- "incoming message options" --> ReportMessage["Report sheet"]
  Notifications -- "tap a notification" --> Detail
  Detail -- "tap the host or a player" --> Player["Player profile"]
  Detail -- "host: More, then Edit game" --> EditGame["Edit game<br/>the Create game form, filled in"]
  EditGame -- "Save changes" --> Detail
  Profile -- "tap one of My Games" --> Detail

  classDef pending stroke-dasharray: 5 5,color:#5A6B7D
  class NotifPrefs,Campus,Sports,Photo,Notif pending
```

**What each screen does:**

| Screen | In charge of |
|---|---|
| **Welcome** | The first thing a new person sees: what the app is, and a "Get started" button. |
| **Sign in** | One "Continue with Google" button for both new and returning users. |
| **New user?** | Not a screen. The app checks whether this person has finished onboarding (see diagram 4). |
| **Onboarding 1–4** | One-time setup for new users: home campus, sports and skill level, profile photo (the Google or Apple photo, or tap it to pick one from the phone, saved right away with `uploadAvatar()`; skippable), and permission to send notifications (explained first, then the phone's own prompt). |
| **Discover / Home** | The live board: a header that greets you by first name ("Good evening, Maria"; "Panther!" while your profile loads or if your name is empty, W8-56) with your photo (or initials) that opens Profile (W8-40, `useMyAvatar`), a campus toggle (MMC/BBC, same as Map), date chips, a search bar and game cards with a spots bar, plus a filter modal for sport, time and skill level. Shows a spinner while games load, an error with Try again if they fail, and "No games today" when there are none. The main screen. Games come from `getGames(campus)` in `src/api/`, read from Supabase, leaving out cancelled, completed and ended games. The date chips (Today and the next 14 days, as far ahead as a game can be posted; Today picked first) show only that day's games in the device timezone, and the search box narrows them by sport, spot or host name, ignoring case (W8-41, `features/home/search-and-day.ts`). Both run on the phone, after the filter modal, so all three combine; there's no server-side search. |
| **Map** | A native map (`react-native-maps`, see [ADR 0004](./adr/0004-map-tab.md)) with a pin for each game at the chosen campus (MMC/BBC), plus a bottom sheet listing them by start time. It loads the same `getGames(campus)` as Discover, so both tabs show the same games, with a spinner while loading and an error with Try again. Tap a game once to highlight it and center the map; tap again to open Game detail. |
| **Tab bar** | `src/components/tab-bar.tsx` (W8-65, [ADR 0011](./adr/0011-floating-glass-tab-bar.md)). A pill floating over the bottom of the tab screens with the four tabs (an icon over a label). A lens behind the selected tab slides there and stretches on the way when you tap another tab, and follows your finger if you drag across the pill. Social has a red badge with the number of unread chats. The tabs layout (`(tabs)/_layout.tsx`) counts them with `getConversations()` when the tabs open, whenever a tab comes back into view (for example after leaving a chat) and when the app returns to the foreground; the badge is hidden at 0 and shows "9+" above 9. On iOS 26 the pill and Create are Liquid Glass (`GlassView`). On older iPhones, on Android and with Reduce Transparency on, they are solid white in the same layout. With Reduce Motion on, the lens jumps instead of sliding. The screens scroll under it and pad their lists with `useTabBarSpace()`. |
| **＋** | The round Create button to the right of the pill, with the navy/gold split ring. It isn't a tab and is never selected. Opens Create game. |
| **Social** | The fourth tab: a Chats list (All, Groups and Unread filters) and a Friends list, with search across both. See the [scope note](./social-page-scope.md). Chats load the signed-in member’s conversations from Supabase and open the chat screen. The Chats list refreshes when Social regains focus. New Chat shows accepted friends and opens or creates a direct conversation through `open_direct_conversation`. The database checks blocks and messaging privacy and reuses the conversation for concurrent requests. Friends loads accepted friendships in either direction and pending requests addressed to the signed-in player. Search filters both sections by name. Accept updates the pending row and Decline deletes it, scoped to the signed-in recipient. Both actions refresh the list. Tapping a friend opens their Player profile. Find Players looks up a public username by exact match, so players can connect without a shared game. |
| **Profile** | Your photo or initials, your name, games played, and My Games (upcoming games you host or joined, soonest first; tap one to open it), plus the gear icon that opens Settings. Loads through `getProfile()`, `getMyGamesPlayed()` and `getMyGames()` in `src/api/profile.ts`, with a spinner and an error with Try again. Felipe decided on Nov 25 that My Games lives here and there is no reliability score; win/loss stays hidden. Players can view and edit their public username from Settings. Edit profile opens the Edit profile screen. The tab reloads when it regains focus, so a saved name shows right away. |
| **Chat** | A conversation opened from Social at `/chat/[id]`. It loads messages in database timestamp and ID order. Sending displays the saved text immediately. A conversation-scoped Realtime subscription receives new messages, deduplicates by ID, catches up from Supabase after reconnecting, and stops when the screen loses focus. The screen marks a contiguous run of displayed messages read through the newest timestamp in that run. In a game chat, other people's messages show the sender's name above the first of their messages in a row and their photo (initials if they have none) beside the last, following Felipe's chat mockup (W8-57, `features/chat/`); a hidden sender shows "Hidden player" and a generic person icon. A direct chat shows nothing on the messages; its header shows the other person's photo and name, loaded by `getChatPartner` in `src/api/chat-partner.ts`. Your own messages show neither. Message options open the Report sheet for reporting a message or blocking a visible sender. The screen refreshes access and sender visibility from RLS after a block, when returning to the app, and periodically while open. |
| **Game detail** | One game: when, where, who's going, spots left, and the Join button. It opens on top of the tabs. Its photo, like the Game card's, is the spot's own photo, bundled with the app and keyed by campus and spot name (`src/lib/spot-photos.ts`, W8-42); all 12 spots have one (MMC Basketball Courts 1–3 share the gym photo), and an unknown spot gets the placeholder. Back, More and Share float over the top of the page and stay put while it scrolls; Share opens the phone's share sheet with the sport, time, spot and a `pantherplay://game/<id>` link. The game comes from `getGame(id)`; spots filled are counted from its players, and "Hosted N games" under the host is counted from the host's games (cancelled ones don't count). Join calls `joinGame(id)` and shows Joined or Waitlisted; once you're in, the button becomes Leave, which asks to confirm in a bottom sheet before calling `leaveGame(id)`. The host's button is Cancel game instead (the same confirm as host options, then `cancelGame(id)`), since the host can't leave their own game. Waitlisted players see their place in line ("2nd on the waitlist"), counted from when each waitlisted player joined. One More button opens a bottom sheet: the host gets host options (Edit game, until the game starts, which opens Edit game; and Cancel game, which asks to confirm and then calls `cancelGame(id)`); everyone else gets the Report sheet (report the game or the host, or block the host). A confirmed game (half the spots filled, set by the database) shows a Confirmed badge. A cancelled game can't be joined. Has loading and error states with Try again. The game loads again each time the page is back in view, so it shows what Edit game saved. The game and Join and Leave all go to the database. |
| **Player profile** | Another player's photo or initials, name, home campus and games played (joined games that have ended, not cancelled ones). Opened by tapping the host or a player on Game detail. Loads through `getPlayer(id)` and `getGamesPlayed(id)` in `src/api/profile.ts`; a missing or deleted player shows "This player isn't available". Its More button opens the Report sheet for that player. Add Friend uses `send_friend_request` for another visible player. The profile displays Request sent only after it can read an outgoing pending row. |
| **Report sheet** | A bottom sheet (`src/features/safety/report-sheet.tsx`) to report a game, player or chat message with a reason and optional details, or block a player after confirming. Opened from More on Game detail and Player profile, and from incoming message options in Chat. Calls `report()` and `blockUser()` in `src/api/safety.ts`, which write to the `reports` and `blocks` tables. |
| **Notifications** | Your list of updates (game cancelled, spot opened). Opened from the bell on Home. |
| **Create game** | The full-screen form to host a game. Games can be up to 14 days ahead (the date picker stops there). Duration is 1, 1.5 or 2 hours, and the place is picked from the campus's fixed spots (`getLocations(campus)`). Posting it opens the new game's detail page. |
| **Edit game** | The host's way to change their game (W8-36), at `game/edit/[id]`, opened from host options on Game detail. It reuses the Create game form (`src/features/create-game/game-form-screen.tsx`), filled in from `getGame(id)`; the sport is shown but can't be changed, and the Players stepper can't go below the players already joined (W8-49). Save changes calls `updateGame(id, changes)` and goes back to Game detail. The database's refusals show on the form (for example "Max players can't be below the 3 players already joined" if someone joined while the host was editing, or the spot is booked). Someone who isn't the host, or a cancelled or started game, gets a message instead of the form. Close asks before throwing away changes. |
| **Settings** | Opened from the gear on Profile. A profile card with your real name and photo (`getProfile()`, reloaded on focus) that opens Edit profile, Account, Preferences, Privacy & Safety, Support, Sign out (calls `signOut()` in `src/lib/auth.ts`; the auth gate then shows Welcome), and Delete account. Blocked players shows how many players you blocked and opens their list. Who can message me shows Friends only or Everyone and opens a sheet to change it (`getDmPrivacy` / `setDmPrivacy` in `src/api/privacy.ts`). Terms & Privacy Policy opens a placeholder browser URL. Sports & levels and Home campus show your real sports count and campus and open the onboarding Sports and Campus screens in edit mode (`app/settings/sports.tsx` and `campus.tsx`: no step bar, Save goes back, and the form waits for your saved answers to load); Notifications shows On or Off from the phone's permission and opens the phone's settings for PantherPlay, since the in-app preferences screen isn't built (W8-38, `useAccountValues`). The values reload when Settings comes back into view. Unfinished rows (Help & feedback, Report a problem) do nothing. |
| **Edit profile** | `settings/profile`, opened from Edit profile on Profile and from the Settings profile card. Shows your current photo (from Google or Apple) and a Display name field. Saves through `updateProfile()` in `src/api/profile.ts`, which trims the name and refuses an empty one (display_name is required). The update RLS policy only allows your own row. A failed save shows an error and stays on the screen. Tapping the photo opens the phone's photo library (`expo-image-picker`, through `pickPhoto()` in `src/features/profile/pick-photo.ts`) and saves the picked photo right away with `uploadAvatar()` in `src/api/profile.ts` (W8-53): it uploads to the `avatars` bucket, saves the public URL as `avatar_url`, and removes your older photos. A failed upload keeps the old photo and shows "Couldn't save your photo. Try again." |
| **Blocked players** | The players you blocked, each with Unblock, and "You haven't blocked anyone" when there are none. Loads through `getBlockedUsers()` (the `get_blocked_players` database function) and `unblockUser(id)` in `src/api/safety.ts`. Blocking itself happens from the Report sheet. |
| **Delete account** | Warning and deleted-data list, exact DELETE confirmation, and Cancel. Delete my account calls `deleteAccount()` in `src/api/account.ts`, which calls the `delete-account` Edge Function. It deletes the account for real (`delete_account` in `supabase/migrations/*_delete_account.sql`): the profile and its rows go, you leave games you joined (the first waitlisted player gets the spot), hosted games with no other joined players are deleted, and hosted games with other joined players stay without a host. It refuses while you still own Storage files. Then the phone signs out and the auth gate shows Welcome. If signing out fails, the button becomes Sign out to try again. |
| **Notification preferences** | Designed, but implementation is a later ticket. Settings does not navigate here yet. |

---

## 4. Which screen do I land on? (the auth gate)

**What it shows:** the check the app runs every time it opens. After sign-in, the root navigator checks the saved username before opening any player-facing route. Accounts without one go to Choose a username, including accounts that previously completed onboarding. Saving the username rechecks the gate and resumes the existing onboarding flow. The database rejects new onboarding completion until a username is saved.

**Key idea:** there's **no "Create account" button**. Google handles new and returning users with the same tap, and this check decides where they go.

```mermaid
flowchart TD
  Open(["App opens"]) --> HasSession{"Is someone<br/>signed in?"}
  HasSession -- no --> Welcome["Show Welcome → Sign in"]
  HasSession -- yes --> HasUsername{"Has a username?"}
  HasUsername -- no --> ChooseUsername["Choose a public username"]
  ChooseUsername -- "save username" --> HasUsername
  HasUsername -- yes --> Onboarded{"Has this person<br/>finished onboarding?<br/>(profiles.onboarding_completed_at)"}
  Onboarded -- no --> Onboarding["Show onboarding"]
  Onboarded -- yes --> Home["Show Discover"]
  Onboarding -- "finish last step" --> Save["Save profile<br/>set onboarding_completed_at"]
  Save --> Home
```

**What each step does:**

| Step | In charge of |
|---|---|
| **Is someone signed in?** | Checking the phone for a saved session (the token from Auth). No session means the person is new or signed out. |
| **Has a username?** | The root layout checks `profiles.username` before opening the signed-in routes. |
| **Has this person finished onboarding?** | Looking at their row in `profiles`. If `onboarding_completed_at` is empty, they signed in but haven't finished setup. |
| **Save profile** | Saving the onboarding answers and stamping `onboarding_completed_at` with the current time, so the next launch goes straight to Discover. |

This check lives in the root layout, `app/src/app/_layout.tsx`, which every screen passes through.
---

## 5. The database

**What it shows:** the tables and how they connect. This is a **proposal** until the schema is locked at the Friday meeting.

**How to read the lines:** `||--o{` means "one to many". For example, one game has many players.

**Key idea:** "3 of 10 spots filled" is **not stored anywhere**. The app counts the rows in `GAME_PLAYERS` instead.

```mermaid
erDiagram
  PROFILES ||--o{ GAMES : "hosts"
  PROFILES ||--o{ GAME_PLAYERS : "joins as"
  GAMES ||--o{ GAME_PLAYERS : "has"
  LOCATIONS ||--o{ GAMES : "is played at"
  SPORTS ||--o{ GAMES : "is a"
  LOCATIONS ||--o{ LOCATION_SPORTS : "is for"
  SPORTS ||--o{ LOCATION_SPORTS : "is played at"
  PROFILES ||--o{ PROFILE_SPORTS : "plays"
  SPORTS ||--o{ PROFILE_SPORTS : "played by"
  PROFILES ||--o{ NOTIFICATIONS : "receives"
  GAMES ||--o{ NOTIFICATIONS : "is about"
  PROFILES ||--o{ BLOCKS : "blocks"
  PROFILES ||--o{ FRIENDSHIPS : "asks or is asked"
  GAMES |o--o| CONVERSATIONS : "has a group chat"
  CONVERSATIONS ||--o{ CONVERSATION_MEMBERS : "has"
  PROFILES ||--o{ CONVERSATION_MEMBERS : "is in"
  CONVERSATIONS ||--o{ MESSAGES : "holds"
  PROFILES ||--o{ MESSAGES : "sends"
  PROFILES ||--o{ REPORTS : "files"
  PROFILES ||--o{ PUSH_TOKENS : "has devices"
  PROFILES ||--o{ AVATARS : "uploads photos to"

  PROFILES {
    uuid id PK "same as the signed-in user id"
    text display_name "required"
    text username "public, unique lowercase handle"
    text avatar_url
    campus home_campus "MMC or BBC"
    timestamptz onboarding_completed_at
    dm_privacy dm_privacy "friends (default) or everyone: who can start a direct chat"
  }
  GAMES {
    uuid id PK
    uuid host_id FK
    text sport FK
    uuid location_id FK
    timestamptz starts_at "always with timezone"
    int duration_minutes "60, 90 or 120"
    int max_players "2 to 30"
    skill_level skill_level
    text notes
    game_status status "open, confirmed, full, cancelled, completed; confirmed at half the spots"
  }
  GAME_PLAYERS {
    uuid game_id PK "with user_id, stops double-joining"
    uuid user_id PK
    player_status status "joined, waitlisted, left"
    timestamptz joined_at
  }
  LOCATIONS {
    uuid id PK
    campus campus
    text name "e.g. Panther Field"
    text photo_url "the photo belongs to the place"
    float8 latitude "where the pin goes on the Map tab"
    float8 longitude
  }
  SPORTS {
    text code PK "soccer, basketball…"
    text name
  }
  LOCATION_SPORTS {
    uuid location_id PK "with sport: which sports a spot is for"
    text sport PK
  }
  PROFILE_SPORTS {
    uuid user_id PK
    text sport PK
    skill_level level
  }
  NOTIFICATIONS {
    uuid id PK
    uuid user_id FK "who it's for"
    text type "the app's NotificationType names"
    uuid game_id FK
    uuid actor_id FK "who joined, left or cancelled"
    text title
    text body
    timestamptz read_at "empty means unread"
    timestamptz created_at
  }
  CONVERSATIONS {
    uuid id PK
    conversation_kind kind "direct or game"
    uuid game_id FK "only for a game's group chat"
    timestamptz created_at
  }
  CONVERSATION_MEMBERS {
    uuid conversation_id PK
    uuid user_id PK
    timestamptz last_read_at "messages after this are unread"
  }
  MESSAGES {
    uuid id PK
    uuid conversation_id FK
    uuid sender_id FK "you, filled in by the database"
    text body "1 to 1000 characters"
    timestamptz created_at
  }
  FRIENDSHIPS {
    uuid requester_id PK "who asked, filled in by the database"
    uuid addressee_id PK "who was asked"
    friendship_status status "pending or accepted"
    timestamptz created_at
    timestamptz responded_at "when it was accepted"
  }
  BLOCKS {
    uuid blocker_id PK "you, filled in by the database"
    uuid blocked_id PK
    timestamptz created_at
  }
  REPORTS {
    uuid id PK
    uuid reporter_id FK "empty if the reporter deleted their account"
    report_target target_type "user, game or message"
    uuid target_id "the reported user, game or message"
    report_reason reason "spam, harassment, unsafe, inappropriate, other"
    text details "up to 500 characters"
    timestamptz created_at
  }
  PUSH_TOKENS {
    uuid user_id PK "you, filled in by the database"
    text token PK
    text platform "ios or android"
    timestamptz updated_at "stamped by the database"
  }
  AVATARS {
    text name PK "your user id, a slash, the file name"
    uuid owner_id "who uploaded it"
    text type "JPEG, PNG or HEIC, at most 5 MB"
  }
```

**Reading the boxes:** `PK` (primary key) is the column that uniquely identifies a row. `FK` (foreign key) points to a row in another table; for example, `host_id` points to the host's profile.

**What each table stores:**

| Table | In charge of |
|---|---|
| **PROFILES** | One row per student: name, photo, home campus, when they confirmed they're 18+ (no birthdate), and who can message them (`dm_privacy`: friends only by default, or everyone; only you can change yours). Its `id` is the same as their sign-in id, which links the login to the profile. A database trigger creates it at sign-up. Two people who blocked each other can't read each other's profile, so each looks "not found" to the other; in game rosters and chats their profile comes back empty and the app shows "Hidden player". |
| **GAMES** | One row per posted game: who hosts, sport, place, start time (at most 14 days ahead), length, how many players (2 to 30) and status. A trigger on `GAME_PLAYERS` (`sync_game_status`) keeps the status `confirmed` once half the spots are joined (rounded up, at least 2) and `open` below that, whichever way players joined or left; cancelled, full and completed games are left alone. Migration: `*_game_rules.sql`; tests: `supabase/tests/game_rules.test.sql`. Two games that aren't cancelled can't overlap at the same spot (W8-33): migration `*_no_double_booking.sql`; tests: `supabase/tests/no_double_booking.test.sql`. |
| **GAME_PLAYERS** | Who is in which game: one row per person per game, with their status (joined, waitlisted, left). Counting the `joined` rows gives the spots filled. |
| **LOCATIONS** | The fixed list of campus spots (Panther Field, Rec Center…), their photos and their coordinates. Games pick one instead of typing an address; the Map tab uses the coordinates to drop a pin per game (see [ADR 0004](./adr/0004-map-tab.md)). |
| **SPORTS** | The list of sports the app offers. |
| **LOCATION_SPORTS** | Which sports each spot is for, one row per pair (the tennis and pickleball courts have two rows). Filled for the 12 campus spots from their names, read-only to the app. Create game lists only the spots for the chosen sport (`getLocations(campus, sport)`), and `create_game` refuses a sport the spot isn't for (W8-34). Migration: `*_location_sports.sql`; tests: `supabase/tests/location_sports.test.sql`. |
| **PROFILE_SPORTS** | Which sports each student plays and at what level, from onboarding. Used to set Discover's defaults. |
| **NOTIFICATIONS** | Each student's in-app notification list, and which ones they've read. Only the database writes it, through triggers. A third trigger, `notify_game_changed` on `GAMES` (W8-35), tells every joined and waitlisted player except the host when the game's time or spot changes (`game-changed`); other edits don't notify. The first two (W8-04): `notify_player_change` on `GAME_PLAYERS` tells the host when someone joins (`player-joined`) or leaves (`player-left-late`), and a waitlisted player when they get a spot (`waitlist-opened`); `notify_game_status` on `GAMES` tells every joined and waitlisted player when the game is cancelled (`game-cancelled`), and every joined player the first time it's confirmed (`game-confirmed`). Nobody is told about their own action, and a block's removal from a game doesn't tell the host (blocks stay invisible). Students can read only their own and change only `read_at`. Texts never include a time, since the database doesn't know the reader's timezone. Migration: `*_notifications.sql`; tests: `supabase/tests/notifications.test.sql`. |
| **CONVERSATIONS** | One row per chat: a direct chat between two people, or one game's group chat. A game's chat is created with the game. Only members can see it. |
| **CONVERSATION_MEMBERS** | Who is in each chat, and when they last read it (messages after `last_read_at` are unread). A game's chat members are its `joined` players, kept in sync by the database: joining or being promoted from the waitlist adds you, leaving removes you. Members can only change their own read time. |
| **MESSAGES** | Chat messages, 1 to 1000 characters. Only a chat's members can read and send them, as themselves; nobody can edit or delete them. In a direct chat, messages between people who blocked each other are hidden both ways. In a game's group chat they still show (everyone needs the plan), but without the sender's name or photo. |
| **FRIENDSHIPS** | Friend requests and friends: one row per pair of people, `pending` until the person asked accepts. Only the two of them can see it, only the person asked can accept, and either can delete it (decline, cancel or remove a friend). One row per pair whichever way round, so a second request in the other direction changes nothing. Requests are sent only through `send_friend_request`, which quietly saves nothing between people who blocked each other (and looks exactly like a sent request, so nobody learns they were blocked). Blocking someone deletes any request or friendship between you. |
| **BLOCKS** | Who blocked whom. Blocks are invisible to the person blocked. Games between the two are hidden both ways, neither can join the other's games, and blocking takes each of them out of the other's upcoming games (the spot goes to the waitlist, like a leave). Their profiles are hidden from each other. You can see who you blocked (through `get_blocked_players`), never who blocked you. |
| **REPORTS** | Reports of players, games and messages for the team to review in the Supabase dashboard. The app can send reports but can't read any, not even your own. Required by the App Store. |
| **PUSH_TOKENS** | Each phone's address for push notifications, saved by the app (`savePushToken`) and read by `send-push` (W8-18). One student can have several phones; a phone belongs to one account at a time, so when a new account saves a token, the old account's row for it is removed. Students can only see and change their own. |
| **AVATARS** | Not a table: the public `avatars` Storage bucket (W8-52), where players upload their profile photo. Each player can add, replace and delete files only directly in `avatars/<their user id>/`; the bucket takes JPEG, PNG and HEIC up to 5 MB. Anyone can fetch a photo by its public URL, which the app saves in `PROFILES.avatar_url`. Deleting an account removes the folder first (see Edge Functions). Migration: `*_avatars_bucket.sql`; tests: `supabase/tests/avatars_bucket.test.sql` and the delete-account integration test. |

**The only way to add or change games and players:** `GAMES` and `GAME_PLAYERS` have no insert policy, and `GAMES` has no update or delete policy either (hosts could edit their game's row directly until W8-05), so the app can't write rows itself. It calls these database functions (RPCs) instead. Each one uses the signed-in user (`auth.uid()`), never a user id sent by the app. Migration: `supabase/migrations/*_game_rpcs.sql`; tests: `supabase/tests/game_rpcs.test.sql`.

| Function | Takes | Returns | What it does |
|---|---|---|---|
| **`create_game`** | sport, location id, start time, duration (60/90/120), max players, skill level, notes | the new game's id | Posts the game and adds the host as `joined`, in one step. Rejects a start time in the past or more than 14 days ahead, and a player count outside 2 to 30. Rejects a sport the spot isn't for with "That spot isn't for that sport" (W8-34, `private.check_sport_fits_spot`). Rejects a time that overlaps another game at the same spot with "That spot is already booked then" (W8-33, `private.check_spot_free`, which locks the spot first so two posts can't both get in); back-to-back games are fine and cancelled games don't count. Create game shows that message. Empty notes become null. |
| **`join_game`** | game id | `joined` or `waitlisted` | Locks the game, counts `joined` players, then joins or waitlists you (see section 6). Joining twice returns your current place. Someone who left rejoins at the back of the line. Rejects cancelled and already-started games. A game between blocked users answers "Game not found", so nobody learns they were blocked. |
| **`leave_game`** | game id | nothing | Marks you `left`. If you had a spot, the earliest waitlisted player gets it (`private.promote_from_waitlist`, shared with the block trigger). The host is refused ("The host can't leave their own game. Cancel it instead."), so a game is never left without a host (W8-32, `*_leave_game_refuses_host.sql`). |
| **`cancel_game`** | game id | nothing | Host only: sets the game to `cancelled`. Anyone else gets an error. |
| **`update_game`** | game id, location id, start time, duration, max players, skill level, notes | nothing | Host only (W8-35): changes those fields, with the same rules and messages as `create_game` (14 days, 2 to 30 players, sport fits the spot, spot free; the game doesn't clash with its own old time). The sport can't change. Max players can't go below the players already joined; raising it moves the waitlist up. Cancelled and started games can't be edited. A new time or spot sends `game-changed` (see NOTIFICATIONS). The app calls it through `updateGame` in `src/api/games.ts` from the Edit game screen (W8-36). Migration: `*_update_game.sql`; tests: `supabase/tests/update_game.test.sql`. |
| **`open_direct_conversation`** | player id | the chat's id | Returns your direct chat with that player, creating it the first time; both of you get the same one. Rejects yourself, and answers "Player not found" for someone blocked either way, or when starting a new chat with someone who takes messages from friends only and isn't your friend. Chats you already have always open. Migration: `*_chat.sql`, changed in `*_block_and_chat_rules.sql`. |
| **`find_player_by_username`** | exact username | profile ID, handle, name and avatar | Applies profile RLS, excludes the caller and requires a claimed username to search. Uses the unique username index. |
| **`send_friend_request`** | player id | nothing | Sends a pending request. Already asked, blocked either way, or no such player: saves nothing and answers the same, so nobody learns they were blocked. The only way to send a request. Migration: `*_block_and_chat_rules.sql`. |
| **`get_blocked_players`** | nothing | the players you blocked | Name and photo of each player you blocked, most recent first, for Settings > Blocked players. Needed because blocked profiles are hidden from normal reads. |

**How blocking hides games:** the games read policy (RLS: the rule that decides which rows each user gets back) skips games whose host you blocked or who blocked you. A policy runs as you, and you can't read blocks made against you, so it asks `private.is_blocked_with(host_id)`, a helper that runs with the owner's rights. It lives in the `private` schema, which the app's API doesn't expose, so nobody can call it to find out who blocked them. Realtime uses the same policy, so hidden games don't arrive live either. Migration: `supabase/migrations/*_blocks_reports.sql`; tests: `supabase/tests/blocks_reports.test.sql`.

**Blocks are invisible (Nov 30, ADR 0009):** the profiles read policy also asks `private.is_blocked_with(id)`, so a blocked pair sees each other as "not found". A trigger on `BLOCKS` (`leave_games_on_block`) marks each person `left` in the other's upcoming games and promotes the waitlist; the game chat follows through the `GAME_PLAYERS` trigger. Friend requests go through `send_friend_request`, and the "who can message me" setting is checked in `open_direct_conversation`. One leak is left on purpose: a message row (and its Realtime event) still carries the sender's id, a random uuid without a name. Migration: `*_block_and_chat_rules.sql`; tests: `supabase/tests/block_and_chat_rules.test.sql`.

---

## 6. Joining a game, step by step

**What it shows:** what happens when two people tap **Join** on the last spot at the same moment.

**Key idea:** the **database decides** who gets the spot, not the app. The `join_game` function locks the game so the two requests run one after the other.

```mermaid
sequenceDiagram
  autonumber
  actor Ana as Ana's phone
  actor Ben as Ben's phone
  participant DB as Supabase<br/>join_game()
  participant RT as Realtime

  Note over Ana,Ben: 9 of 10 spots filled. Both tap "Join" at once.
  Ana->>DB: join_game(game)
  Ben->>DB: join_game(game)
  Note over DB: Locks the game row.<br/>Ben's request waits in line.
  DB->>DB: count joined = 9 < 10 → Ana joins
  DB-->>Ana: "joined" ✅
  DB->>DB: count joined = 10 → Ben waitlisted
  DB-->>Ben: "waitlisted" ⏳
  DB->>RT: game_players changed
  RT-->>Ana: spots bar → 10 of 10 (Full)
  RT-->>Ben: spots bar → 10 of 10 (Full)
```

**What each participant does:**

| Participant | In charge of |
|---|---|
| **Ana's / Ben's phone** | Sending the join request and showing the answer. It never decides who gets the spot. |
| **`join_game()`** | A function that runs inside the database. It locks the game (like a "one at a time" sign on the door) so joins are handled in order, counts the players, and puts you in `joined` or `waitlisted`. |
| **Realtime** | Telling every phone viewing this game that the player list changed, so everyone's spots bar updates. |

**Why not check in the app?** Both phones would see "9 of 10" and both would think there's room. Only the database sees every request, so only it can decide fairly.

---

## 7. A game's life

**What it shows:** the statuses a game moves through, and what moves it.

**Key idea:** these are the badges you see in the UI ("Almost full", "Full", "Cancelled"), and they're also the `status` column in `GAMES`.

```mermaid
stateDiagram-v2
  [*] --> Open: host posts game
  Open --> Confirmed: joined reach half the spots
  Confirmed --> Full: players reach max_players
  Full --> Confirmed: someone leaves
  Confirmed --> Open: drops below half
  Open --> Cancelled: host cancels
  Confirmed --> Cancelled: host cancels
  Full --> Cancelled: host cancels
  Open --> Cancelled: not enough players by cutoff
  Confirmed --> Completed: game time ends
  Full --> Completed: game time ends
  Cancelled --> [*]
  Completed --> [*]
```

**What each status means:**

| Status | For players |
|---|---|
| **Open** | Posted, but it still needs more players before it's on. |
| **Confirmed** | At least half the spots are filled (rounded up, at least 2), so it's happening. |
| **Full** | Every spot is taken. New joiners go on the waitlist. |
| **Cancelled** | It's off, either because the host cancelled or not enough people joined in time. Everyone who joined gets notified. |
| **Completed** | The game time is over. Post-game steps like rating the host happen after this. |

The database changes the status, never the app directly: `cancel_game` sets Cancelled, and the `sync_game_status` trigger moves a game between Open and Confirmed whenever its players change. Nothing sets Full yet (the waitlist works from the joined count). How a game moves to Completed, or gets cancelled at the cutoff, isn't decided yet.

---

## 8. How my code reaches users

**What it shows:** the path from your laptop to a student's phone.

**Key idea:** nobody pushes straight to `main`. Every change goes through a branch, a pull request, automatic checks and one teammate's review.

```mermaid
flowchart LR
  A["💻 Your laptop<br/>git checkout -b feat/join-button"] --> B["Push branch"]
  B --> C["Open Pull Request"]
  C --> D{"CI checks<br/>lint · typecheck · tests<br/>bundle · SQL tests"}
  D -- fail --> A
  D -- pass --> E{"1 teammate reviews<br/>(within 24h)"}
  E -- changes requested --> A
  E -- approved --> F["Merge to main"]
  F --> G["EAS Build"]
  G --> H["TestFlight / internal testing"]
  H --> I["App Store & Google Play"]

  DBChange["Database change?<br/>add a file in supabase/migrations/"] -.-> C
```

**What each step does:**

| Step | In charge of |
|---|---|
| **Your laptop / branch** | Your own copy of the code. A branch is a separate line of work, so you can't break `main` while you build. |
| **Pull Request (PR)** | Asking to merge your branch into `main`. It's where teammates see your changes and comment. |
| **CI checks** | Automatic checks on every PR, and again on `main` after each merge: lint (style mistakes), typecheck (TypeScript errors), tests, a smoke test that bundles the iOS app (`npx expo export --platform ios`, catches bad imports and missing assets), and the SQL tests in `supabase/tests/` run against a fresh local database. Set up in `.github/workflows/ci.yml`. |
| **Review** | One teammate reads your code within 24 hours and approves it or asks for changes. |
| **Merge to main** | Adding your change to `main`, the shared working version that everyone branches from. |
| **EAS Build** | Expo's cloud service that turns the code into real iPhone and Android apps. Run by hand with `eas build`; the `development`, `preview` and `production` profiles are in `app/eas.json`. |
| **TestFlight / internal testing** | Apple's and Google's beta channels, where testers install the app before it's public. |
| **App Store & Google Play** | The public release. |
| **Database change?** | A schema change goes in a new file in `supabase/migrations/` in the same PR, so it's reviewed like code. |

---

## 9. Who owns what

**What it shows:** each person's area. Ask the owner before changing their area.

**Key idea:** dashed boxes have **no owner yet**. Assign them at the next meeting.

```mermaid
flowchart TB
  subgraph Felipe["Felipe — team lead"]
    F1["Home / Discover / Feed"]
    F2["Design system + Figma library"]
  end
  subgraph Ayman["Ayman — co-lead"]
    A1["Map"]
  end
  subgraph Ricky["Ricky"]
    R1["Map"]
  end
  subgraph Igor["Igor"]
    I1["Social tab<br/>(Chats + Friends)"]
  end
  subgraph Asad["Asad"]
    S1["Profile"]
  end
  subgraph Bryan["Bryan"]
    B1["Create game"]
  end
  subgraph Unowned["⚠️ Needs an owner"]
    U1["Auth + onboarding"]
    U2["My Games"]
    U3["Settings"]
    U4["Game detail states"]
    U5["Database schema doc"]
    U6["Empty / loading / error states"]
  end

  classDef pending stroke-dasharray: 5 5,color:#5A6B7D
  class U1,U2,U3,U4,U5,U6 pending
```

**What the unowned areas cover:**

| Area | In charge of |
|---|---|
| **Auth + onboarding** | The Welcome and Sign in screens, the four onboarding screens, the auth gate, and `app/src/lib/auth.ts`. |
| **My Games** | The list of games you've joined or host, upcoming and past. |
| **Settings** | Notification preferences, sign out, delete account, and blocked users. |
| **Game detail states** | The versions of Game detail not designed yet: joined (Leave button), full (join waitlist), waitlisted, cancelled, started, and the host's view (edit, cancel, remove a player). |
| **Database schema doc** | Keeping diagram 5 and the migrations in sync, and running the schema review. |
| **Empty / loading / error states** | What screens show with no data, while loading, or when something fails. "No games today" on Discover matters most, since it's what the first users will see. |

---

## Keeping this file honest

- **Who updates it:** whoever changes the thing the diagram shows, in the same PR.
- **Felipe reviews** diagram changes, the same way he approves new Figma components.
- When a pending decision is made (My Games, waitlist), **remove the dashed style** and update the labels.
- The reasons behind each big decision are recorded as ADRs in [`docs/adr/`](./adr/).
