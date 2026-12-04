import { router } from 'expo-router';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import DiscoverScreen from '@/app/(tabs)/index';
import { TAB_BAR_HEIGHT } from '@/components/tab-bar';
import { greetingFor, HomeHeader } from '@/features/home/home-header';
import { mockGames, resetMockGames } from '@/mock/games';

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]) }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/games', () => require('@/mock/games-api'));
jest.mock('@/api/profile', () => require('@/mock/profile-api'));

// The three games these tests were written against.
const GAMES = mockGames().filter((game) => ['1', '2', '3'].includes(game.id));
beforeEach(() => resetMockGames(GAMES));

beforeEach(() => (router.push as jest.Mock).mockClear());

test('shows the greeting', async () => {
  await render(<DiscoverScreen />);
  expect(screen.getByText(/^Good (morning|afternoon|evening),$/)).toBeTruthy();
  expect(screen.getByText('Pat')).toBeTruthy();  // the mock profile's first name (W8-56)
  expect(screen.getAllByText('Join game')).toHaveLength(1);
  expect(screen.getByText('View game')).toBeTruthy();
});

test('a card opens that game', async () => {
  await render(<DiscoverScreen />);
  await fireEvent.press(screen.getByText(GAMES[1].sport.name));
  expect(router.push).toHaveBeenCalledWith(`/game/${GAMES[1].id}`);
});

test('the campus toggle starts on MMC and switches to that campus\'s games', async () => {
  const titles = (campus: string) => GAMES.filter((game) => game.location.campus === campus).map((game) => game.sport.name);
  await render(<DiscoverScreen />);
  expect(screen.getByRole('button', { name: 'MMC', selected: true })).toBeTruthy();
  for (const title of titles('MMC')) expect(screen.getByText(title)).toBeTruthy();
  for (const title of titles('BBC')) expect(screen.queryByText(title)).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'BBC' }));
  expect(screen.getByRole('button', { name: 'BBC', selected: true })).toBeTruthy();
  for (const title of titles('BBC')) expect(screen.getByText(title)).toBeTruthy();
  for (const title of titles('MMC')) expect(screen.queryByText(title)).toBeNull();
});

test('each card shows a spots bar that matches its spots left', async () => {
  await render(<DiscoverScreen />);
  expect(screen.getByText('7 of 10 spots filled')).toBeTruthy();
  expect(screen.getByText('3 spots left!')).toBeTruthy();
  expect(screen.getByText('9 of 10 spots filled')).toBeTruthy();
  expect(screen.getByText('1 spot left!')).toBeTruthy();
});

test('the Join button on a card opens that game', async () => {
  await render(<DiscoverScreen />);
  await fireEvent.press(screen.getAllByRole('button', { name: 'Join game' })[0]);
  expect(router.push).toHaveBeenCalledWith(`/game/${GAMES[0].id}`);
});

test('cards only show the status their game has', async () => {
  await render(<DiscoverScreen />);
  expect(screen.getAllByText('Confirmed')).toHaveLength(1);
  expect(screen.getAllByText('Joined')).toHaveLength(1);
});

test('the greeting follows the time of day', () => {
  expect(greetingFor(8)).toBe('Good morning,');
  expect(greetingFor(12)).toBe('Good afternoon,');
  expect(greetingFor(18)).toBe('Good evening,');
});

test('the bell only shows a dot when something is unread', async () => {
  const header = (hasUnread: boolean) => <HomeHeader name="Panther!" hasUnread={hasUnread} onBellPress={jest.fn()} />;
  const view = await render(header(false));
  expect(screen.queryByTestId('unread-dot')).toBeNull();
  await view.rerender(header(true));
  expect(screen.getByTestId('unread-dot')).toBeTruthy();
});

test('the bell opens notifications', async () => {
  await render(<DiscoverScreen />);
  await fireEvent.press(screen.getByLabelText('Notifications'));
  expect(router.push).toHaveBeenCalledWith('/notifications');
});

test('the day row starts on Today and moves the selection when another day is tapped', async () => {
  await render(<DiscoverScreen />);
  expect(screen.getByRole('button', { name: 'Today', selected: true })).toBeTruthy();

  const [tomorrow] = screen.getAllByText(/^[A-Za-z]{3} \d{1,2}$/);
  await fireEvent.press(tomorrow);

  expect(screen.getByRole('button', { name: 'Today', selected: false })).toBeTruthy();
  expect(screen.getByRole('button', { name: tomorrow.props.children, selected: true })).toBeTruthy();
});

test('the search box and filter button are labelled for screen readers', async () => {
  await render(<DiscoverScreen />);
  expect(screen.getByLabelText('Search games')).toBeTruthy();
  expect(screen.getByLabelText('Filters')).toBeTruthy();
});

test("a full game's card says Join waitlist, like its page", async () => {
  resetMockGames(); // the full set, which has a full game
  resetMockGames(mockGames().filter((game) => game.id === 'full'));
  await render(<DiscoverScreen />);
  expect(screen.getByText('Join waitlist')).toBeTruthy();
  expect(screen.queryByText('Join game')).toBeNull();
});

// The bottom padding of the scroll view holding `el`, so its last item can scroll clear of the floating tab bar (W8-55).
function scrollBottomPadding(el: ReturnType<typeof screen.getByText>) {
  let node: typeof el | null = el;
  while (node && !node.props.contentContainerStyle) node = node.parent;
  return (StyleSheet.flatten(node?.props.contentContainerStyle) as { paddingBottom?: number }).paddingBottom ?? 0;
}

test('the last game can scroll clear of the floating tab bar', async () => {
  await render(<DiscoverScreen />);
  expect(scrollBottomPadding(screen.getByText(GAMES[0].sport.name))).toBeGreaterThanOrEqual(TAB_BAR_HEIGHT);
});
