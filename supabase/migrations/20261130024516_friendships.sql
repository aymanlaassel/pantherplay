-- W8-02: friend requests and friends. One row per pair: pending until the other person accepts.
-- Declining a request or removing a friend deletes the row. Needs W8-01's blocks table.

create type public.friendship_status as enum ('pending', 'accepted');

-- requester_id fills itself in with the signed-in user; responded_at is set when the request is accepted.
create table public.friendships (
    requester_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
    addressee_id uuid not null references public.profiles (id) on delete cascade,
    status public.friendship_status not null default 'pending',
    created_at timestamptz not null default now(),
    responded_at timestamptz,
    primary key (requester_id, addressee_id),
    constraint friendships_not_yourself check (requester_id <> addressee_id)
);
comment on table public.friendships is 'Friend requests (pending) and friends (accepted). One row per pair of people.';

-- One row per pair, whichever way round: if Ana asked Ben, Ben can't also ask Ana.
-- least/greatest put the two ids in the same order for both directions.
create unique index friendships_one_per_pair
    on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
-- The primary key finds requests I sent; this finds requests sent to me.
create index on public.friendships (addressee_id);

-- WHO MAY DO WHAT: logged-out users get nothing. Column grants limit what a request can say:
-- sending names only who it's to (it always starts pending), and accepting only changes the status.
alter table public.friendships enable row level security;
revoke all on public.friendships from anon, authenticated;
grant select, delete on public.friendships to authenticated;
grant insert (requester_id, addressee_id) on public.friendships to authenticated;
grant update (status) on public.friendships to authenticated;

create policy "Both people can see their friendship"
    on public.friendships for select to authenticated
    using (auth.uid() in (requester_id, addressee_id));
comment on policy "Both people can see their friendship" on public.friendships is 'Nobody can see other people''s friendships.';

-- is_blocked_with is W8-01's helper: true if the two of you blocked each other, either way.
create policy "Users can send requests, except to or from someone blocked"
    on public.friendships for insert to authenticated
    with check (auth.uid() = requester_id and not private.is_blocked_with(addressee_id));
comment on policy "Users can send requests, except to or from someone blocked" on public.friendships is
    'Blocks sending a request as someone else, or between people who blocked each other.';

create policy "Only the addressee can accept"
    on public.friendships for update to authenticated
    using (auth.uid() = addressee_id)
    with check (auth.uid() = addressee_id and status = 'accepted');
comment on policy "Only the addressee can accept" on public.friendships is
    'The person who sent the request can''t accept it, and an accepted friendship can''t go back to pending.';

create policy "Either person can decline or remove"
    on public.friendships for delete to authenticated
    using (auth.uid() in (requester_id, addressee_id));
comment on policy "Either person can decline or remove" on public.friendships is
    'Declining a request, cancelling your own, or removing a friend.';

-- ACCEPTED AT: the database stamps the time, so the app can't send a made-up one.
create function public.set_friendship_responded_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.status is distinct from old.status then
        new.responded_at := now();
    end if;
    return new;
end;
$$;
comment on function public.set_friendship_responded_at is 'Stamps responded_at when a friend request is accepted.';
revoke execute on function public.set_friendship_responded_at from public, anon, authenticated;

create trigger set_responded_at
    before update on public.friendships
    for each row execute function public.set_friendship_responded_at();

-- BLOCKING ENDS A FRIENDSHIP: blocking someone deletes any request or friendship between the two.
-- Runs as the blocker, who is one of the two people, so RLS lets them delete it.
create function public.end_friendship_on_block()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    delete from public.friendships
    where (requester_id = new.blocker_id and addressee_id = new.blocked_id)
       or (requester_id = new.blocked_id and addressee_id = new.blocker_id);
    return new;
end;
$$;
comment on function public.end_friendship_on_block is 'Deletes any friend request or friendship between two people when one blocks the other.';
revoke execute on function public.end_friendship_on_block from public, anon, authenticated;

create trigger end_friendship
    after insert on public.blocks
    for each row execute function public.end_friendship_on_block();
