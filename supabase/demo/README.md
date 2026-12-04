# Demo data

Scripts that fill the **hosted** database with fake players, games and chats for the demo, and take them out again afterwards. They are data, not schema: they never go in `supabase/migrations/` and never run on `supabase db reset`.

**How to run them:** paste a file into the hosted dashboard's **SQL editor** and press Run (it runs as the database owner). Times are relative to the moment you run it, so run the scripts on demo morning.

**Order:**
1. `cleanup.sql`, only if old demo data is still there (W8-68, #201)
2. `seed.sql`
3. `team.sql` (W8-67, #200)

| File | What it does |
|---|---|
| `seed.sql` | **W8-66 (#199).** Adds 8 demo players (`demoNN@demo.pantherplay.invalid`, nobody can sign in as them) and 12 demo games over the next 7 days on both campuses. The games include an open one, the Team game, one with 1 spot left, a full one with a waitlist, a confirmed one, one starting in about an hour, a cancelled one and one with notes, plus messages in 5 game chats. It runs as one transaction, and refuses to run if demo data already exists ("run cleanup.sql first"). If a demo game would clash with a real game at the same spot and time, it stops and says which spot and time, and saves nothing. Tested by `supabase/tests/demo_seed.test.sql`, which runs a copy in `supabase/tests/demo/seed.sql.copy`: after editing `seed.sql`, run `cp supabase/demo/seed.sql supabase/tests/demo/seed.sql.copy` (an app test fails if they differ). |
