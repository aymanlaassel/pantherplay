# Demo data

Scripts that put fake players and games into the **hosted** database for a demo, and take them out again. They are data, not schema: they never go in `supabase/migrations/` and never run on `supabase db reset`.

## The files

| File | What it does |
|---|---|
| `cleanup.sql` | Removes every demo row and never a real one: demo players, their games (with players, game chat and messages), direct chats with a demo player (including the real player's messages in them), notifications about demo players or games, friendships with demo players, and their sports. Prints how many of each it removed. |
| `seed.sql` | Adds the demo players and their games (W8-66). |
| `team.sql` | Puts the team's real accounts into the demo games (W8-67). |

## How to run them

In the hosted project's dashboard, open **SQL editor** and paste in one file at a time (it runs as the database owner). Run them in this order:

1. `cleanup.sql`, only if old demo data is still there.
2. `seed.sql`.
3. `team.sql`.

Times are relative to `now()`, so run them on demo morning.

**Run `cleanup.sql` before App Store review**, so reviewers and real players never see demo data. It is on the launch checklist in [`docs/HANDOVER.md`](../../docs/HANDOVER.md).

## The rules all three follow

- **A demo player is an account whose email ends in `@demo.pantherplay.invalid`.** That is the only thing `cleanup.sql` looks at. There are 8, with ids `de000000-0000-0000-0000-0000000000NN` and emails `demoNN@demo.pantherplay.invalid` (NN = 01 to 08). They have no password and no Google or Apple sign-in, so nobody can sign in as them.
- **Demo games** have ids `de100000-0000-0000-0000-0000000000NN` (NN = 01 to 12) and are always hosted by a demo player. `team.sql` uses `…01` (open, with room), `…02` (the "Team game", room for the whole team) and `…03` (1 spot left).
- **Game chats** are made by the `create_game_chat` trigger. Never insert them by hand.

## Why the clean-up is safe

- It runs as one transaction: all of it happens or none of it does.
- It **deletes** demo games instead of cancelling them, so real players who joined one get no "was cancelled" notification or push. It creates no notifications at all.
- It is safe to run twice: the second run finds nothing and removes nothing.
- If a demo player somehow owns a Storage file (a photo), it prints a warning: delete that file in the dashboard under **Storage**.
- `supabase/tests/demo_cleanup.test.sql` checks all of this against demo data next to real data. It holds a copy of the script (the test runner can't see this folder), so **after changing `cleanup.sql`, paste its new DO block into the test too.**
