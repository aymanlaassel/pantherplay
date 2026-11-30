import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

import { HIDDEN_PLAYER_NAME } from './rows';

export type Conversation = {
  id: string;
  kind: 'direct' | 'game';
  title: string;
  createdAt: string;
  lastMessage: { body: string; createdAt: string } | null;
  unread: boolean;
};

type ConversationRow = {
  id: string;
  kind: Conversation['kind'];
  created_at: string;
  game: { sport: { name: string } | null; location: { name: string } | null } | null;
  members: { user_id: string; last_read_at: string; profile: { display_name: string } | null }[];
  last: { body: string; created_at: string }[];
};

// PostgreSQL timestamps can include microseconds beyond Date.parse's millisecond precision.
function compareTimestamps(left: string, right: string): number {
  const fraction = (value: string) => Number((value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0').slice(3));
  return Date.parse(left) - Date.parse(right) || fraction(left) - fraction(right);
}

export async function getConversations(): Promise<Conversation[]> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');

  const { data, error } = await supabase
    .from('conversations')
    .select(`
      id, kind, created_at,
      game:games (sport:sports (name), location:locations (name)),
      members:conversation_members (user_id, last_read_at, profile:profiles (display_name)),
      last:messages (body, created_at)
    `)
    .order('created_at', { referencedTable: 'last', ascending: false })
    .order('id', { referencedTable: 'last', ascending: false })
    .limit(1, { referencedTable: 'last' })
    .overrideTypes<ConversationRow[], { merge: false }>();
  if (error) throw new Error(error.message);

  return data.map((row): Conversation => {
    const last = row.last[0];
    const membership = row.members.find((member) => member.user_id === me);
    const peer = row.members.find((member) => member.user_id !== me);
    const sport = row.game?.sport?.name ?? 'Game chat';
    const location = row.game?.location?.name;
    return {
      id: row.id,
      kind: row.kind,
      title: row.kind === 'game'
        ? (location ? `${sport} at ${location}` : sport)
        : (peer?.profile?.display_name ?? HIDDEN_PLAYER_NAME),
      createdAt: row.created_at,
      lastMessage: last ? { body: last.body, createdAt: last.created_at } : null,
      unread: Boolean(last && membership && compareTimestamps(last.created_at, membership.last_read_at) > 0),
    };
  }).sort((left, right) => (
    compareTimestamps(right.lastMessage?.createdAt ?? right.createdAt, left.lastMessage?.createdAt ?? left.createdAt)
    || left.id.localeCompare(right.id)
  ));
}

// Call after displaying messages, with the timestamp of the newest message shown.
export async function markRead(conversationId: string, through: string): Promise<void> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');

  const { error } = await supabase
    .from('conversation_members')
    .update({ last_read_at: through })
    .eq('conversation_id', conversationId)
    .eq('user_id', me)
    .lt('last_read_at', through);
  if (error) throw new Error(error.message);
}
