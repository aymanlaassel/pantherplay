import { getConversations, getMessages, markRead, openDirectConversation, sendMessage, subscribeToMessages } from '@/api/chat';
import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: jest.fn(), from: jest.fn(), channel: jest.fn(), removeChannel: jest.fn() },
}));
jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }));

const older = '2026-11-29T12:00:00Z';
const readAt = '2026-11-30T12:00:00.123450+00:00';
const newer = '2026-11-30T12:00:00.123451+00:00';

const baseRow = {
  kind: 'direct',
  created_at: older,
  game: null,
  members: [
    { user_id: 'me', last_read_at: readAt, profile: { display_name: 'Me' } },
    { user_id: 'other', last_read_at: older, profile: { display_name: 'Alex' } },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getUserId).mockResolvedValue('me');
});

function mockList(data: unknown, error: { message: string } | null = null) {
  const query = {
    select: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    overrideTypes: jest.fn().mockResolvedValue({ data, error }),
  };
  jest.mocked(supabase.from).mockReturnValueOnce(query as unknown as ReturnType<typeof supabase.from>);
  return query;
}

test('maps direct and game chats, sorts by activity and uses creation time for empty chats', async () => {
  const query = mockList([
    { ...baseRow, id: 'old', last: [{ body: 'Old', created_at: older }] },
    { ...baseRow, id: 'empty', created_at: newer, last: [] },
    { ...baseRow, id: 'direct', last: [{ body: 'At the read marker', created_at: readAt }] },
    {
      ...baseRow,
      id: 'a-game',
      kind: 'game',
      game: { sport: { name: 'Basketball' }, location: { name: 'MMC' } },
      last: [{ body: 'New', created_at: newer }],
    },
  ]);

  const conversations = await getConversations();
  expect(conversations.map(({ id, title, unread }) => ({ id, title, unread }))).toEqual([
    { id: 'a-game', title: 'Basketball at MMC', unread: true },
    { id: 'empty', title: 'Alex', unread: false },
    { id: 'direct', title: 'Alex', unread: false },
    { id: 'old', title: 'Alex', unread: false },
  ]);
  expect(conversations[0].lastMessage).toEqual({ body: 'New', createdAt: newer });
  expect(conversations[1].lastMessage).toBeNull();
  expect(query.order).toHaveBeenCalledWith('created_at', { referencedTable: 'last', ascending: false });
  expect(query.limit).toHaveBeenCalledWith(1, { referencedTable: 'last' });
});

test('returns an empty inbox and propagates query errors', async () => {
  mockList([]);
  await expect(getConversations()).resolves.toEqual([]);
  mockList(null, { message: 'Offline' });
  await expect(getConversations()).rejects.toThrow('Offline');
});

test('marks only the current member read through the last displayed timestamp, without moving backward', async () => {
  const query = {
    update: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    lt: jest.fn().mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: 'Offline' } }),
  };
  jest.mocked(supabase.from).mockReturnValue(query as unknown as ReturnType<typeof supabase.from>);

  await markRead('a-game', newer);
  expect(supabase.from).toHaveBeenCalledWith('conversation_members');
  expect(query.update).toHaveBeenCalledWith({ last_read_at: newer });
  expect(query.eq).toHaveBeenCalledWith('conversation_id', 'a-game');
  expect(query.eq).toHaveBeenCalledWith('user_id', 'me');
  expect(query.lt).toHaveBeenCalledWith('last_read_at', newer);
  await expect(markRead('a-game', newer)).rejects.toThrow('Offline');
});

const messageRow = { id: 'message', sender_id: 'me', body: 'Hello', created_at: newer, sender: null };

test('rejects blank and overlong messages before contacting Supabase', async () => {
  await expect(sendMessage('chat', '  ')).rejects.toThrow('Enter a message');
  await expect(sendMessage('chat', '🏀'.repeat(1001))).rejects.toThrow('1000 characters');
  expect(supabase.from).not.toHaveBeenCalled();
});

test('uses the database insert contract and returns the saved message', async () => {
  const query = {
    insert: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    single: jest.fn().mockReturnThis(),
    retry: jest.fn().mockReturnThis(),
    overrideTypes: jest.fn().mockResolvedValue({ data: messageRow, error: null }),
  };
  jest.mocked(supabase.from).mockReturnValueOnce(query as unknown as ReturnType<typeof supabase.from>);
  const body = '🏀'.repeat(1000);
  await expect(sendMessage('chat', body)).resolves.toEqual({
    id: messageRow.id, senderId: 'me', sender: null, body: messageRow.body, createdAt: newer,
  });
  expect(supabase.from).toHaveBeenCalledWith('messages');
  expect(query.insert).toHaveBeenCalledWith({ conversation_id: 'chat', body });
  expect(query.retry).toHaveBeenCalledWith(false);
});

test('loads history in chronological order across the timestamp and ID cursor', async () => {
  const firstPage = Array.from({ length: 100 }, (_, index) => ({ ...messageRow, id: String(100 - index).padStart(3, '0') }));
  const query = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    or: jest.fn().mockReturnThis(),
    overrideTypes: jest.fn().mockResolvedValueOnce({ data: firstPage, error: null })
      .mockResolvedValueOnce({ data: [{ ...messageRow, id: '000', created_at: readAt }], error: null }),
  };
  jest.mocked(supabase.from).mockReturnValue(query as unknown as ReturnType<typeof supabase.from>);
  const messages = await getMessages('chat');
  expect(messages).toHaveLength(101);
  expect(messages[0].id).toBe('000');
  expect(messages[100].id).toBe('100');
  expect(query.eq).toHaveBeenCalledWith('conversation_id', 'chat');
  expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
  expect(query.order).toHaveBeenCalledWith('id', { ascending: false });
  expect(query.or).toHaveBeenCalledWith(`created_at.lt.${newer},and(created_at.eq.${newer},id.lt.001)`);
});

test('listens for inserts scoped to the conversation and removes the channel', () => {
  const channel = { on: jest.fn().mockReturnThis(), subscribe: jest.fn().mockReturnThis() };
  jest.mocked(supabase.channel).mockReturnValueOnce(channel as unknown as ReturnType<typeof supabase.channel>);
  const inserted = jest.fn();
  const connection = jest.fn();
  const stop = subscribeToMessages('chat', inserted, connection);
  expect(channel.on).toHaveBeenCalledWith('postgres_changes', {
    event: 'INSERT', schema: 'public', table: 'messages', filter: 'conversation_id=eq.chat',
  }, expect.any(Function));
  channel.subscribe.mock.calls[0][0]('SUBSCRIBED');
  channel.on.mock.calls[0][2]({ new: { id: 'message' } });
  channel.subscribe.mock.calls[0][0]('TIMED_OUT');
  expect(inserted).toHaveBeenCalledWith('message');
  expect(connection.mock.calls).toEqual([[true], [false]]);
  stop();
  expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
});

test('opens a direct chat using the authorized RPC and hides internal failure details', async () => {
  jest.mocked(supabase.rpc).mockResolvedValueOnce({ data: 'chat-id', error: null } as Awaited<ReturnType<typeof supabase.rpc>>)
    .mockResolvedValueOnce({ data: null, error: { message: 'Player not found' } } as Awaited<ReturnType<typeof supabase.rpc>>);
  await expect(openDirectConversation('friend-id')).resolves.toBe('chat-id');
  expect(supabase.rpc).toHaveBeenCalledWith('open_direct_conversation', { p_user_id: 'friend-id' });
  await expect(openDirectConversation('friend-id')).rejects.toThrow('Couldn’t open this chat.');
});
