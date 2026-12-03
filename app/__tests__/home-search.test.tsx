// W8-41: Discover's search box and day chips filter the games, and combine with the filter modal.
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { getGames } from '@/api/games';
import type { Game, GameRecord } from '@/api/types';
import DiscoverScreen from '@/app/(tabs)/index';
import { applyFilters, EMPTY_FILTERS } from '@/features/home/filters';
import { applySearchAndDay, DAYS, dayStart, matchesSearch, startsOnDay } from '@/features/home/search-and-day';
import { mockGames } from '@/mock/games';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/games', () => ({ ...jest.requireActual('@/mock/games-api'), getGames: jest.fn() }));
jest.mock('@/api/notifications', () => require('@/mock/notifications-api'));
jest.mock('@/api/profile', () => require('@/mock/profile-api'));

// Screens get Games (counted), the mock set is GameRecords.
const toGame = (record: GameRecord): Game => ({
  ...record,
  spotsFilled: record.players.length,
  myStatus: null,
  waitlistPosition: null,
  isHost: false,
  hostGamesCount: 1,
});
const ALL = mockGames().map(toGame);
const byId = (id: string) => ALL.find((g) => g.id === id)!;

// 7 pm on the day `offset` days from now, in the device timezone.
const at7pm = (offset: number) => {
  const date = dayStart(offset);
  date.setHours(19);
  return date.toISOString();
};

describe('search', () => {
  test('matches the sport, ignoring case', () => {
    expect(matchesSearch(byId('2'), 'BASKET')).toBe(true);
    expect(matchesSearch(byId('2'), 'soccer')).toBe(false);
  });

  test('matches the spot name', () => {
    expect(matchesSearch(byId('2'), 'rec center')).toBe(true);
  });

  test('matches the host name', () => {
    expect(matchesSearch(byId('2'), 'maya')).toBe(true);
    expect(matchesSearch(byId('2'), 'jordan')).toBe(false);
  });

  test('empty or blank text matches every game', () => {
    expect(ALL.every((g) => matchesSearch(g, '') && matchesSearch(g, '   '))).toBe(true);
  });

  test('extra spaces around the text are ignored', () => {
    expect(matchesSearch(byId('2'), '  Maya  ')).toBe(true);
  });
});

describe('day', () => {
  const tomorrow = { ...byId('1'), id: 'tomorrow', startsAt: at7pm(1) };

  test('a game counts on the day it starts, in the device timezone', () => {
    expect(startsOnDay(byId('1'), 0)).toBe(true);
    expect(startsOnDay(tomorrow, 0)).toBe(false);
    expect(startsOnDay(tomorrow, 1)).toBe(true);
  });

  test('midnight belongs to the new day', () => {
    const midnight = { ...tomorrow, startsAt: dayStart(1).toISOString() };
    expect(startsOnDay(midnight, 0)).toBe(false);
    expect(startsOnDay(midnight, 1)).toBe(true);
  });
});

describe('the 47 games on one day', () => {
  const crowded = ALL.filter((g) => g.id.startsWith('day-'));

  test('all 47 show on Today and none on tomorrow', () => {
    expect(crowded).toHaveLength(47);
    expect(applySearchAndDay(crowded, '', 0)).toHaveLength(47);
    expect(applySearchAndDay(crowded, '', 1)).toHaveLength(0);
  });

  test('search narrows them to one sport', () => {
    const volleyball = applySearchAndDay(crowded, 'volleyball', 0);
    expect(volleyball.length).toBeGreaterThan(0);
    expect(volleyball.length).toBeLessThan(47);
    expect(volleyball.every((g) => g.sport.code === 'volleyball')).toBe(true);
  });

  test('search, day and the filter modal combine', () => {
    const inModal = applyFilters(crowded, { ...EMPTY_FILTERS, time: 'morning' });
    const result = applySearchAndDay(inModal, 'basketball', 0);
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((g) => g.sport.code === 'basketball' && new Date(g.startsAt).getHours() < 12)).toBe(true);
    expect(applySearchAndDay(inModal, 'basketball', 1)).toHaveLength(0);
  });
});

