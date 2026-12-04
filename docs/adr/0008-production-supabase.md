# 0008: Production Supabase on the Free plan, in a shared account

**Date:** 2026-11-30
**Status:** Proposed
**Decided by:** Ayman (W8-26, #96). Felipe decided on 2026-12-03: Free plan, no paid plan.

## Context
The App Store app needs a production database. Supabase's Free plan pauses a project after a week without activity, which would take the app down until someone unpauses it. The project also has to be handed to PantherSoft, so it can't live in a student's personal account.

## Decision
Production is a separate Supabase project on the **Free** plan (no paid plan), inside a `PantherPlay` organization owned by a **shared team account**. It is changed only by `supabase db push` of reviewed migrations from `main`, never by hand. Steps: [production-supabase.md](../production-supabase.md).

## Why
- It costs nothing, and nobody has to own a payment card.
- A shared account means nobody's leaving locks the team out, and handover is a password change or an Owner invite.
- Migrations-only changes keep the repo an exact record of production, so PantherSoft can rebuild it.

## Trade-offs
- The Free plan pauses after a week with no activity, and someone has to unpause it in the dashboard. It also has no daily backups, so take a dump before a risky change.
- Pushing migrations takes a CLI step after each merge; we'll revisit with a CI job that runs `supabase db push` on merge to `main` once the team is comfortable.
