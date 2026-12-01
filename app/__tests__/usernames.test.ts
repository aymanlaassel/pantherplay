import { findPlayerByUsername, normalizeUsername, saveUsername } from '@/api/usernames';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/auth', () => ({ getUserId: jest.fn(async () => 'me') }));

beforeEach(() => jest.clearAllMocks());

test.each(['ab', 'a'.repeat(21), 'ab-c', 'ab c', 'abé', '@alex', 'ABC%'])('rejects invalid registration %s', async (value) => {
  expect(normalizeUsername(value)).toBeNull();
  await expect(saveUsername(value)).rejects.toThrow('3–20');
  expect(supabase.from).not.toHaveBeenCalled();
});

test('canonicalizes valid handles and accepts a single @ for search', () => {
  expect(normalizeUsername('  A9_Z  ')).toBe('a9_z');
  expect(normalizeUsername(' @A9_Z ', true)).toBe('a9_z');
  expect(normalizeUsername('@@A9_Z', true)).toBeNull();
});

test('saves the canonical username to the signed-in profile and reports unique collisions', async () => {
  const query = {
    update: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    single: jest.fn().mockReturnThis(),
    overrideTypes: jest.fn().mockResolvedValueOnce({ data: { username: 'alex' }, error: null })
      .mockResolvedValueOnce({ error: { code: '23505' } }),
  };
  jest.mocked(supabase.from).mockReturnValue(query as unknown as ReturnType<typeof supabase.from>);
  await expect(saveUsername('ALEx')).resolves.toBe('alex');
  expect(query.update).toHaveBeenCalledWith({ username: 'alex' });
  expect(query.eq).toHaveBeenCalledWith('id', 'me');
  await expect(saveUsername('alex')).rejects.toThrow('already taken');
});

test('searches through the exact-match RPC and treats an invisible profile as no result', async () => {
  const query = { maybeSingle: jest.fn().mockReturnThis(), overrideTypes: jest.fn().mockResolvedValue({ data: null, error: null }) };
  jest.mocked(supabase.rpc).mockReturnValueOnce(query as unknown as ReturnType<typeof supabase.rpc>);
  await expect(findPlayerByUsername('  @AlEx ')).resolves.toBeNull();
  expect(supabase.rpc).toHaveBeenCalledWith('find_player_by_username', { p_username: 'alex' });
  await expect(findPlayerByUsername('al%')).resolves.toBeNull();
  expect(supabase.rpc).toHaveBeenCalledTimes(1);
});
