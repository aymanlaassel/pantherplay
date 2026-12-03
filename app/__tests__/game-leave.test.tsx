import { useLocalSearchParams } from 'expo-router';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import * as api from '@/api/games';
import GameDetailScreen from '@/app/game/[id]';
import { mockGames, resetMockGames } from '@/mock/games';
import { ME, me } from '@/mock/people';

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

// Game 1 hosted by the signed-in user, who is in it as create_game would put them.
const hostGame1 = () => {
  const game = mockGames().find((g) => g.id === '1')!;
  game.host = ME;
  game.players.push(me('joined'));
};

beforeEach(() => resetMockGames());
afterEach(() => jest.restoreAllMocks());

describe('Leave asks first', () => {
  // Game 2 is one I already joined.
  test('tapping Leave game shows a confirmation and does not leave yet', async () => {
    jest.spyOn(api, 'leaveGame');
    await open('2');
    await fireEvent.press(screen.getByRole('button', { name: 'Leave game' }));
    expect(screen.getByText('Leave this game?')).toBeTruthy();
    expect(api.leaveGame).not.toHaveBeenCalled();
  });

  test('Cancel in the sheet keeps me in the game', async () => {
    jest.spyOn(api, 'leaveGame');
    await open('2');
    await fireEvent.press(screen.getByRole('button', { name: 'Leave game' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Leave this game?')).toBeNull();
    expect(api.leaveGame).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Leave game' })).toBeTruthy();
  });

  test('tapping outside the sheet keeps me in the game', async () => {
    jest.spyOn(api, 'leaveGame');
    await open('2');
    await fireEvent.press(screen.getByRole('button', { name: 'Leave game' }));
    await fireEvent.press(screen.getByLabelText('Close leave confirmation'));
    expect(screen.queryByText('Leave this game?')).toBeNull();
    expect(api.leaveGame).not.toHaveBeenCalled();
  });

  test('confirming leaves the game and brings Join back', async () => {
    jest.spyOn(api, 'leaveGame');
    await open('2');
    await fireEvent.press(screen.getByRole('button', { name: 'Leave game' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(api.leaveGame).toHaveBeenCalledWith('2');
    expect(screen.queryByText('Leave this game?')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Join game' })).toBeTruthy();
  });

  test('a failed leave shows a message and keeps me in the game', async () => {
    jest.spyOn(api, 'leaveGame').mockRejectedValueOnce(new Error('offline'));
    await open('2');
    await fireEvent.press(screen.getByRole('button', { name: 'Leave game' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(await screen.findByText("That didn't work. Try again.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Leave game' })).toBeTruthy();
  });

  test('Leave game is disabled while leaving, so it cannot be sent twice', async () => {
    jest.spyOn(api, 'leaveGame').mockReturnValueOnce(new Promise(() => {}));
    await open('2');
    await fireEvent.press(screen.getByRole('button', { name: 'Leave game' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(screen.getByRole('button', { name: 'Leave game', disabled: true })).toBeTruthy();
  });
});

describe("the host's button", () => {
  test('the host sees Cancel game, never Leave game', async () => {
    hostGame1();
    await open('1');
    expect(screen.getByRole('button', { name: 'Cancel game' })).toBeTruthy();
    expect(screen.queryByText('Leave game')).toBeNull();
  });

  test('Cancel game asks first, then cancels the game', async () => {
    hostGame1();
    const alert = jest.spyOn(Alert, 'alert');
    jest.spyOn(api, 'cancelGame');
    await open('1');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel game' }));
    expect(alert).toHaveBeenCalledWith('Cancel this game?', expect.any(String), expect.any(Array));
    expect(api.cancelGame).not.toHaveBeenCalled();
    await act(async () => alert.mock.calls[0][2]!.find((b) => b.text === 'Cancel game')!.onPress?.());
    expect(api.cancelGame).toHaveBeenCalledWith('1');
    expect(await screen.findByRole('button', { name: 'Game cancelled', disabled: true })).toBeTruthy();
  });

  test('choosing Keep game does not cancel', async () => {
    hostGame1();
    const alert = jest.spyOn(Alert, 'alert');
    jest.spyOn(api, 'cancelGame');
    await open('1');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel game' }));
    await act(async () => alert.mock.calls[0][2]!.find((b) => b.text === 'Keep game')!.onPress?.());
    expect(api.cancelGame).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cancel game' })).toBeTruthy();
  });

  test('Cancel game is disabled while cancelling, so it cannot be sent twice', async () => {
    hostGame1();
    const alert = jest.spyOn(Alert, 'alert');
    jest.spyOn(api, 'cancelGame').mockReturnValueOnce(new Promise(() => {}));
    await open('1');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel game' }));
    // Not awaiting the press itself: the cancel never finishes.
    await act(async () => {
      alert.mock.calls[0][2]!.find((b) => b.text === 'Cancel game')!.onPress?.();
    });
    expect(screen.getByRole('button', { name: 'Cancel game', disabled: true })).toBeTruthy();
  });
});
