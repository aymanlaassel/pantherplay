// getChatPartner (W8-57): the other member of a direct chat, for the header's photo and name.
import { getChatPartner } from '@/api/chat-partner';
import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }));

function mockQuery(data: unknown, error: { message: string } | null = null) {
  const query = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    neq: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockReturnThis(),
    overrideTypes: jest.fn().mockResolvedValue({ data, error }),
  };
  jest.mocked(supabase.from).mockReturnValueOnce(query as unknown as ReturnType<typeof supabase.from>);
  return query;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getUserId).mockResolvedValue('me');
});

test("reads the other member's profile of that chat", async () => {
  const query = mockQuery({ profile: { id: 'ana', display_name: 'Ana Martins', avatar_url: 'https://x/ana.jpg', campus: 'MMC' } });
  await expect(getChatPartner('c1')).resolves.toEqual({ id: 'ana', fullName: 'Ana Martins', avatarUrl: 'https://x/ana.jpg', campus: 'MMC' });
  expect(supabase.from).toHaveBeenCalledWith('conversation_members');
  expect(query.eq).toHaveBeenCalledWith('conversation_id', 'c1');
  expect(query.neq).toHaveBeenCalledWith('user_id', 'me');
});

test('a profile the database hides (blocked) comes back as null', async () => {
  mockQuery({ profile: null });
  await expect(getChatPartner('c1')).resolves.toBeNull();
});

test('no other member comes back as null', async () => {
  mockQuery(null);
  await expect(getChatPartner('c1')).resolves.toBeNull();
});

test('throws on a database error, and when signed out', async () => {
  mockQuery(null, { message: 'boom' });
  await expect(getChatPartner('c1')).rejects.toThrow('boom');
  jest.mocked(getUserId).mockResolvedValue(null);
  await expect(getChatPartner('c1')).rejects.toThrow('Not signed in');
});
