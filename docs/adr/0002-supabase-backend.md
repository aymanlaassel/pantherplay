# 0002: Supabase is the backend

**Date:** 2026-10-29 (settled together with ADR 0007)
**Status:** Accepted
**Decided by:** the team

## Context
The app needs a database, sign-in, live updates and a few trusted server-side jobs. Early on the repo also had an Express + Prisma server (`server/`) next to Supabase, so whether Supabase was the *whole* backend depended on what happened to that server (ADR 0007).

## Decision
**Supabase** is the backend: Postgres for the data, Supabase Auth for sign-in, Realtime for live updates, and Edge Functions for jobs that need secret keys (`send-push`, `delete-account`). The app talks to Supabase directly through `app/src/lib/supabase.ts`.

## Why
- One service gives us the database, login, live updates and functions, so there is no server of our own to write or host.
- The rules live in the database: Row Level Security (RLS: rules on each table saying who may read or change which rows) and functions like `join_game`, so the app can't break them.
- Every database change is a file in `supabase/migrations/`, so anyone can rebuild the same database from scratch.

## Trade-offs
- Logic that would sit in a server goes into SQL functions, RLS policies or Edge Functions, which the team has to learn.
- We depend on one provider. We stay on the free plan (no paid plan), so the app has to fit within its limits.
