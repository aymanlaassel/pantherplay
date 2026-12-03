# 0003: Google sign-in now, FIU login later

**Date:** not recorded (Google sign-in was built in #67, 2026-11-16)
**Status:** Accepted
**Decided by:** not recorded

## Context
Players need an account to host and join games. The official FIU login is PantherSoft's to build, after the handover, so the app needs another way to sign in until then, without making that later switch expensive.

## Decision
Sign in with **Google** through Supabase Auth for now; **FIU login** replaces it later (PantherSoft). Only `app/src/lib/auth.ts` knows which login provider is used, and everything is keyed on the Supabase user id. (Sign in with Apple was added later in the same file.)

## Why
- Supabase Auth supports Google out of the box, so sign-in works today.
- Keeping the provider inside one file means switching to FIU login changes `auth.ts` and the Supabase settings, not the screens ([google-sign-in-setup.md](../google-sign-in-setup.md#swapping-to-fiu-login-later)).
- Keying data on the Supabase user id means profiles, games and friends don't care how someone signed in.

## Trade-offs
- Any Google account can sign in today; there is no `@fiu.edu` limit until FIU login exists.
- Screens must never import the provider's libraries directly, or the swap stops being a one-file change.
