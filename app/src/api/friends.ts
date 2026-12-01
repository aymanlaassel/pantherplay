import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

import { PROFILE_COLUMNS, toProfile, type ProfileRow } from './rows';
import type { Profile } from './types';

export type FriendsList = { friends: Profile[]; incoming: Profile[] };
export type Friendship = 'friends' | 'incoming' | 'outgoing' | null;

type FriendshipRow = {
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted';
};

type FriendshipWithProfiles = FriendshipRow & {
  requester: ProfileRow | null;
  addressee: ProfileRow | null;
};

const COLUMNS = 'requester_id, addressee_id, status';
const PAGE_SIZE = 100;

async function requireUserId(): Promise<string> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  return me;
}

export async function getFriends(): Promise<FriendsList> {
  const me = await requireUserId();
  const friends: Profile[] = [];
  const incoming: Profile[] = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase.from('friendships')
      .select(`
        ${COLUMNS},
        requester:profiles!requester_id (${PROFILE_COLUMNS}),
        addressee:profiles!addressee_id (${PROFILE_COLUMNS})
      `)
      .or(`and(status.eq.accepted,requester_id.eq.${me}),addressee_id.eq.${me}`)
      .order('requester_id')
      .order('addressee_id')
      .range(offset, offset + PAGE_SIZE - 1)
      .overrideTypes<FriendshipWithProfiles[], { merge: false }>();
    if (error) throw new Error(error.message);

    for (const row of data) {
      const peer = row.requester_id === me ? row.addressee : row.requester;
      if (!peer) continue;
      if (row.status === 'accepted') friends.push(toProfile(peer));
      else if (row.addressee_id === me) incoming.push(toProfile(peer));
    }
    if (data.length < PAGE_SIZE) break;
  }

  const byName = (a: Profile, b: Profile) => a.fullName.localeCompare(b.fullName) || a.id.localeCompare(b.id);
  return { friends: friends.sort(byName), incoming: incoming.sort(byName) };
}

export async function getFriendship(playerId: string): Promise<Friendship> {
  const me = await requireUserId();
  if (playerId === me) return null;

  const { data, error } = await supabase.from('friendships')
    .select(COLUMNS)
    .or(`and(requester_id.eq.${me},addressee_id.eq.${playerId}),and(requester_id.eq.${playerId},addressee_id.eq.${me})`)
    .maybeSingle()
    .overrideTypes<FriendshipRow, { merge: false }>();
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (data.status === 'accepted') return 'friends';
  return data.requester_id === me ? 'outgoing' : 'incoming';
}

export async function sendFriendRequest(playerId: string): Promise<void> {
  const me = await requireUserId();
  if (playerId === me) throw new Error('You cannot send yourself a friend request');
  const { error } = await supabase.rpc('send_friend_request', { p_addressee_id: playerId });
  if (error) throw new Error(error.message);
}

// Returns false when the request no longer exists (withdrawn, or already answered elsewhere).
export async function respondToFriendRequest(requesterId: string, response: 'accept' | 'decline'): Promise<boolean> {
  const me = await requireUserId();
  const table = supabase.from('friendships');
  const action = response === 'accept' ? table.update({ status: 'accepted' }) : table.delete();
  const { data, error } = await action
    .eq('requester_id', requesterId)
    .eq('addressee_id', me)
    .eq('status', 'pending')
    .select('requester_id');
  if (error) throw new Error(error.message);
  return data.length > 0;
}
