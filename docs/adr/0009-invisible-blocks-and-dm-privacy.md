# 0009: Invisible blocks, block removes from games, and who can message me

**Date:** 2026-11-30
**Status:** Accepted
**Decided by:** the repo owner

## Context
W8-01 to W8-03 added blocks, friends and chat. Some questions were left open: what happens to games two people share when one blocks the other, whether the blocked person can tell, who can start a direct chat with you, and what a group chat shows when two of its members blocked each other.

## Decision
1. **Blocking removes from games.** When someone blocks someone, each of them is marked `left` in the other's upcoming games (not started, not cancelled), and the open spot goes to the first waitlisted player, the same way `leave_game` does it (one shared function, `private.promote_from_waitlist`). Leaving also takes them out of the game's chat. Games hosted by someone else are not touched.
2. **Blocks are invisible**, like on Instagram: the two people see each other as "not found". Their profiles are hidden from each other by RLS, and a friend request between them looks sent but is never saved (`send_friend_request`).
3. **Who can message me:** `profiles.dm_privacy`, `friends` (default) or `everyone`. It decides who can *start* a direct chat; chats you already have keep working. Being refused answers "Player not found", like a block.
4. A blocked person can still write in an old direct chat; the other person just never sees it (unchanged).
5. **Group chats** show messages between blocked people, without the sender's name or photo ("Hidden player"). Direct chats keep hiding them.

## Why
- Staying in a game hosted by someone you blocked (or who blocked you) is unsafe and awkward; removing is what the blocker expects.
- If blocking is visible, it can provoke the blocked person. Making every answer look like "not found" or "sent" gives nothing away.
- **Friend requests only through a function:** with a direct insert, RLS rejects a blocked request with a permission error, and that error is the leak. The function answers the same for "saved", "already asked", "blocked" and "no such player". We removed the direct-insert rights instead of keeping both paths, so there is one place that checks blocks and nothing that can fail in a telling way.
- **Friends only by default** is the safer default for a students-only app.
- In a game chat everyone needs the plan ("moved to court 2"), so hiding messages would break the game for third players.

## Trade-offs
- **Hidden profiles in lists.** Game rosters and chat senders come back with an empty profile for a blocked pair; the app shows "Hidden player" (still counted in the spots) instead of crashing. A third-party game showing a "Hidden player" hints that someone there blocked you or you blocked them. We accept that: hiding the player completely would make the spot count wrong.
- **The Blocked players list** can't read blocked profiles anymore, so it uses `get_blocked_players`, which returns only your own blocks.
- **Sender id is still visible.** A message row, and its Realtime event, still contains `sender_id`, a random uuid. With the profile hidden it has no name or photo, but someone technical could see that two messages came from the same person. Avoiding it would need a view or RPC for reading messages *and* replacing Realtime's table events with our own broadcasts. Too much for now; revisit if it becomes a real problem.
- **A friend request to a blocked person** looks sent, but it never shows in the sender's own outgoing list. A determined person could notice; but they already can't see the profile, so they can't reach the button in the first place.
- Revisit if we add FIU login (no change expected: everything is keyed on the user id) or if moderators need to read hidden chats.