describe('on the Discover screen', () => {
  // One soccer game today (Alex R., Panther Field), one basketball game today (Maya T.,
  // Rec Center Courts) and one volleyball game tomorrow (Jordan P.).
  const GAMES = [byId('1'), byId('2'), { ...byId('3'), id: 'tomorrow', startsAt: at7pm(1) }];
  beforeEach(() => jest.mocked(getGames).mockResolvedValue(GAMES));

  test('typing filters the list, ignoring case', async () => {
    await render(<DiscoverScreen />);
    await screen.findByText('Hosted by Maya T.');
    expect(screen.getByText('Hosted by Alex R.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Search games'), 'MAYA');
    expect(screen.getByText('Hosted by Maya T.')).toBeTruthy();
    expect(screen.queryByText('Hosted by Alex R.')).toBeNull();
  });

  test('picking a day shows only that day\'s games', async () => {
    await render(<DiscoverScreen />);
    await screen.findByText('Hosted by Maya T.');
    expect(screen.queryByText('Hosted by Jordan P.')).toBeNull();

    const [tomorrow] = screen.getAllByText(/^[A-Za-z]{3} \d{1,2}$/);
    await fireEvent.press(tomorrow);
    expect(screen.getByText('Hosted by Jordan P.')).toBeTruthy();
    expect(screen.queryByText('Hosted by Maya T.')).toBeNull();
  });

  test('a search with no match says so', async () => {
    await render(<DiscoverScreen />);
    await screen.findByText('Hosted by Maya T.');
    await fireEvent.changeText(screen.getByLabelText('Search games'), 'cricket');
    expect(screen.getByText('No games match your search on this day.')).toBeTruthy();
  });

  test('a day with no games says so', async () => {
    await render(<DiscoverScreen />);
    await screen.findByText('Hosted by Maya T.');
    const days = screen.getAllByText(/^[A-Za-z]{3} \d{1,2}$/);
    await fireEvent.press(days[days.length - 1]);  // 14 days out: no games
    expect(screen.getByText('No games on this day. Be the first to post one.')).toBeTruthy();
  });

  test('a game posted as far ahead as allowed has a chip', async () => {
    jest.mocked(getGames).mockResolvedValue([{ ...byId('3'), id: 'far', startsAt: at7pm(DAYS - 1) }]);
    await render(<DiscoverScreen />);
    const days = screen.getAllByText(/^[A-Za-z]{3} \d{1,2}$/);
    expect(days).toHaveLength(14);
    await fireEvent.press(days[days.length - 1]);
    expect(await screen.findByText('Hosted by Jordan P.')).toBeTruthy();
  });

  test('the filter modal counts only the games the search and day leave', async () => {
    await render(<DiscoverScreen />);
    await screen.findByText('Hosted by Maya T.');
    await fireEvent.changeText(screen.getByLabelText('Search games'), 'maya');
    await fireEvent.press(screen.getByRole('button', { name: /filter/i }));
    expect(screen.getByText('Show 1 game')).toBeTruthy();
  });

  test('a picked day stays the same date when midnight passes', async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 2, 23, 50), doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    try {
      jest.mocked(getGames).mockResolvedValue([
        { ...byId('1'), id: 'thu', startsAt: new Date(2026, 11, 3, 19).toISOString() },
        { ...byId('2'), id: 'fri', startsAt: new Date(2026, 11, 4, 19).toISOString() },
      ]);
      await render(<DiscoverScreen />);
      await fireEvent.press(screen.getAllByText(/^[A-Za-z]{3} \d{1,2}$/)[1]);  // Fri 4
      expect(screen.getByText('Hosted by Maya T.')).toBeTruthy();

      await act(async () => { jest.advanceTimersByTime(15 * 60_000); });
      expect(screen.getByText('Hosted by Maya T.')).toBeTruthy();
      expect(screen.queryByText('Hosted by Alex R.')).toBeNull();
      // Friday is now the first chip after Today.
      expect(screen.getAllByText(/^[A-Za-z]{3} \d{1,2}$/)[0]).toHaveTextContent(/ 4$/);
    } finally {
      jest.useRealTimers();
    }
  });
});
