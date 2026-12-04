# Moderation: handling reports

Players can report a **message**, a **game** or a **player** from the Report sheet in the app. Each report is a row in the `reports` table. There is no admin screen: the team reads reports in the Supabase dashboard and acts on them with the steps below. Apple expects apps with user content to act on reports, so we handle every report **within 24 hours**.

## Who checks, and how often

During the build, checking reports is a shared duty of everyone on the team with database access: **Felipe, Ayman, Bryan and Ricky**.

- Whoever is on hand checks **at least once a day**, so every report is handled **within 24 hours** of being sent.
- The four cover for each other: if you can't check today, tell the others so one of them does. Each of the four is the backup for the rest.
- After handover, PantherSoft names its own person and a backup:
  - Checks reports: **(PantherSoft fills in at handover)**
  - Backup: **(PantherSoft fills in at handover)**

## Where to see new reports

**Quick look:** Supabase dashboard → **Table editor** → `reports`, sorted by `created_at`, newest first.

`target_id` is only an id, so the table alone doesn't show what was reported. In the dashboard's **SQL editor** (it runs as the database owner, so it sees every row), this lists the last 7 days of reports with the reported content joined in:

```sql
select r.created_at, r.id as report_id, r.target_type, r.reason, r.details,
       reporter.display_name as reported_by,
       case r.target_type
           when 'message' then m.body
           when 'game' then g.sport || ' at ' || l.name || ' (' || g.status || ', starts ' || g.starts_at || ')'
           when 'user' then u.display_name || coalesce(' @' || u.username, '')
       end as reported_content,
       -- Who is responsible: the message's sender, the game's host, or the reported player.
       coalesce(m.sender_id, g.host_id, u.id) as responsible_user_id
from public.reports r
left join public.profiles reporter on reporter.id = r.reporter_id
left join public.messages m on r.target_type = 'message' and m.id = r.target_id
left join public.games g on r.target_type = 'game' and g.id = r.target_id
left join public.locations l on l.id = g.location_id
left join public.profiles u on r.target_type = 'user' and u.id = r.target_id
where r.created_at > now() - interval '7 days'
order by r.created_at desc;
```

- An empty `reported_content` means the message, game or player is already gone (deleted, or the account was deleted). The report stays so it can still be reviewed.
- `reported_by` is empty if the reporter deleted their account.
- Times in the SQL editor are in UTC, not Miami time.

To see everything one person has done (useful before deciding on a player), put their id in:

```sql
select 'message' as kind, id, body as content, created_at from public.messages where sender_id = '<user id>'
union all
select 'game', id, sport || ', ' || status, starts_at from public.games where host_id = '<user id>'
union all
select 'report against them', id, reason || ': ' || coalesce(details, ''), created_at
from public.reports where target_type = 'user' and target_id = '<user id>'
order by created_at desc;
```

## Keep track of what you handled

The `reports` table has no "handled" column (adding one would be a migration, a later ticket). Until then, keep a **moderation log** in a private team note (the team drive or password manager, **not** this public repo): one line per report with the `report_id`, the date, what you did, and your name. Before acting on a report, check the log so two people don't handle the same one. Write only ids in the log, not names or message text.

## What to do for each kind

Read the reported content first. If it doesn't break the rules (for example a mistaken report), do nothing and write "no action" in the log. Every step below runs in the dashboard's **SQL editor**. Replace `<…id>` with the id from the query above, including the quotes.

### A reported message: remove it

Nobody can delete messages in the app, so the team does it here. It disappears from the chat the next time it loads.

```sql
delete from public.messages where id = '<message id>';
```

If the sender keeps doing it, treat it as a reported player (below).

### A reported game: cancel it

Cancel it the same way the host's Cancel game button does: set its status to `cancelled`. A database trigger then sends every joined and waitlisted player a "was cancelled" notification, and the game can no longer be joined. Cancelling keeps the game's history; deleting the row would remove its chat and notifications too, so don't delete.

First check it isn't cancelled already: `select status from public.games where id = '<game id>';`. If it says `cancelled`, the host already did it: stop here, so their players keep the true "The host cancelled this game." wording.

Otherwise run both lines. The notification says "The host cancelled this game.", so the second line changes the wording to say the team removed it. It changes the in-app Notifications list only: a push already sent to a phone keeps the host wording.

```sql
update public.games set status = 'cancelled' where id = '<game id>';
update public.notifications set body = 'This game was removed by the PantherPlay team.'
where game_id = '<game id>' and type = 'game-cancelled';
```

If only the notes are the problem, you can clear them instead of cancelling: `update public.games set notes = null where id = '<game id>';`.

### A reported player: warn, remove their content, or delete the account

Pick the smallest step that fixes the problem.

**1. Warn them (first offense, mild).** There is no in-app message from the team, so email them from a team account. Their sign-in email:

```sql
select email from auth.users where id = '<user id>';
```

**2. Remove their content.** Any of these, as needed:

```sql
-- An offensive name: replace it.
update public.profiles set display_name = 'PantherPlay player' where id = '<user id>';
-- An offensive photo: stop showing it. Also delete the file itself, see "Delete the account" step 1.
update public.profiles set avatar_url = null where id = '<user id>';
-- All their messages.
delete from public.messages where sender_id = '<user id>';
```

Their upcoming games: cancelling them sends a "was cancelled" notification to every player in every one of those games, so check how many first (`select count(*) from public.games where host_id = '<user id>' and status <> 'cancelled' and starts_at > now();`) and only do it if the games themselves are the problem. Then reword those notifications, like for a reported game above:

```sql
update public.games set status = 'cancelled'
where host_id = '<user id>' and status <> 'cancelled' and starts_at > now()
returning id;  -- the games you just cancelled
update public.notifications set body = 'This game was removed by the PantherPlay team.'
where type = 'game-cancelled' and created_at > now() - interval '10 minutes'
  and game_id in (select id from public.games where host_id = '<user id>' and status = 'cancelled' and starts_at > now());
```

**3. Keep them out (ban).** They can't sign in again until you undo it. Signing in is refused at once; a phone that is already signed in stops working within an hour, when its session renews.

Easiest: Dashboard → **Authentication** → **Users** → find them → **Ban user**, and pick the longest time. Or in the SQL editor (a date 100 years away, which is how Supabase stores a ban; don't use `'infinity'`: we tried it, and sign-in then fails with a server error instead of saying the player is banned):

```sql
update auth.users set banned_until = now() + interval '100 years' where id = '<user id>';
-- To undo: update auth.users set banned_until = null where id = '<user id>';
```

**4. Delete the account (serious or repeated).** This does what Delete account in the app does (`supabase/functions/delete-account/`): their photos first, then the `delete_account` database function, which removes their profile, messages, friends and blocks, deletes their games that nobody else joined, and gives their spot in other games to the next waitlisted player. Games that others joined stay, with no host.

1. Dashboard → **Storage** → `avatars` → open the folder named with their user id → select every file → **Delete**. (`delete_account` refuses while they still own files, and deleting the rows by SQL wouldn't remove the stored photos.)
2. Optional: cancel their upcoming games first (step 2), so players aren't left with a game whose host is gone.
3. In the SQL editor:

```sql
select public.delete_account('<user id>');
```

A deleted account is not a ban: they can sign in again with the same Google or Apple account and start a new, empty account. If they must stay out, ban (step 3) instead of deleting.

Write what you did in the moderation log.
