-- W8-32: the host can't leave their own game. A host who left would leave the game open with
-- nobody in charge, so they cancel it instead (cancel_game). Same as the block_and_chat_rules
-- version of leave_game, plus the host check after the lock.
create or replace function public.leave_game(p_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_host uuid;
    v_current public.player_status;
begin
    if v_user is null then
        raise exception 'Not signed in';
    end if;

    -- Same lock as join_game, so a leave and a join can't count spots at the same time.
    select host_id into v_host from public.games where id = p_game_id for update;
    if not found then
        raise exception 'Game not found';
    end if;

    if v_host = v_user then
        raise exception 'The host can''t leave their own game. Cancel it instead.';
    end if;

    select status into v_current
    from public.game_players
    where game_id = p_game_id and user_id = v_user;
    if v_current is null or v_current = 'left' then
        return;  -- not in the game: nothing to do
    end if;

    update public.game_players
    set status = 'left'
    where game_id = p_game_id and user_id = v_user;

    -- Promote only if a spot really opened.
    if v_current = 'joined' then
        perform private.promote_from_waitlist(p_game_id);
    end if;
end;
$$;
comment on function public.leave_game is 'Marks the signed-in user as left and promotes the earliest waitlisted player into the open spot. The host can''t leave; they cancel the game instead.';
