-- W8-67: puts the real team into the demo data, so on demo day you're already in games, have
-- friends and have chats. Run it in the Supabase dashboard's SQL editor, after seed.sql (W8-66).
--
-- HOW TO USE: fill in team_usernames below (each teammate's username, without the @), then run.
--   * A username that isn't found is skipped with a notice, so one typo doesn't block the demo.
--   * Demo players (email ending @demo.pantherplay.invalid) are never treated as teammates.
--   * Safe to run again: a second run adds nothing new.
--
-- WARNING, REAL NOTIFICATIONS: teammates join games through game_players, so the normal triggers
-- run (notify_player_change, notify_game_status). Real players can get real notifications and
-- pushes, for example "Soccer is confirmed" when the team fills a game.
--
-- What each teammate gets:
--   * joins demo game ...01 and the Team game ...02: joined while there's room, else waitlisted
--     (joined players are added to the game chat by the sync_game_chat_member trigger)
--   * accepted friends with every other teammate and with demo players 01 and 02
--   * a direct chat with demo player 01 holding 3 past messages

do $$
declare
    -- FILL IN BEFORE RUNNING: the team's usernames, like array['felipe', 'ana_r'].
    -- (Tests pass their own list in the demo.team_usernames setting, which wins if it's set.)
    team_usernames text[] := coalesce(
        string_to_array(nullif(current_setting('demo.team_usernames', true), ''), ','),
        array['your_username', 'teammate_username']
    );

    demo_friends uuid[] := array['de000000-0000-0000-0000-000000000001', 'de000000-0000-0000-0000-000000000002'];
    demo_chat_with uuid := 'de000000-0000-0000-0000-000000000001';
    demo_games uuid[] := array['de100000-0000-0000-0000-000000000001', 'de100000-0000-0000-0000-000000000002'];

    v_name text;
    v_id uuid;
    team uuid[] := '{}';
    v_mate uuid;
    v_other uuid;
    v_game_id uuid;
    v_game public.games;
    v_current public.player_status;
    v_joined int;
    v_conversation uuid;
begin
    -- 1. FIND THE TEAM
    foreach v_name in array team_usernames loop
        select p.id into v_id
        from public.profiles p
        join auth.users u on u.id = p.id
        where p.username = lower(btrim(v_name))
          and u.email not like '%@demo.pantherplay.invalid';
        if v_id is null then
            raise notice 'Skipping "%": no real player has that username', v_name;
        elsif not v_id = any(team) then
            team := team || v_id;
        end if;
    end loop;

    -- 2. GAMES: the same steps as join_game, but for each teammate (this runs as the owner, so
    -- there's no auth.uid() and join_game itself can't be used).
    foreach v_game_id in array demo_games loop
        -- Lock the game row while counting, so nobody can join between the count and the insert.
        select * into v_game from public.games where id = v_game_id for update;
        if not found or v_game.status = 'cancelled' then
            raise notice 'Skipping game %: not found or cancelled (run seed.sql first)', v_game_id;
            continue;
        end if;

        foreach v_mate in array team loop
            select status into v_current from public.game_players where game_id = v_game_id and user_id = v_mate;
            continue when v_current in ('joined', 'waitlisted');  -- already in: leave as is

            select count(*) into v_joined from public.game_players where game_id = v_game_id and status = 'joined';
            insert into public.game_players (game_id, user_id, status)
            values (v_game_id, v_mate, case when v_joined < v_game.max_players then 'joined' else 'waitlisted' end::public.player_status)
            on conflict (game_id, user_id) do update  -- someone who left earlier: back in, back of the line
                set status = excluded.status, joined_at = now();
        end loop;
    end loop;

    foreach v_mate in array team loop
        -- 3. FRIENDS: every other teammate and the demo friends. One row per pair, either way
        -- round (friendships_one_per_pair), so `on conflict do nothing` skips pairs already there.
        foreach v_other in array team || demo_friends loop
            continue when v_other = v_mate
                       or not exists (select 1 from public.profiles where id = v_other);
            insert into public.friendships (requester_id, addressee_id, status, responded_at)
            values (v_mate, v_other, 'accepted', now())
            on conflict do nothing;
            -- A real pending request between the two: accept it (the trigger stamps responded_at).
            update public.friendships set status = 'accepted'
            where status = 'pending'
              and least(requester_id, addressee_id) = least(v_mate, v_other)
              and greatest(requester_id, addressee_id) = greatest(v_mate, v_other);
        end loop;

        -- 4. DIRECT CHAT with a demo player: reuse the chat if the two already have one.
        continue when not exists (select 1 from public.profiles where id = demo_chat_with);
        select c.id into v_conversation
        from public.conversations c
        where c.kind = 'direct'
          and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = v_mate)
          and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = demo_chat_with);
        if v_conversation is null then
            insert into public.conversations (kind) values ('direct') returning id into v_conversation;
            insert into public.conversation_members (conversation_id, user_id)
            values (v_conversation, v_mate), (v_conversation, demo_chat_with);
        end if;

        -- Only an empty chat gets the past messages, so running again doesn't repeat them.
        -- sender_id must be set: its default is auth.uid(), which is empty here.
        if not exists (select 1 from public.messages where conversation_id = v_conversation) then
            insert into public.messages (conversation_id, sender_id, body, created_at) values
                (v_conversation, demo_chat_with, 'Hey! You coming to the Team game?', now() - interval '2 hours'),
                (v_conversation, v_mate, 'For sure, I''ll be there early', now() - interval '110 minutes'),
                (v_conversation, demo_chat_with, 'Nice, bring a ball if you can', now() - interval '100 minutes');
        end if;
    end loop;

    raise notice 'Demo team ready: % player(s)', cardinality(team);
end;
$$;
