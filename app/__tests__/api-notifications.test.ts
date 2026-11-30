import { getNotifications, hasUnreadNotifications, markAllRead, savePushToken } from '@/api/notifications';
import { timeAgo, type NotificationRow } from '@/api/rows';
import { supabase } from '@/lib/supabase';

const from = supabase.from as jest.Mock;

type Result = { data: unknown; error: { message: string } | null };
type Method = 'select' | 'order' | 'is' | 'limit' | 'update' | 'upsert';
// A stand-in for one supabase.from() query: every call returns the query, and awaiting it gives `result`.
function queue(result: Result) {
  const query: Record<string, unknown> = {
    then: (onDone: (r: Result) => unknown, onFail: (e: unknown) => unknown) => Promise.resolve(result).then(onDone, onFail),
  };
  for (const name of ['select', 'order', 'is', 'limit', 'update', 'upsert']) query[name] = jest.fn(() => query);
  from.mockReturnValueOnce(query);
  return query as Record<Method, jest.Mock>;
}

const ok = (data: unknown = null): Result => ({ data, error: null });
const failed = (message: string): Result => ({ data: null, error: { message } });

const NOW = new Date('2026-12-01T18:00:00Z');
const row = (overrides: Partial<NotificationRow> = {}): NotificationRow => ({
  id: 'n1',
  type: 'player-joined',
  game_id: 'g1',
  title: 'Ben joined your game',
  body: '2 of 10 spots filled in Soccer.',
  read_at: null,
  created_at: '2026-12-01T17:48:00Z',
  actor: { display_name: 'Ben' },
  ...overrides,
});

beforeEach(() => from.mockReset());

describe('getNotifications', () => {
  test('reads notifications newest first, with the name of who it is about', async () => {
    const query = queue(ok([row()]));
    const list = await getNotifications(NOW);
    expect(from).toHaveBeenCalledWith('notifications');
    expect(query.select.mock.calls[0][0]).toContain('actor:profiles!actor_id (display_name)');
    expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(list).toEqual([
      {
        id: 'n1',
        type: 'player-joined',
        title: 'Ben joined your game',
        body: '2 of 10 spots filled in Soccer.',
        time: '12m',
        unread: true,
        person: 'Ben',
        gameId: 'g1',
      },
    ]);
  });

  test('a read row is not unread, and a row with no person or game leaves them out', async () => {
    queue(ok([row({ read_at: '2026-12-01T17:50:00Z', actor: null, game_id: null })]));
    const [n] = await getNotifications(NOW);
    expect(n.unread).toBe(false);
    expect(n.person).toBeUndefined();
    expect(n.gameId).toBeUndefined();
  });

  test('a database error is thrown, so the screen shows Try again', async () => {
    queue(failed('offline'));
    await expect(getNotifications(NOW)).rejects.toThrow('offline');
  });
});

describe('hasUnreadNotifications', () => {
  test('asks for one unread row', async () => {
    const query = queue(ok([{ id: 'n1' }]));
    expect(await hasUnreadNotifications()).toBe(true);
    expect(query.is).toHaveBeenCalledWith('read_at', null);
    expect(query.limit).toHaveBeenCalledWith(1);
  });

  test('no unread rows means no dot', async () => {
    queue(ok([]));
    expect(await hasUnreadNotifications()).toBe(false);
  });

  test('a database error is thrown', async () => {
    queue(failed('offline'));
    await expect(hasUnreadNotifications()).rejects.toThrow('offline');
  });
});

describe('markAllRead', () => {
  test('sets read_at on the unread rows only (the database limits it to your own)', async () => {
    const query = queue(ok());
    await markAllRead();
    expect(query.update).toHaveBeenCalledWith({ read_at: expect.any(String) });
    expect(query.is).toHaveBeenCalledWith('read_at', null);
  });

  test('a database error is thrown', async () => {
    queue(failed('offline'));
    await expect(markAllRead()).rejects.toThrow('offline');
  });
});

describe('savePushToken', () => {
  test('sends only the token and platform; saving again updates the same row', async () => {
    const query = queue(ok());
    await savePushToken('ExponentPushToken[abc]', 'ios');
    expect(from).toHaveBeenCalledWith('push_tokens');
    expect(query.upsert).toHaveBeenCalledWith(
      { token: 'ExponentPushToken[abc]', platform: 'ios' },
      { onConflict: 'user_id,token' },
    );
  });

  test('a database error is thrown', async () => {
    queue(failed('offline'));
    await expect(savePushToken('ExponentPushToken[abc]', 'android')).rejects.toThrow('offline');
  });
});

describe('timeAgo', () => {
  test.each([
    ['2026-12-01T17:59:40Z', 'now'],
    ['2026-12-01T17:48:00Z', '12m'],
    ['2026-12-01T15:00:00Z', '3h'],
    ['2026-11-29T18:00:00Z', '2d'],
    // A phone whose clock is a little behind the server's shouldn't show "-1m".
    ['2026-12-01T18:00:30Z', 'now'],
  ])('%s is "%s"', (createdAt, expected) => {
    expect(timeAgo(createdAt, NOW)).toBe(expected);
  });
});
