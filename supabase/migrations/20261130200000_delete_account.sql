begin;

create function public.delete_account(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_game_id uuid;
    v_locked_games uuid[];
    v_vacated_games uuid[];
begin
    -- Serialize requests for the same user and prevent new host or player references
    -- to their profile while we decide which games survive.
    perform 1 from auth.users where id = p_user_id for update;
    if not found then
        raise exception 'Account does not exist';
    end if;
    perform 1 from public.profiles where id = p_user_id for update;

    -- The database-only test stack can omit the Storage service and its relations.
    if pg_catalog.to_regclass('storage.objects') is not null then
        if exists (
            select 1 from storage.objects
            where owner_id = p_user_id::text
        ) then
            raise exception 'Account owns Storage objects';
        end if;
    end if;

    -- Join and leave take this same row lock before changing a game's roster.
    select array_agg(locked.id) into v_locked_games
    from (
        select g.id
        from public.games g
        where g.host_id = p_user_id
            or exists (
                select 1 from public.game_players p
                where p.game_id = g.id and p.user_id = p_user_id
            )
        order by g.id
        for update of g
    ) locked;

    delete from public.games g
    where g.id = any(v_locked_games) and g.host_id = p_user_id
        and not exists (
            select 1 from public.game_players p
            where p.game_id = g.id and p.user_id <> p_user_id and p.status = 'joined'
        );

    select array_agg(p.game_id) into v_vacated_games
    from public.game_players p
    where p.game_id = any(v_locked_games) and p.user_id = p_user_id and p.status = 'joined';

    -- Cascades remove the profile and memberships and clear surviving games' host_id.
    delete from auth.users where id = p_user_id;

    foreach v_game_id in array coalesce(v_vacated_games, array[]::uuid[]) loop
        perform private.promote_from_waitlist(v_game_id);
    end loop;
end;
$$;

revoke execute on function public.delete_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_account(uuid) to service_role;

commit;
