import { router, useLocalSearchParams } from 'expo-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, Share } from 'react-native';

import { getGame } from '@/api/games';
import GameDetailScreen from '@/app/game/[id]';
import { BADGE_STATUS_LABEL } from '@/components/badge-status';
import { MAX_SEGMENTS, SpotsBar } from '@/components/spots-bar';
import { ACTION_LABEL } from '@/features/game-detail/action-bar';
import { gameState } from '@/lib/game-state';
import { mockGames, resetMockGames } from '@/mock/games';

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

beforeEach(() => {
  resetMockGames();
  (router.back as jest.Mock).mockClear();
  (router.replace as jest.Mock).mockClear();
});

test('shows the game from the Figma frame', async () => {
  await open('1');
  expect(screen.getByText('Soccer')).toBeTruthy();
  expect(screen.getByText('Hosted by Alex R.')).toBeTruthy();
  const hosted = mockGames().filter((g) => g.host.id === mockGames()[0].host.id && g.status !== 'cancelled').length;
  expect(screen.getByText(`Hosted ${hosted} games`)).toBeTruthy();
  expect(screen.getByText(/^Today, 7:00\sPM - 8:00\sPM$/)).toBeTruthy();
  expect(screen.getByText('7 of 10 spots filled')).toBeTruthy();
  expect(screen.getByText('+2 more')).toBeTruthy();
  expect(screen.getByText('From the host')).toBeTruthy();
  expect(screen.getByText('Cancellation')).toBeTruthy();
});

test('a game on another day shows its date, not Today', async () => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(18, 0, 0, 0);
  const game = mockGames().find((g) => g.id === '1')!;
  game.startsAt = tomorrow.toISOString();
  await open('1');
  const day = tomorrow.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  expect(screen.getByText(new RegExp(`^${day}, 6:00\\sPM - 7:00\\sPM$`))).toBeTruthy();
  expect(screen.queryByText(/^Today,/)).toBeNull();
});

test.each(['1', '2', '3', 'full', 'cancelled', 'soon', 'long-text'])('game %s shows the button and badge for its state', async (id) => {
  const state = gameState((await getGame(id))!);
  await open(id);
  expect(screen.getByText(ACTION_LABEL[state])).toBeTruthy();
  if (state === 'open') return;
  expect(screen.getByText(BADGE_STATUS_LABEL[state])).toBeTruthy();
});

test('the mock games cover every state', async () => {
  const games = await Promise.all(mockGames().map((game) => getGame(game.id)));
  const states = new Set(games.map((game) => gameState(game!)));
  expect(states).toEqual(new Set(['open', 'confirmed', 'almost-full', 'starting-soon', 'full', 'joined', 'cancelled']));
});

test('a very long host name and place name still render', async () => {
  await open('long-text');
  expect(screen.getByText(/^Hosted by Bartholomew/)).toBeTruthy();
  expect(screen.getByLabelText(/^The Very Long Named/)).toBeTruthy();
});

test('an unknown game shows a not found message', async () => {
  await open('nope');
  expect(screen.getByText('Game not found')).toBeTruthy();
  expect(await getGame('nope')).toBeNull();
});

test('Back goes back, or home when there is nothing to go back to', async () => {
  await open('1');
  await fireEvent.press(screen.getByLabelText('Back'));
  expect(router.back).toHaveBeenCalled();

  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  await fireEvent.press(screen.getByLabelText('Back'));
  expect(router.replace).toHaveBeenCalledWith('/');
});

describe('spots bar', () => {
  test('draws one segment per spot with the right number filled', async () => {
    await render(<SpotsBar filled={3} max={10} />);
    expect(screen.getByRole('progressbar').props.children).toHaveLength(10);
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ min: 0, max: 10, now: 3 });
  });

  test('uses a plain bar when the max is too large to draw', async () => {
    await render(<SpotsBar filled={12} max={MAX_SEGMENTS + 20} />);
    expect(screen.getByText(`12 of ${MAX_SEGMENTS + 20} spots filled`)).toBeTruthy();
    expect(screen.getByRole('progressbar').props.children).toHaveLength(2);
  });
});

test('a host with one game reads "Hosted 1 game"', async () => {
  await open('2');
  expect(screen.getByText('Hosted by Maya T.')).toBeTruthy();
  expect(screen.getByText('Hosted 1 game')).toBeTruthy();
});

describe('header buttons', () => {
  let share: jest.SpyInstance;
  beforeEach(() => {
    share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  });
  afterEach(() => jest.restoreAllMocks());

  // Walks up from a button to the screen root. A button inside the ScrollView would scroll away with the page.
  const insideScrollView = (element: ReturnType<typeof screen.getByText>) => {
    let node = element.parent;
    while (node) {
      if (node.type === 'RCTScrollView') return true;
      node = node.parent;
    }
    return false;
  };

  test('Back, More and Share float above the page instead of scrolling with it', async () => {
    await open('2');
    for (const label of ['Back', 'More', 'Share']) expect(insideScrollView(screen.getByLabelText(label))).toBe(false);
    // The page content itself is still in the ScrollView, so the check above can tell the two apart.
    expect(insideScrollView(screen.getByText('Cancellation'))).toBe(true);
  });

  test("Share opens the share sheet with the game's sport, time, spot and an app link", async () => {
    await open('1');
    await fireEvent.press(screen.getByLabelText('Share'));
    expect(share).toHaveBeenCalledTimes(1);
    const { message } = share.mock.calls[0][0];
    const day = new Date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    expect(message).toMatch(new RegExp(`^Soccer on PantherPlay\\n${day}, 7:00\\sPM - 8:00\\sPM\\n.+ - (MMC|BBC)\\npantherplay://game/1$`));
    expect(message).not.toContain('Today');
    const game = mockGames().find((g) => g.id === '1')!;
    expect(message).toContain(`${game.location.name} - ${game.location.campus}`);
  });

  test('a share sheet that fails to open shows a message instead of crashing', async () => {
    share.mockRejectedValueOnce(new Error('no share sheet'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await open('1');
    await fireEvent.press(screen.getByLabelText('Share'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith("Couldn't open sharing", 'Please try again.'));
    expect(screen.getByText('Soccer')).toBeTruthy();
  });

  test('closing the share sheet without sharing shows nothing', async () => {
    share.mockResolvedValueOnce({ action: 'dismissedAction', activityType: undefined });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await open('1');
    await fireEvent.press(screen.getByLabelText('Share'));
    expect(share).toHaveBeenCalledTimes(1);
    expect(alert).not.toHaveBeenCalled();
  });
});
