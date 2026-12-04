-- W8-67 (#200): demo team. Puts the team's real accounts into the demo data from seed.sql, so on
-- demo day they're already in games, have friends and have a direct chat to text from.
--
-- HOW TO RUN: FILL IN team_usernames (the first line inside the block below) with the team's
-- usernames, then paste this whole file into the hosted dashboard's SQL editor and Run it, right
-- after seed.sql. See supabase/demo/README.md.
--
-- WARNING, REAL NOTIFICATIONS: joining the demo games fires the normal triggers, so real players can
-- get real in-app notifications and push notifications on their phones (for example "Basketball is
-- confirmed" when the team fills a game). Tell the team before running it.
--
-- For each username it finds:
--   - joins demo game 01 and the Team game 02, as joined if there's room or waitlisted if full
--     (the same rule as join_game), which also puts them in those game chats
--   - becomes accepted friends with every other teammate and with 2 demo players
--   - gets a direct chat with 1 demo player, with a few past messages
-- A username that isn't found, or that belongs to a demo player, is skipped with a notice.
-- It's one `do` block, so it runs as a single transaction, and running it again adds nothing new.

do $$
declare
    -- FILL IN BEFORE RUNNING: the team's usernames, for example array['ricky', 'felipe_t'].
    team_usernames text[] := array[]::text[];

    demo_domain constant text := '%@demo.pantherplay.invalid';
    game_01 constant uuid := 'de100000-0000-0000-0000-000000000001';
    game_02 constant uuid := 'de100000-0000-0000-0000-000000000002';
    team uuid[] := array[]::uuid[];
    demo_friends uuid[];
    v_name text;
    v_user uuid;
    v_is_demo boolean;
    v_game public.games;
    v_joined int;
    v_partner uuid;
    v_chat uuid;
    i int;
    j int;
    v_added_players int := 0;
    v_added_friends int := 0;
    v_added_chats int := 0;
begin
    if coalesce(array_length(team_usernames, 1), 0) = 0 then
        raise exception 'Fill in team_usernames at the top of team.sql first';
    end if;
    if not exists (select 1 from public.games where id = game_01)
       or not exists (select 1 from public.games where id = game_02) then
        raise exception 'Demo games 01 and 02 are missing: run seed.sql first';
    end if;

    -- 1. WHO IS ON THE TEAM ---------------------------------------------------------------------
    -- Usernames are stored lowercase; "@Ricky " finds "ricky".
    foreach v_name in array team_usernames loop
        select p.id, u.email like demo_domain into v_user, v_is_demo
        from public.profiles p join auth.users u on u.id = p.id
        where p.username = lower(regexp_replace(btrim(v_name), '^@', ''));
        if v_user is null then
            raise notice 'Skipped "%": no player has that username', v_name;
        elsif v_is_demo then
            raise notice 'Skipped "%": that is a demo player, not a teammate', v_name;
        elsif not v_user = any (team) then
            team := team || v_user;
        end if;
    end loop;
    if coalesce(array_length(team, 1), 0) = 0 then
        raise notice 'No teammates found, nothing to do';
        return;
    end if;

    -- The demo players the team befriends: the first 2 by id (seed.sql's 01 and 02).
    select array_agg(id order by id) into demo_friends
    from (select u.id from auth.users u join public.profiles p on p.id = u.id
          where u.email like demo_domain order by u.id limit 2) d;
    if coalesce(array_length(demo_friends, 1), 0) = 0 then
        raise exception 'No demo players found: run seed.sql first';
    end if;

    -- 2. GAMES 01 AND 02 --------------------------------------------------------------------------
    -- Same rule as join_game: lock the game, count who's joined, then joined or waitlisted.
    -- Someone already joined or waitlisted keeps their place; nobody is ever added past the limit.
    foreach v_user in array team loop
        for v_game in select * from public.games where id in (game_01, game_02) order by id for update loop
            if v_game.status = 'cancelled' or exists (
                select 1 from public.game_players
                where game_id = v_game.id and user_id = v_user and status in ('joined', 'waitlisted')
            ) then
                continue;
            end if;
            select count(*) into v_joined from public.game_players where game_id = v_game.id and status = 'joined';
            insert into public.game_players (game_id, user_id, status)
            values (v_game.id, v_user,
                    case when v_joined < v_game.max_players then 'joined' else 'waitlisted' end::public.player_status)
            on conflict (game_id, user_id) do update set status = excluded.status, joined_at = now();
            v_added_players := v_added_players + 1;
        end loop;
    end loop;

    -- 3. FRIENDS ----------------------------------------------------------------------------------
    -- Every pair of teammates, and each teammate with the 2 demo players. A pending request between
    -- them becomes accepted; people who blocked each other are left alone.
    for i in 1 .. array_length(team, 1) loop
        for j in 1 .. array_length(team, 1) + array_length(demo_friends, 1) loop
            v_partner := case when j <= array_length(team, 1) then team[j]
                              else demo_friends[j - array_length(team, 1)] end;
            continue when v_partner = team[i] or (j <= array_length(team, 1) and j < i);
            continue when private.blocked_between(team[i], v_partner);

            if exists (select 1 from public.friendships
                       where least(requester_id, addressee_id) = least(team[i], v_partner)
                         and greatest(requester_id, addressee_id) = greatest(team[i], v_partner)) then
                update public.friendships set status = 'accepted'
                where least(requester_id, addressee_id) = least(team[i], v_partner)
                  and greatest(requester_id, addressee_id) = greatest(team[i], v_partner)
                  and status = 'pending';
            else
                insert into public.friendships (requester_id, addressee_id, status, responded_at)
                values (team[i], v_partner, 'accepted', now());
                v_added_friends := v_added_friends + 1;
            end if;
        end loop;
    end loop;

    -- 4. A DIRECT CHAT WITH A DEMO PLAYER ---------------------------------------------------------
    -- Teammates take turns between the 2 demo friends. The chat is reused if it already exists,
    -- and only gets messages the first time, so a second run adds nothing.
    for i in 1 .. array_length(team, 1) loop
        v_partner := demo_friends[((i - 1) % array_length(demo_friends, 1)) + 1];
        continue when private.blocked_between(team[i], v_partner);

        select c.id into v_chat
        from public.conversations c
        where c.kind = 'direct'
          and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = team[i])
          and exists (select 1 from public.conversation_members where conversation_id = c.id and user_id = v_partner);
        if v_chat is null then
            insert into public.conversations (kind) values ('direct') returning id into v_chat;
            insert into public.conversation_members (conversation_id, user_id)
            values (v_chat, team[i]), (v_chat, v_partner);
            v_added_chats := v_added_chats + 1;
        end if;

        if not exists (select 1 from public.messages where conversation_id = v_chat) then
            insert into public.messages (conversation_id, sender_id, body, created_at) values
                (v_chat, v_partner, 'Hey! Are you coming to the soccer game?', now() - interval '3 hours'),
                (v_chat, team[i], 'Yes, I''ll be there. Need anything?', now() - interval '2 hours 50 minutes'),
                (v_chat, v_partner, 'Just bring a dark shirt. See you there!', now() - interval '2 hours 45 minutes');
        end if;
    end loop;

    raise notice 'Demo team done: % teammates; % game spots, % friendships and % direct chats added.',
        array_length(team, 1), v_added_players, v_added_friends, v_added_chats;
end;
$$;
