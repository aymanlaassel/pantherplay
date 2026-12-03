# 0007: Supabase only, `server/` removed

**Date:** 2026-10-29
**Status:** Accepted
**Decided by:** the team

## Context
On 2026-10-02 the repo got an Express server (`server/`), and on 2026-10-13 Prisma (a database toolkit) with a first migration against the Supabase database. Then the app started using Supabase directly (`supabase/` migrations, RLS, Edge Functions), and nothing in the app called `server/`. Keeping both meant two places that could change the database.

## Decision
**Supabase only, no custom server.** `server/` (Express + Prisma) is deleted (W8-48). Database changes go only in `supabase/migrations/`.

## Why
- The app never used `server/`; Supabase already covers data, login, live updates and server-side jobs (ADR 0002).
- One way to change the database (`supabase/migrations/`) keeps the repo an exact record of it.
- One less thing to host, secure and hand over to PantherSoft.

## Trade-offs
- Anything that needs trusted server code is written as a SQL function or a Supabase Edge Function, not an Express route.
- The old code stays in git history if anyone needs it.
