import { router, useLocalSearchParams } from 'expo-router';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import * as api from '@/api/games';
import GameDetailScreen from '@/app/game/[id]';
import EditGameScreen from '@/app/game/edit/[id]';
import { saveErrorText } from '@/features/create-game/post-error';
import { mockGames, resetMockGames } from '@/mock/games';
import { crowd, ME } from '@/mock/people';

jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
// Screens are in view while mounted, like the plain useEffect mock, but a test can also blur them and
// bring them back into view, as leaving for Edit game and coming back does.
type MockFocusEffect = () => void | (() => void);
const mockFocusedEffects = new Set<{ blur: () => void; focus: () => void }>();
const blurScreens = () => act(async () => mockFocusedEffects.forEach((e) => e.blur()));
const focusScreens = () => act(async () => mockFocusedEffects.forEach((e) => e.focus()));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(),
  useFocusEffect: (effect: MockFocusEffect) =>
    require('react').useEffect(() => {
      let cleanup = effect();
      const entry = {
        blur: () => {
          cleanup?.();
          cleanup = undefined;
        },
        focus: () => {
          cleanup = effect();
        },
      };
      mockFocusedEffects.add(entry);
      return () => {
        mockFocusedEffects.delete(entry);
        cleanup?.();
      };
    }, [effect]),
}));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/games', () => require('@/mock/games-api'));
jest.mock('@/api/locations', () => require('@/mock/locations-api'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60_000).toISOString();

// Game 1 (soccer at Panther Field, 10 players, 7 joined), hosted by the signed-in user and not started.
const hostGame1 = () => Object.assign(mockGames().find((g) => g.id === '1')!, { host: ME, startsAt: tomorrow() });

const openDetail = async () => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: '1' });
  await render(<GameDetailScreen />);
};

const openEdit = async () => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: '1' });
  await render(<EditGameScreen />);
  await screen.findByText('Edit game');
};

beforeEach(() => {
  resetMockGames();
  jest.clearAllMocks();
});
afterEach(() => jest.restoreAllMocks());

describe('the Edit game entry', () => {
  test('the host sees Edit game in host options, and it opens the edit screen', async () => {
    hostGame1();
    await openDetail();
    await fireEvent.press(await screen.findByLabelText('More'));
    await fireEvent.press(screen.getByRole('button', { name: 'Edit game' }));
    expect(router.push).toHaveBeenCalledWith('/game/edit/1');
    expect(screen.queryByText('Host options')).toBeNull();
  });

  test('a player who is not the host does not see Edit game', async () => {
    mockGames().find((g) => g.id === '1')!.startsAt = tomorrow();
    await openDetail();
    await fireEvent.press(await screen.findByLabelText('More'));
    expect(screen.queryByText('Edit game')).toBeNull();
  });

  test('the host of a game that has started does not see Edit game', async () => {
    hostGame1().startsAt = new Date(Date.now() - 60_000).toISOString();
    await openDetail();
    await fireEvent.press(await screen.findByLabelText('More'));
    expect(screen.getByText('Host options')).toBeTruthy();
    expect(screen.queryByText('Edit game')).toBeNull();
  });
});

