begin;

alter table public.profiles
  add column username text collate "C",
  add constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,20}$'),
  add constraint profiles_username_key unique (username);

comment on column public.profiles.username is
  'Player-chosen public handle. Null until claimed; stored lowercase and unique.';

create function private.enforce_profile_username()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.username := lower(new.username collate "C");
  if new.username is null then
    if tg_op = 'UPDATE' and old.username is not null then
      raise check_violation using message = 'A username cannot be removed';
    end if;
    if new.onboarding_completed_at is not null then
      raise check_violation using message = 'Choose a username before completing onboarding';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function private.enforce_profile_username() from public, anon, authenticated;

-- Existing profiles can keep a null username until they choose one. Ordinary
-- profile edits do not force already-onboarded legacy rows to write a username.
create trigger enforce_profile_username
before insert or update of username, onboarding_completed_at on public.profiles
for each row execute function private.enforce_profile_username();

create function public.find_player_by_username(p_username text)
returns table (id uuid, username text, display_name text, avatar_url text)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url
  from public.profiles p
  where p.username = lower(regexp_replace(btrim(p_username), '^@', '') collate "C")
    and p.id <> (select auth.uid())
    and exists (
      select 1 from public.profiles me
      where me.id = (select auth.uid()) and me.username is not null
    )
$$;

revoke execute on function public.find_player_by_username(text) from public, anon;
grant execute on function public.find_player_by_username(text) to authenticated;

commit;
