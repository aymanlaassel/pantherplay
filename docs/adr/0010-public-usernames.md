# 0010: Public usernames for finding friends

**Date:** 2026-12-01
**Status:** Accepted
**Decided by:** the repo owner

## Context
W8-20 (#109) made Social → Friends real: friend requests, accept/decline, and Add Friend on a Player profile. Without another way in, you could only friend someone you had already shared a game with (Game detail → Players row → Player profile). That leaves out people you know outside the app, like a roommate who just signed up. Real names don't work for search: they aren't unique and make everyone findable by strangers.

## Decision
Every player picks a **unique public username** (`profiles.username`: 3–20 lowercase letters, numbers or underscores). Find Players looks someone up by their **exact** username, then opens their Player profile, where they can be added as a friend. Signed-in players without a username are sent to Choose a username before anything else, including players who finished onboarding before this change. It can be changed later in Settings → Username.

## Why
- An exact handle is how people already share accounts ("add me, I'm @maya_t"), so it covers friends you know outside the app.
- **Exact match only, no partial search:** nobody can browse the player list, which keeps discovery opt-in and fits the safety rules in ADR 0009.
- The database enforces it (a format check, a unique index and a trigger that lowercases and blocks finishing onboarding without one), so the app can't create a profile that breaks it.
- `find_player_by_username` runs with the caller's permissions, so blocked players stay invisible (ADR 0009), and you must have a username yourself to search.

## Trade-offs
- **One more step at sign-up** for everyone, and existing players are asked once on their next launch.
- Usernames are public and unique, so a player can be recognized across games by their handle.
- Taken names: first come, first served; there is no reserved-name list or reclaiming yet.
- Revisit if PantherSoft's FIU login provides a campus identity worth using instead, or if moderation needs a way to rename offensive handles.
