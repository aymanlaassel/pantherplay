// W8-49: on Edit game, Players can't go below the players already joined; Create game still goes to 2.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';

import CreateGameScreen from '@/app/game/create';
import EditGameScreen from '@/app/game/edit/[id]';
import { mockGames, resetMockGames } from '@/mock/games';
import { ME } from '@/mock/people';

jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: jest.fn(),
  useFocusEffect: (effect: () => void | (() => void)) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/games', () => require('@/mock/games-api'));
jest.mock('@/api/locations', () => require('@/mock/locations-api'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// The first render of a form screen loads a lot of modules; see create-game.test.tsx.
jest.setTimeout(15_000);

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60_000).toISOString();

// Mock game 1 has 10 spots. The signed-in user hosts it, and it hasn't started.
const hostGame1 = () => Object.assign(mockGames().find((g) => g.id === '1')!, { host: ME, startsAt: tomorrow() });

const players = () => screen.getByLabelText(/^Players needed: \d+$/);
const minus = () => screen.getByRole('button', { name: 'Decrease Players needed' });

// Presses minus until it's disabled (or 40 times, so a bug can't loop forever) and returns the count.
async function pressMinusUntilDisabled() {
  for (let i = 0; i < 40 && !minus().props.accessibilityState.disabled; i++) await fireEvent.press(minus());
  return players().props.accessibilityLabel;
}

const openEdit = async () => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: '1' });
  await render(<EditGameScreen />);
  await screen.findByText('Edit game');
};

beforeEach(() => {
  resetMockGames();
  jest.clearAllMocks();
});

test('on Edit game, Players stops at the players already joined', async () => {
  const game = hostGame1();
  const joined = game.players.filter((p) => p.status === 'joined').length;
  expect(joined).toBeGreaterThan(2);
  await openEdit();

  expect(await pressMinusUntilDisabled()).toBe(`Players needed: ${joined}`);
  expect(minus().props.accessibilityState.disabled).toBe(true);
});

test('on Edit game with only the host joined, Players still stops at 2', async () => {
  const game = hostGame1();
  Object.assign(game, { players: game.players.filter((p) => p.profile.id === ME.id) });
  await openEdit();

  expect(await pressMinusUntilDisabled()).toBe('Players needed: 2');
});

test('on Create game, Players goes down to 2', async () => {
  await render(<CreateGameScreen />);
  await screen.findByText('Create game');

  expect(await pressMinusUntilDisabled()).toBe('Players needed: 2');
});
