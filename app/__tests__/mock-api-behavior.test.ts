// W8-50: the games and notifications mocks treat `now` like the real functions do.
import { endsAt } from '@/lib/format-time';
import { getGames } from '@/mock/games-api';
import { mockGames, resetMockGames } from '@/mock/games';
import { getNotifications } from '@/mock/notifications-api';
import { MOCK_NOTIFICATIONS, resetMockNotifications } from '@/mock/notifications';

jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));

beforeEach(() => {
  resetMockGames();
  resetMockNotifications();
});

describe('mock getGames', () => {
  test('by default lists every game of today that is still listable, at any hour', async () => {
    const listable = mockGames().filter((g) => g.location.campus === 'MMC' && g.status !== 'cancelled' && g.status !== 'completed');
    expect((await getGames('MMC')).map((g) => g.id).sort()).toEqual(listable.map((g) => g.id).sort());
  });

  test('with its own now, leaves out games that have ended, like the real one', async () => {
    const games = await getGames('MMC');
    const first = games[0];
    const justAfterItEnds = new Date(new Date(endsAt(first.startsAt, first.durationMinutes)).getTime() + 1);
    const later = await getGames('MMC', justAfterItEnds);
    expect(later.map((g) => g.id)).not.toContain(first.id);
    // A game still being played is listed, as the real getGames does.
    const playing = await getGames('MMC', new Date(new Date(first.startsAt).getTime() + 60_000));
    expect(playing.map((g) => g.id)).toContain(first.id);
  });
});

describe('mock getNotifications', () => {
  test('by default shows the labels the mock notifications were written with', async () => {
    expect((await getNotifications()).map((n) => n.time)).toEqual(MOCK_NOTIFICATIONS.map((n) => n.time));
  });

  test('with its own now, only the time labels move: nothing is filtered or changed', async () => {
    const shown = await getNotifications();
    const anHourLater = await getNotifications(new Date(new Date('2030-01-01T12:00:00Z').getTime() + 60 * 60_000));
    expect(anHourLater).toHaveLength(MOCK_NOTIFICATIONS.length);
    expect(anHourLater.map(({ time: _time, ...rest }) => rest)).toEqual(shown.map(({ time: _time, ...rest }) => rest));
    // "12m" becomes "1h", "40m" becomes "1h", "1h" becomes "2h".
    expect(anHourLater.slice(0, 3).map((n) => n.time)).toEqual(['1h', '1h', '2h']);
  });
});
