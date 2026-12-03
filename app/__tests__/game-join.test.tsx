import { useLocalSearchParams } from 'expo-router';
import { fireEvent, render, screen } from '@testing-library/react-native';

import * as api from '@/api/games';
import GameDetailScreen from '@/app/game/[id]';
import { mockGames, resetMockGames } from '@/mock/games';
import { me } from '@/mock/people';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(),
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/games', () => require('@/mock/games-api'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const open = async (id: string) => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id });
  await render(<GameDetailScreen />);
};

// The mock games start at fixed times today (the confirmed one at 19:00). Pin the clock to noon,
// or between about 18:45 and 21:00 that game reads "starting soon" and these tests fail.
beforeAll(() => {
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  jest.useFakeTimers({ now: noon, advanceTimers: true });
});
afterAll(() => jest.useRealTimers());

beforeEach(() => resetMockGames());

describe('Join and Leave', () => {
  afterEach(() => jest.restoreAllMocks());

  test('shows the answer the database gave, not one the app worked out', async () => {
    // The database records the waitlist row too, as join_game would.
    jest.spyOn(api, 'joinGame').mockImplementationOnce(async () => {
      mockGames().find((g) => g.id === '1')!.players.push(me('waitlisted'));
      return 'waitlisted';
    });
    await open('1'); // has room, so only the answer can make it say Waitlisted
    await fireEvent.press(screen.getByText('Join game'));
    expect(api.joinGame).toHaveBeenCalledWith('1');
    expect(screen.getByText('Waitlisted')).toBeTruthy();
  });

  test('reopening a game I am waitlisted for still says Waitlisted', async () => {
    mockGames().find((g) => g.id === 'full')!.players.push(me('waitlisted'));
    await open('full');
    expect(screen.getByText('Waitlisted')).toBeTruthy();
    expect(screen.getByText('Leave game')).toBeTruthy();
  });

  test('a cancelled game I was in does not say Joined', async () => {
    mockGames().find((g) => g.id === 'cancelled')!.players.push(me('joined'));
    await open('cancelled');
    expect(screen.queryByText('Joined')).toBeNull();
  });

  test('joining a game with room shows Joined, then Leave', async () => {
    await open('1');
    expect(screen.queryByText('Joined')).toBeNull();
    await fireEvent.press(screen.getByText('Join game'));
    expect(screen.getAllByText('Joined').length).toBeGreaterThan(0);
    expect(screen.getByText('Leave game')).toBeTruthy();
    expect(screen.getByText('8 of 10 spots filled')).toBeTruthy();
  });

  test('joining a full game shows Waitlisted, and leaving brings Join back', async () => {
    await open('full');
    await fireEvent.press(screen.getByText('Join waitlist'));
    expect(screen.getByText('Waitlisted')).toBeTruthy();
    expect(screen.queryByText('Full')).toBeNull();
    expect(screen.getByText('Leave game')).toBeTruthy();

    await fireEvent.press(screen.getByText('Leave game'));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(screen.queryByText('Waitlisted')).toBeNull();
    expect(screen.getByText('Join waitlist')).toBeTruthy();
  });

  test('leaving a joined game brings Join back', async () => {
    await open('2');
    await fireEvent.press(screen.getByText('Leave game'));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(screen.getByText('Join game')).toBeTruthy();
    expect(screen.getByText('8 of 10 spots filled')).toBeTruthy();
  });

  test('a confirmed game shows the Confirmed badge and can still be joined', async () => {
    mockGames().find((g) => g.id === '1')!.status = 'confirmed';
    await open('1');
    expect(screen.getByText('Confirmed')).toBeTruthy();
    expect(screen.getByText('Join game')).toBeTruthy();
  });

  test('a cancelled game cannot be joined', async () => {
    await open('cancelled');
    expect(screen.getByRole('button', { name: 'Game cancelled', disabled: true })).toBeTruthy();
  });

  test('a failed join shows a message instead of crashing', async () => {
    jest.spyOn(api, 'joinGame').mockRejectedValueOnce(new Error('offline'));
    await open('1');
    await fireEvent.press(screen.getByText('Join game'));
    expect(screen.getByText("That didn't work. Try again.")).toBeTruthy();
    expect(screen.getByText('Join game')).toBeTruthy();
  });

  test('a join that worked but could not be reloaded keeps the game, not a failed join', async () => {
    await open('1');
    // Every reload fails: the one after Join and the live one Realtime starts.
    jest.spyOn(api, 'getGame').mockRejectedValue(new Error('offline'));
    await fireEvent.press(screen.getByText('Join game'));
    expect(screen.queryByText("Couldn't load this game.")).toBeNull();
    expect(screen.getByText('Soccer')).toBeTruthy();
    expect(screen.queryByText("That didn't work. Try again.")).toBeNull();
  });

  test('a failed load shows an error, and Try again loads the game', async () => {
    jest.spyOn(api, 'getGame').mockRejectedValueOnce(new Error('offline'));
    await open('1');
    expect(screen.getByText("Couldn't load this game.")).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(screen.getByText('Soccer')).toBeTruthy();
  });

  test('shows a spinner while the game loads', async () => {
    jest.spyOn(api, 'getGame').mockReturnValueOnce(new Promise(() => {}));
    await open('1');
    expect(screen.getByLabelText('Loading game')).toBeTruthy();
  });
});
