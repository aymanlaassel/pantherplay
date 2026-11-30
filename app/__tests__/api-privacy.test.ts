import { getDmPrivacy, setDmPrivacy } from '@/api/privacy';
import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/auth', () => ({ getUserId: jest.fn(async () => 'me') }));

const from = supabase.from as jest.Mock;

type Result = { data: unknown; error: { message: string } | null };
// A stand-in for one supabase.from() query: every call returns the query, and awaiting it gives `result`.
function queue(result: Result) {
  const query: Record<string, unknown> = {
    then: (onDone: (r: Result) => unknown, onFail: (e: unknown) => unknown) => Promise.resolve(result).then(onDone, onFail),
  };
  for (const name of ['select', 'update', 'eq', 'maybeSingle']) query[name] = jest.fn(() => query);
  from.mockReturnValueOnce(query);
  return query as Record<'select' | 'update' | 'eq' | 'maybeSingle', jest.Mock>;
}

beforeEach(() => from.mockReset());

describe('getDmPrivacy', () => {
  test('reads dm_privacy from my own profile', async () => {
    const query = queue({ data: { dm_privacy: 'friends' }, error: null });
    await expect(getDmPrivacy()).resolves.toBe('friends');
    expect(from).toHaveBeenCalledWith('profiles');
    expect(query.select).toHaveBeenCalledWith('dm_privacy');
    expect(query.eq).toHaveBeenCalledWith('id', 'me');
  });

  test('a database error is thrown', async () => {
    queue({ data: null, error: { message: 'offline' } });
    await expect(getDmPrivacy()).rejects.toThrow('offline');
  });

  test('nobody signed in is an error', async () => {
    jest.mocked(getUserId).mockResolvedValueOnce(null);
    await expect(getDmPrivacy()).rejects.toThrow('Not signed in');
  });
});

describe('setDmPrivacy', () => {
  test('updates only my own row', async () => {
    const query = queue({ data: null, error: null });
    await setDmPrivacy('everyone');
    expect(query.update).toHaveBeenCalledWith({ dm_privacy: 'everyone' });
    expect(query.eq).toHaveBeenCalledWith('id', 'me');
  });

  test('a database error is thrown', async () => {
    queue({ data: null, error: { message: 'offline' } });
    await expect(setDmPrivacy('friends')).rejects.toThrow('offline');
  });
});
