-- W8-68: removes every demo row and never a real one. See supabase/demo/README.md.
--
-- A demo player is an account whose email ends in @demo.pantherplay.invalid. Nothing else counts
-- as demo: the ids are only a convention, the email domain is the rule.
--
-- Everything runs in one DO block, so it's a single transaction: either all of it happens or none
-- of it does. (No begin/commit here on purpose: the pgTAP test runs this file inside its own
-- rolled-back transaction, and a commit would end it.)
-- Safe to run twice: the second run finds no demo players and removes nothing.

do $$
declare
    v_players uuid[];
    v_games uuid[];
    v_n bigint;
begin
    -- Lock the demo accounts so nothing new attaches to them while we work.
    select coalesce(array_agg(id order by id), '{}') into v_players
    from (select id from auth.users where email like '%@demo.pantherplay.invalid' for update) demo;

    -- Lock their games the same way join_game and leave_game do, so nobody joins mid-cleanup.
    select coalesce(array_agg(id order by id), '{}') into v_games
    from (select id from public.games where host_id = any(v_players) order by id for update) g;

    -- Counted before the deletes, because cascades don't report what they removed.
    select count(*) into v_n from public.game_players where game_id = any(v_games);
    raise notice 'players in demo games: %', v_n;
    select count(*) into v_n from public.game_players
    where user_id = any(v_players) and not game_id = any(v_games);
    raise notice 'demo players in real games: %', v_n;
    select count(*) into v_n from public.messages m join public.conversations c on c.id = m.conversation_id
    where c.game_id = any(v_games);
    raise notice 'messages in demo game chats: %', v_n;

    -- 1. Notifications for, about, or caused by demo players and games. Done first: actor_id is
    --    "on delete set null", so deleting the players later would otherwise keep these rows.
    delete from public.notifications
    where user_id = any(v_players) or actor_id = any(v_players) or game_id = any(v_games);
    get diagnostics v_n = row_count;
    raise notice 'notifications: %', v_n;

    -- 2. Direct chats with a demo member, including the real player's messages in them.
    select count(*) into v_n from public.messages m join public.conversations c on c.id = m.conversation_id
    where c.kind = 'direct'
      and exists (select 1 from public.conversation_members cm
                  where cm.conversation_id = c.id and cm.user_id = any(v_players));
    raise notice 'messages in direct chats with demo players: %', v_n;
    delete from public.conversations c
    where c.kind = 'direct'
      and exists (select 1 from public.conversation_members cm
                  where cm.conversation_id = c.id and cm.user_id = any(v_players));
    get diagnostics v_n = row_count;
    raise notice 'direct chats with demo players: %', v_n;

    -- 3. Demo games, deleted and not cancelled: cancelling fires notify_game_status, which would
    --    send "was cancelled" to real players. Deleting cascades to their players, game chat and
    --    its messages; the game_players delete triggers don't notify anyone.
    --    Done before step 6: games.host_id is "on delete set null", so deleting the host first
    --    would leave the games behind with no host.
    delete from public.games where id = any(v_games);
    get diagnostics v_n = row_count;
    raise notice 'demo games: %', v_n;

    -- 4. Messages demo players sent in real game chats.
    delete from public.messages where sender_id = any(v_players);
    get diagnostics v_n = row_count;
    raise notice 'demo messages in real chats: %', v_n;

    -- 5. Friendships and friend requests with demo players, and their sports.
    delete from public.friendships where requester_id = any(v_players) or addressee_id = any(v_players);
    get diagnostics v_n = row_count;
    raise notice 'friendships: %', v_n;
    delete from public.profile_sports where user_id = any(v_players);
    get diagnostics v_n = row_count;
    raise notice 'profile_sports: %', v_n;

    -- Demo players have no photos. If one does, its file would be left behind, so say so.
    -- (The database-only test stack can leave out Storage.)
    if pg_catalog.to_regclass('storage.objects') is not null then
        execute 'select count(*) from storage.objects where owner_id = any($1)'
            into v_n using (select array_agg(p::text) from unnest(v_players) p);
        if v_n > 0 then
            raise warning '% Storage file(s) belong to demo players: delete them in the dashboard (Storage).', v_n;
        end if;
    end if;

    -- 6. The demo players. Cascades remove their profiles, game_players rows in real games,
    --    chat memberships, blocks and push tokens. No waitlist promotion is run for real games
    --    they were in: the contract never puts demo players in real games, and a promotion would
    --    send a "spot opened" notification.
    delete from auth.users where id = any(v_players);
    get diagnostics v_n = row_count;
    raise notice 'demo players: %', v_n;
end;
$$;
