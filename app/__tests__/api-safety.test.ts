import type { ProfileRow } from '@/api/rows';
import { blockUser, getBlockedUsers, report, unblockUser } from '@/api/safety';
import { supabase } from '@/lib/supabase';

const from = supabase.from as jest.Mock;

type Result = { data: unknown; error: { message: string; code?: string } | null };
// A stand-in for one supabase.from() query: every call returns the query, and awaiting it gives `result`.
function queue(result: Result) {
  const query: Record<string, unknown> = {
    then: (onDone: (r: Result) => unknown, onFail: (e: unknown) => unknown) => Promise.resolve(result).then(onDone, onFail),
  };
  for (const name of ['select', 'order', 'insert', 'delete', 'eq']) query[name] = jest.fn(() => query);
  from.mockReturnValueOnce(query);
  return query as Record<'select' | 'order' | 'insert' | 'delete' | 'eq', jest.Mock>;
}

const ok = (data: unknown = null): Result => ({ data, error: null });
const failed = (message: string, code?: string): Result => ({ data: null, error: { message, code } });
const profile = (id: string, name: string): ProfileRow => ({ id, display_name: name, avatar_url: null, campus: 'MMC' });

beforeEach(() => from.mockReset());

describe('getBlockedUsers', () => {
  test('reads my blocks with each blocked profile, most recent first', async () => {
    const query = queue(ok([{ blocked: profile('p2', 'Maya Thompson') }, { blocked: profile('p3', 'Sam Okafor') }]));
    const players = await getBlockedUsers();
    expect(from).toHaveBeenCalledWith('blocks');
    expect(query.select.mock.calls[0][0]).toContain('profiles!blocked_id');
    expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(players).toEqual([
      { id: 'p2', fullName: 'Maya Thompson', avatarUrl: null, campus: 'MMC' },
      { id: 'p3', fullName: 'Sam Okafor', avatarUrl: null, campus: 'MMC' },
    ]);
  });

  test('a database error is thrown', async () => {
    queue(failed('offline'));
    await expect(getBlockedUsers()).rejects.toThrow('offline');
  });
});

describe('blockUser', () => {
  test('sends only who to block; the database fills in me', async () => {
    const query = queue(ok());
    await blockUser('p2');
    expect(query.insert).toHaveBeenCalledWith({ blocked_id: 'p2' });
  });

  test('blocking someone already blocked is not an error', async () => {
    queue(failed('duplicate key value violates unique constraint "blocks_pkey"', '23505'));
    await expect(blockUser('p2')).resolves.toBeUndefined();
  });

  test('any other error is thrown', async () => {
    queue(failed('new row violates check constraint "blocks_not_yourself"', '23514'));
    await expect(blockUser('me')).rejects.toThrow('blocks_not_yourself');
  });
});

describe('unblockUser', () => {
  test('deletes my block of that player', async () => {
    const query = queue(ok());
    await unblockUser('p2');
    expect(from).toHaveBeenCalledWith('blocks');
    expect(query.delete).toHaveBeenCalled();
    expect(query.eq).toHaveBeenCalledWith('blocked_id', 'p2');
  });

  test('a database error is thrown', async () => {
    queue(failed('offline'));
    await expect(unblockUser('p2')).rejects.toThrow('offline');
  });
});

describe('report', () => {
  test('sends the target, reason and trimmed details', async () => {
    const query = queue(ok());
    await report('game', 'g1', 'spam', '  Not a real game  ');
    expect(from).toHaveBeenCalledWith('reports');
    expect(query.insert).toHaveBeenCalledWith({ target_type: 'game', target_id: 'g1', reason: 'spam', details: 'Not a real game' });
  });

  test('blank or missing details are sent as null', async () => {
    const blank = queue(ok());
    await report('user', 'p2', 'harassment', '   ');
    expect(blank.insert).toHaveBeenCalledWith(expect.objectContaining({ details: null }));
    const missing = queue(ok());
    await report('user', 'p2', 'harassment');
    expect(missing.insert).toHaveBeenCalledWith(expect.objectContaining({ details: null }));
  });

  test('details over 500 characters are refused before sending', async () => {
    await expect(report('user', 'p2', 'other', 'x'.repeat(501))).rejects.toThrow('limited to 500');
    expect(from).not.toHaveBeenCalled();
  });

  test('a database error is thrown', async () => {
    queue(failed('offline'));
    await expect(report('game', 'g1', 'spam')).rejects.toThrow('offline');
  });
});
