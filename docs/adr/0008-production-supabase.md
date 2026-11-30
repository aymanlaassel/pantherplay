# 0008: Production Supabase on the Pro plan, in a shared account

**Date:** 2026-11-30
**Status:** Proposed
**Decided by:** Ayman (W8-26, #96)

## Context
The App Store app needs a production database that is always on. Supabase's Free plan pauses a project after a week without activity, which would take the app down. The project also has to be handed to PantherSoft, so it can't live in a student's personal account.

## Decision
Production is a separate Supabase project on the **Pro** plan, inside a `PantherPlay` organization owned by a **shared team account**. It is changed only by `supabase db push` of reviewed migrations from `main`, never by hand. Steps: [production-supabase.md](../production-supabase.md).

## Why
- Pro doesn't pause and includes daily backups.
- A shared account means nobody's leaving locks the team out, and handover is a password change or an Owner invite.
- Migrations-only changes keep the repo an exact record of production, so PantherSoft can rebuild it.

## Trade-offs
- It costs money every month (the Pro plan fee), and someone has to own the payment card.
- Pushing migrations takes a CLI step after each merge; we'll revisit with a CI job that runs `supabase db push` on merge to `main` once the team is comfortable.