describe('the edit screen', () => {
  test('opens filled in with the current game, with the sport shown but not changeable', async () => {
    hostGame1();
    await openEdit();
    expect(screen.getByText('Soccer')).toBeTruthy();
    expect(screen.getByText("The sport can't be changed.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Basketball' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Panther Field', selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'MMC', selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1 hr', selected: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Beginner', selected: true })).toBeTruthy();
    expect(screen.getByLabelText('Players needed: 10')).toBeTruthy();
    expect(screen.getByLabelText('Notes').props.value).toBe('Bring a white and a dark shirt. We split teams on arrival.');
  });

  test('Save changes sends the changes, goes back, and Game detail shows them', async () => {
    const record = hostGame1();
    jest.spyOn(api, 'updateGame');
    await openEdit();
    await fireEvent.press(screen.getByRole('button', { name: 'Advanced' }));
    await fireEvent.press(screen.getByLabelText('Increase Players needed'));
    await fireEvent.changeText(screen.getByLabelText('Notes'), 'Bring water');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(api.updateGame).toHaveBeenCalledWith('1', {
      locationId: 'loc-field',
      startsAt: record.startsAt,
      durationMinutes: 60,
      maxPlayers: 11,
      skillLevel: 'advanced',
      notes: 'Bring water',
    });
    expect(router.back).toHaveBeenCalled();

    await screen.unmount();
    await openDetail();
    expect(await screen.findByText('Advanced - Free')).toBeTruthy();
    expect(screen.getByText('7 of 11 spots filled')).toBeTruthy();
    expect(screen.getByText('Bring water')).toBeTruthy();
  });

  test('Save changes with the time untouched sends back the exact start time, so players are not told it changed', async () => {
    // Postgres keeps microseconds, a JS Date only milliseconds.
    const startsAt = tomorrow().replace(/\.(\d{3})Z$/, '.$1456+00:00');
    hostGame1().startsAt = startsAt;
    jest.spyOn(api, 'updateGame');
    await openEdit();
    await fireEvent.changeText(screen.getByLabelText('Notes'), 'Bring water');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(api.updateGame).toHaveBeenCalledWith('1', expect.objectContaining({ startsAt, notes: 'Bring water' }));
  });

  test('Game detail left open behind Edit game shows the new details when it is back in view', async () => {
    const record = hostGame1();
    await openDetail();
    expect(await screen.findByText('Beginner - Free')).toBeTruthy();

    await blurScreens();
    // Changed straight in the mock data: no Realtime players event, only coming back into view reloads.
    Object.assign(record, { skillLevel: 'advanced', maxPlayers: 11, notes: 'Bring water' });
    expect(screen.getByText('Beginner - Free')).toBeTruthy();

    await focusScreens();
    expect(await screen.findByText('Advanced - Free')).toBeTruthy();
    expect(screen.getByText('7 of 11 spots filled')).toBeTruthy();
    expect(screen.getByText('Bring water')).toBeTruthy();
  });

  test('a database error shows as a message and keeps the form', async () => {
    Object.assign(hostGame1(), { maxPlayers: 4, players: crowd(3) });
    // The stepper can't go below the joined players (W8-49), so this is the database refusing because
    // someone joined while the host was editing.
    jest.spyOn(api, 'updateGame').mockRejectedValue(new Error("Max players can't be below the 4 players already joined"));
    await openEdit();
    await fireEvent.press(screen.getByLabelText('Decrease Players needed'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText("Max players can't be below the 4 players already joined.")).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Players needed: 3')).toBeTruthy();
  });

  test('Save changes is disabled while saving, so a second tap does nothing', async () => {
    hostGame1();
    let finish = () => {};
    jest.spyOn(api, 'updateGame').mockReturnValue(new Promise<void>((done) => { finish = done; }));
    await openEdit();
    // Not awaited: the press only settles once the save does.
    const saving = fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('button', { name: 'Save changes', disabled: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(api.updateGame).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await saving;
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  test('Close does nothing while saving, and leaving another way does not go back twice', async () => {
    hostGame1();
    let finish = () => {};
    jest.spyOn(api, 'updateGame').mockReturnValue(new Promise<void>((done) => { finish = done; }));
    await openEdit();
    const saving = fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('button', { name: 'Save changes', disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(router.back).not.toHaveBeenCalled();

    await screen.unmount();  // Android's back button
    await act(async () => finish());
    await saving;
    expect(router.back).not.toHaveBeenCalled();
  });

  test('a player who is not the host gets a message instead of the form', async () => {
    mockGames().find((g) => g.id === '1')!.startsAt = tomorrow();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: '1' });
    await render(<EditGameScreen />);
    expect(await screen.findByText('Only the host can edit this game.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  test('a game that failed to load shows an error with Try again', async () => {
    hostGame1();
    jest.spyOn(api, 'getGame').mockRejectedValueOnce(new Error('offline'));
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: '1' });
    await render(<EditGameScreen />);
    expect(await screen.findByText("Couldn't load this game.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Edit game')).toBeTruthy();
  });

  test('Close asks before throwing away changes, and leaves straight away without any', async () => {
    hostGame1();
    const alert = jest.spyOn(Alert, 'alert');
    await openEdit();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(alert).not.toHaveBeenCalled();
    expect(router.back).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Advanced' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(alert).toHaveBeenCalledWith('Discard your changes?', 'Your changes will be lost.', expect.any(Array));
    await act(async () => alert.mock.calls[0][2]!.find((b) => b.text === 'Discard')!.onPress?.());
    expect(router.back).toHaveBeenCalledTimes(2);
  });
});

describe('save errors', () => {
  test('update_game messages are shown as they are, spot clashes like Create, anything else as a retry', () => {
    expect(saveErrorText(new Error('Game has already started'))).toBe('Game has already started.');
    expect(saveErrorText(new Error('That spot is already booked then'))).toBe('That spot is already booked then. Pick another time or place.');
    expect(saveErrorText(new Error('offline'))).toBe("Couldn't save your changes. Try again.");
  });
});
