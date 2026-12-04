# Architecture Decision Records (ADRs)

An ADR is a short note explaining **one important decision**: what we chose, why, and what we gave up. Future teammates (and PantherSoft) read these to understand why the app is built the way it is. Keeping them is good practice for any project that will be handed off, and PantherPlay will be handed to PantherSoft.

## When to write one
When a choice would be expensive to change later: a library, a database design, how login works, a scope cut.

## How
Copy `0000-template.md` to the next number (`0001-...md`), fill it in, and include it in your PR.

## All decisions
Status in brackets. Linked numbers have a written ADR. "Open" means nobody has decided yet: ask Felipe, don't pick.

- [0001](./0001-react-native-expo.md) Platform: React Native + Expo **[accepted]**
- [0002](./0002-supabase-backend.md) Backend: Supabase **[accepted]**
- [0003](./0003-google-now-fiu-login-later.md) Auth: Google sign-in now, FIU login later (PantherSoft) **[accepted]**
- [0004](./0004-map-tab.md) Map tab: `react-native-maps` with the fixed campus locations table, no paid map API **[accepted]**
- [0005](./0005-expo-router.md) Navigation: Expo Router, a Stack at the root with Tabs inside **[accepted]**
- 0006 Server-state library (TanStack Query recommended) **[open]**
- [0007](./0007-supabase-only-remove-server.md) Supabase only, `server/` (Express + Prisma) removed **[accepted]**
- [0008](./0008-production-supabase.md) Production Supabase on the Free plan, in a shared account **[proposed: W8-26]**
- [0009](./0009-invisible-blocks-and-dm-privacy.md) Invisible blocks, block removes from games, and who can message me **[accepted]**
- [0010](./0010-public-usernames.md) Public usernames for finding friends **[accepted]**
- [0011](./0011-floating-glass-tab-bar.md) Floating glass tab bar: our own `GlassView` bar, not native tabs **[proposed: W8-64]**
