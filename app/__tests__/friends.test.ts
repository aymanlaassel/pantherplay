import { getFriends, getFriendship, respondToFriendRequest, sendFriendRequest } from '@/api/friends';
import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getUserId).mockResolvedValue('me');
});

function mockTable(data: unknown, error: { message: string } | null = null) {
  const query = {
    select: jest.fn().mockReturnThis(),
    or: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    range: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockReturnThis(),
    overrideTypes: jest.fn().mockResolvedValue({ data, error }),
  };
  jest.mocked(supabase.from).mockReturnValueOnce(query as unknown as ReturnType<typeof supabase.from>);
  return query;
}

const alex = { id: 'alex', display_name: 'Alex', avatar_url: null, campus: null };
const maya = { id: 'maya', display_name: 'Maya', avatar_url: null, campus: null };
const dan = { id: 'dan', display_name: 'Dan', avatar_url: null, campus: null };

test('lists accepted friends in both directions and only incoming requests with visible profiles', async () => {
  const query = mockTable([
    { requester_id: 'me', addressee_id: 'maya', status: 'accepted', addressee: maya },
    { requester_id: 'alex', addressee_id: 'me', status: 'accepted', requester: alex },
    { requester_id: 'dan', addressee_id: 'me', status: 'pending', requester: dan },
    { requester_id: 'me', addressee_id: 'alex', status: 'pending', addressee: alex },
    { requester_id: 'hidden', addressee_id: 'me', status: 'pending', requester: null },
  ]);
  const result = await getFriends();
  expect(result.friends.map(({ id }) => id)).toEqual(['alex', 'maya']);
  expect(result.incoming.map(({ id }) => id)).toEqual(['dan']);
  expect(query.or).toHaveBeenCalledWith('and(status.eq.accepted,requester_id.eq.me),addressee_id.eq.me');
});

test('handles empty and failed reads', async () => {
  mockTable([]);
  await expect(getFriends()).resolves.toEqual({ friends: [], incoming: [] });
  mockTable(null, { message: 'Offline' });
  await expect(getFriends()).rejects.toThrow('Offline');
});

test('gets the relationship in either direction', async () => {
  const query = mockTable({ requester_id: 'me', addressee_id: 'alex', status: 'pending' });
  await expect(getFriendship('alex')).resolves.toBe('outgoing');
  expect(query.or).toHaveBeenCalledWith('and(requester_id.eq.me,addressee_id.eq.alex),and(requester_id.eq.alex,addressee_id.eq.me)');
  mockTable({ requester_id: 'alex', addressee_id: 'me', status: 'pending' });
  await expect(getFriendship('alex')).resolves.toBe('incoming');
  mockTable({ requester_id: 'alex', addressee_id: 'me', status: 'accepted' });
  await expect(getFriendship('alex')).resolves.toBe('friends');
  mockTable(null);
  await expect(getFriendship('alex')).resolves.toBeNull();
});

test('uses only the RPC to send and rejects self-requests before any database call', async () => {
  await expect(sendFriendRequest('me')).rejects.toThrow('yourself');
  expect(supabase.rpc).not.toHaveBeenCalled();
  jest.mocked(supabase.rpc).mockResolvedValueOnce({ error: null } as Awaited<ReturnType<typeof supabase.rpc>>);
  await expect(sendFriendRequest('alex')).resolves.toBeUndefined();
  expect(supabase.rpc).toHaveBeenCalledWith('send_friend_request', { p_addressee_id: 'alex' });
  expect(supabase.from).not.toHaveBeenCalled();
});

function mockRespond(rows: unknown[]) {
  const query = { eq: jest.fn(), select: jest.fn(() => Promise.resolve({ data: rows, error: null })) };
  query.eq.mockReturnValue(query);
  const table = { update: jest.fn(() => query), delete: jest.fn(() => query) };
  jest.mocked(supabase.from).mockReturnValueOnce(table as unknown as ReturnType<typeof supabase.from>);
  return { query, table };
}

test.each(['accept', 'decline'] as const)('%s scopes the action to the signed-in recipient and pending rows', async (response) => {
  const { query, table } = mockRespond([{ requester_id: 'alex' }]);
  await expect(respondToFriendRequest('alex', response)).resolves.toBe(true);
  expect(query.eq.mock.calls).toEqual([['requester_id', 'alex'], ['addressee_id', 'me'], ['status', 'pending']]);
  if (response === 'accept') expect(table.update).toHaveBeenCalledWith({ status: 'accepted' });
  else expect(table.delete).toHaveBeenCalledTimes(1);
});

test.each(['accept', 'decline'] as const)('%s reports a request that no longer exists', async (response) => {
  // PostgREST returns success even when no pending row matches, so an empty result means it was withdrawn.
  mockRespond([]);
  await expect(respondToFriendRequest('alex', response)).resolves.toBe(false);
});
