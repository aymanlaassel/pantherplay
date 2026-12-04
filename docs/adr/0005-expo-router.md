# 0005: Expo Router, a Stack at the root with Tabs inside

**Date:** not recorded (the router shell was merged in PR #28 on 2026-10-22)
**Status:** Accepted
**Decided by:** not recorded

## Context
The app has a tab bar (Discover · Map · + · Social · Profile) and screens that open on top of it, like Game detail, Create game and Settings. It also needs to send signed-out and new players to sign-in and onboarding first.

## Decision
Use **Expo Router**: each file in `app/src/app/` is one screen, and its path is the screen's address. The root `_layout.tsx` is a **Stack**, with the tab bar `(tabs)/` inside it; pushed screens (`game/[id]`, `settings`, …) open on the Stack above the tabs.

## Why
- File-based routes: finding a screen's code means finding its file.
- A Stack on top of Tabs lets detail screens cover the tab bar and go back with the normal gesture.
- Groups in parentheses (`(auth)`, `(onboarding)`, `(tabs)`) keep related screens together without changing their address, and a layout can redirect (the auth gate).

## Trade-offs
- Moving or renaming a file changes the screen's address, so links to it must change too.
- We follow Expo Router's conventions and upgrades along with Expo (ADR 0001).
