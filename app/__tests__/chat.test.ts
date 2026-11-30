import { getConversations, markRead } from '@/api/chat';
import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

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
