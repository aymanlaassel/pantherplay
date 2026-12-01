import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

import { HIDDEN_PLAYER_NAME, PROFILE_COLUMNS, toProfile, type ProfileRow } from './rows';
import type { Profile } from './types';

export type Conversation = {
  id: string;
  kind: 'direct' | 'game';
  title: string;
  createdAt: string;
  lastMessage: { body: string; createdAt: string } | null;
  unread: boolean;
};

export type ChatConversation = Pick<Conversation, 'id' | 'kind' | 'title'> & {
  userId: string;
  lastReadAt: string;
};

export type Message = {
  id: string;
  senderId: string;
  sender: Profile | null;
  body: string;
  createdAt: string;
};

type MessageRow = {
  id: string;
  sender_id: string;
  sender: ProfileRow | null;
  body: string;
  created_at: string;
};

type ConversationRow = {
  id: string;
  kind: Conversation['kind'];
  created_at: string;
  game: { sport: { name: string } | null; location: { name: string } | null } | null;
  members: { user_id: string; last_read_at: string; profile: { display_name: string } | null }[];
};

// PostgreSQL timestamps can include microseconds beyond Date.parse's millisecond precision.
export function compareTimestamps(left: string, right: string): number {
  const fraction = (value: string) => Number((value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0').slice(3));
  return Date.parse(left) - Date.parse(right) || fraction(left) - fraction(right);
}

const CONVERSATION_COLUMNS = `
  id, kind, created_at,
  game:games (sport:sports (name), location:locations (name)),
  members:conversation_members (user_id, last_read_at, profile:profiles (display_name))
`;

function conversationTitle(row: ConversationRow, me: string): string {
  if (row.kind === 'direct') {
    return row.members.find((member) => member.user_id !== me)?.profile?.display_name ?? HIDDEN_PLAYER_NAME;
  }
  const sport = row.game?.sport?.name ?? 'Game chat';
  const location = row.game?.location?.name;
  return location ? `${sport} at ${location}` : sport;
}

export async function getConversations(): Promise<Conversation[]> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');

  const { data, error } = await supabase
    .from('conversations')
    .select(`${CONVERSATION_COLUMNS}, last:messages (body, created_at)`)
    .order('created_at', { referencedTable: 'last', ascending: false })
    .order('id', { referencedTable: 'last', ascending: false })
    .limit(1, { referencedTable: 'last' })
    .overrideTypes<(ConversationRow & { last: { body: string; created_at: string }[] })[], { merge: false }>();
  if (error) throw new Error(error.message);

  return data.map((row): Conversation => {
    const last = row.last[0];
    const membership = row.members.find((member) => member.user_id === me);
    return {
      id: row.id,
      kind: row.kind,
      title: conversationTitle(row, me),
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
  checkError(error);
}

export const MESSAGE_MAX = 1000;
const PAGE_SIZE = 100;
const MESSAGE_COLUMNS = `id, sender_id, body, created_at, sender:profiles!sender_id (${PROFILE_COLUMNS})`;

export class ChatPermissionError extends Error {}

function checkError(error: { code: string; message: string } | null) {
  if (!error) return;
  if (error.code === '42501' || error.code === 'PGRST301' || error.code === 'PGRST303') {
    throw new ChatPermissionError(error.message);
  }
  throw new Error(error.message);
}

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    senderId: row.sender_id,
    sender: row.sender ? toProfile(row.sender) : null,
    body: row.body,
    createdAt: row.created_at,
  };
}

export function compareMessages(left: Message, right: Message): number {
  return compareTimestamps(left.createdAt, right.createdAt) || left.id.localeCompare(right.id);
}

export async function getConversation(id: string): Promise<ChatConversation | null> {
  const me = await getUserId();
  if (!me) return null;
  const { data, error } = await supabase
    .from('conversations')
    .select(CONVERSATION_COLUMNS)
    .eq('id', id)
    .maybeSingle()
    .overrideTypes<ConversationRow, { merge: false }>();
  checkError(error);
  const membership = data?.members.find((member) => member.user_id === me);
  return data && membership
    ? { id: data.id, kind: data.kind, title: conversationTitle(data, me), userId: me, lastReadAt: membership.last_read_at }
    : null;
}

// Walk backwards from the newest row with a composite cursor, so inserts at the
// head of the chat cannot shift page boundaries. Return rows oldest first.
export async function getMessages(conversationId: string): Promise<Message[]> {
  const rows: MessageRow[] = [];
  let cursor: MessageRow | undefined;
  while (true) {
    let query = supabase.from('messages')
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(PAGE_SIZE);
    if (cursor) {
      query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
    }
    const { data, error } = await query.overrideTypes<MessageRow[], { merge: false }>();
    checkError(error);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows.reverse().map(toMessage);
    cursor = page[page.length - 1];
  }
}

export async function getMessage(conversationId: string, id: string): Promise<Message | null> {
  const { data, error } = await supabase.from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId)
    .eq('id', id)
    .maybeSingle()
    .overrideTypes<MessageRow, { merge: false }>();
  checkError(error);
  return data ? toMessage(data) : null;
}

export async function sendMessage(conversationId: string, body: string): Promise<Message> {
  if ([...body].length > MESSAGE_MAX) throw new Error(`Messages are limited to ${MESSAGE_MAX} characters`);
  if (!body.trim()) throw new Error('Enter a message');
  const { data, error } = await supabase.from('messages')
    .insert({ conversation_id: conversationId, body: body.trim() })
    .select(MESSAGE_COLUMNS)
    .single()
    .retry(false)
    .overrideTypes<MessageRow, { merge: false }>();
  checkError(error);
  if (!data) throw new Error('The server did not confirm the message');
  return toMessage(data);
}

let channelSequence = 0;

export function subscribeToMessages(
  conversationId: string,
  onInsert: (id: string) => void,
  onConnectionChange: (connected: boolean) => void,
): () => void {
  const channel = supabase.channel(`chat:${conversationId}:${++channelSequence}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'messages',
      filter: `conversation_id=eq.${conversationId}`,
    }, ({ new: row }) => onInsert(row.id as string))
    .subscribe((status) => onConnectionChange(status === 'SUBSCRIBED'));
  return () => { void supabase.removeChannel(channel); };
}

// The database checks blocks and DM privacy and serializes creation for the pair.
export async function openDirectConversation(playerId: string): Promise<string> {
  const { data, error } = await supabase.rpc('open_direct_conversation', { p_user_id: playerId });
  if (error || typeof data !== 'string') throw new Error('Couldn’t open this chat.');
  return data;
}
