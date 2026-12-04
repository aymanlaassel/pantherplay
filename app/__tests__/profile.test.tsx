import { router } from 'expo-router';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import * as profileApi from '@/api/profile';
import type { Game, Profile } from '@/api/types';
import ProfileScreen from '@/app/(tabs)/profile';
import { BADGE_STATUS_LABEL } from '@/components/badge-status';
import { TAB_BAR_HEIGHT } from '@/components/tab-bar';
import { ProfileContent } from '@/features/profile/profile-content';
import { endsAt, formatTimeRange } from '@/lib/format-time';
import { mockGames, resetMockGames } from '@/mock/games';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/games', () => require('@/mock/games-api'));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@/lib/auth', () => ({ getUserId: jest.fn().mockResolvedValue(null) }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const PROFILE: Profile = { id: 'u1', fullName: 'Maria Gonzalez', avatarUrl: null, campus: 'MMC' };
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

// A game from the mock set, moved to a time relative to now so the tests never depend on the clock.
const gameAt = (id: string, hours: number, over: Partial<Game> = {}): Game => ({
  ...mockGames()[0],
  id,
  startsAt: inHours(hours),
  spotsFilled: 7,
  hostGamesCount: 1,
  myStatus: 'joined',
  waitlistPosition: null,
  isHost: false,
  ...over,
});

beforeEach(() => {
  resetMockGames();
  jest.spyOn(profileApi, 'getProfile').mockResolvedValue(PROFILE);
  jest.spyOn(profileApi, 'getMyGamesPlayed').mockResolvedValue(4);
  jest.spyOn(profileApi, 'getMyGames').mockResolvedValue([]);
  jest.mocked(router.push).mockClear();
});
afterEach(() => jest.restoreAllMocks());

describe('loading through src/api/', () => {
  test('shows the name and photo from getProfile', async () => {
    const load = jest.spyOn(profileApi, 'getProfile').mockResolvedValue(PROFILE);
    await render(<ProfileScreen />);
    expect(load).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Greetings Maria!')).toBeTruthy();
    expect(screen.getByText('Maria Gonzalez')).toBeTruthy();
    expect(screen.getByText('MG')).toBeTruthy();
  });

  test('shows games played and My Games from the API', async () => {
    jest.spyOn(profileApi, 'getMyGames').mockResolvedValue([gameAt('a', 2), gameAt('b', 5, { isHost: true, location: { ...mockGames()[0].location, name: 'BBC Field', campus: 'BBC' } })]);
    await render(<ProfileScreen />);
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('Games played')).toBeTruthy();
    expect(screen.getByText('BBC Field · BBC')).toBeTruthy();
    expect(screen.getByText('Hosting')).toBeTruthy();
  });

  test('with no upcoming games it says so instead of showing a fake game', async () => {
    await render(<ProfileScreen />);
    expect(screen.getByText('No games coming up. Join one from Discover.')).toBeTruthy();
    expect(screen.queryByText(BADGE_STATUS_LABEL.joined)).toBeNull();
  });

  test('shows a spinner while the profile loads', async () => {
    jest.spyOn(profileApi, 'getProfile').mockReturnValue(new Promise(() => {}));
    await render(<ProfileScreen />);
    expect(screen.getByLabelText('Loading profile')).toBeTruthy();
  });

  test.each([
    ['the profile', () => jest.spyOn(profileApi, 'getProfile').mockRejectedValueOnce(new Error('offline'))],
    ['My Games', () => jest.spyOn(profileApi, 'getMyGames').mockRejectedValueOnce(new Error('offline'))],
    ['games played', () => jest.spyOn(profileApi, 'getMyGamesPlayed').mockRejectedValueOnce(new Error('offline'))],
  ])('shows an error when %s fail to load, and Try again recovers', async (_what, fail) => {
    jest.spyOn(profileApi, 'getProfile').mockResolvedValue(PROFILE);
    fail();
    await render(<ProfileScreen />);
    expect(screen.getByText("Couldn't load your profile.")).toBeTruthy();

    await fireEvent.press(screen.getByText('Try again'));
    expect(screen.queryByText("Couldn't load your profile.")).toBeNull();
    expect(screen.getByText('Greetings Maria!')).toBeTruthy();
  });
});

describe('ProfileContent', () => {
  test('lists My Games in order, and tapping one opens Game detail', async () => {
    const games = [gameAt('first', 1), gameAt('second', 30)];
    await render(<ProfileContent profile={PROFILE} gamesPlayed={1} myGames={games} />);
    expect(screen.getByText('Game played')).toBeTruthy();
    const cards = screen.getAllByRole('button').filter((b) => /^Soccer|^Basketball|^Volleyball|^Tennis|^Pickleball|^Flag/.test(b.props.accessibilityLabel ?? ''));
    expect(cards).toHaveLength(2);
    await fireEvent.press(cards[1]);
    expect(router.push).toHaveBeenCalledWith('/game/second');
  });


  test('shows the game time from real timestamps, with Today for a game today', async () => {
    const game = gameAt('g', 0.1);
    await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[game]} />);
    const range = formatTimeRange(game.startsAt, endsAt(game.startsAt, game.durationMinutes));
    const today = new Date(game.startsAt).toDateString() === new Date().toDateString();
    expect(screen.getByText(today ? `Today, ${range}` : new RegExp(`, ${range}$`))).toBeTruthy();
    expect(screen.getByText(game.sport.name)).toBeTruthy();
    expect(screen.getByText(BADGE_STATUS_LABEL.joined)).toBeTruthy();
  });

  test('a game on another day shows its date instead of Today', async () => {
    const game = gameAt('g', 72);
    await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[game]} />);
    expect(screen.queryByText(/^Today,/)).toBeNull();
  });

  test('username, win/loss record and reliability stay hidden until the database has them', async () => {
    await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[]} />);
    expect(screen.queryByText(/^@/)).toBeNull();
    expect(screen.queryByText('WIN / LOSS RECORD')).toBeNull();
    expect(screen.queryByText('RELIABILITY')).toBeNull();
  });

  test('the gear opens Settings', async () => {
    await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[]} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
    expect(router.push).toHaveBeenCalledWith('/settings');
  });

  test('Edit profile opens the edit screen', async () => {
    await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[]} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Edit profile ↗' }));
    expect(router.push).toHaveBeenCalledWith('/settings/profile');
  });

  test('a null avatar shows initials inside the split ring', async () => {
    await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[]} />);
    expect(screen.getByText('MG')).toBeTruthy();
    expect(screen.queryByTestId('avatar-photo')).toBeNull();
    expect(screen.getByTestId('avatar-ring')).toBeTruthy();
  });

  test('a user with a photo shows the image instead of initials', async () => {
    const avatarUrl = 'https://example.com/maria.jpg';
    await render(<ProfileContent profile={{ ...PROFILE, avatarUrl }} gamesPlayed={0} myGames={[]} />);
    expect(screen.getByTestId('avatar-photo').props.source).toEqual([expect.objectContaining({ uri: avatarUrl })]);
    expect(screen.queryByText('MG')).toBeNull();
  });

  test('a very long name renders with limits on its lines', async () => {
    const fullName = 'Maximiliano Alejandro Bartholomew Fernández-Castellanos de la Santísima Trinidad';
    await render(<ProfileContent profile={{ ...PROFILE, fullName }} gamesPlayed={0} myGames={[]} />);
    expect(screen.getByText('Greetings Maximiliano!').props.numberOfLines).toBe(2);
    expect(screen.getByText(fullName).props.numberOfLines).toBe(2);
    expect(screen.getByText('MA')).toBeTruthy();
  });

  test.each(['', '   '])('an empty name (%j) does not crash: "?" initials and a default greeting', async (fullName) => {
    await render(<ProfileContent profile={{ ...PROFILE, fullName }} gamesPlayed={0} myGames={[]} />);
    expect(screen.getByText('?')).toBeTruthy();
    expect(screen.getByText('Greetings Panther!')).toBeTruthy();
  });

  test('there is no dark-mode button', async () => {
    await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[]} />);
    expect(screen.queryByLabelText(/dark mode/i)).toBeNull();
  });

  test('does not show a Sign out button', async () => {
    await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[]} />);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });
});

// The bottom padding of the scroll view holding `el`, so its last item can scroll clear of the floating tab bar (W8-55).
function scrollBottomPadding(el: ReturnType<typeof screen.getByText>) {
  let node: typeof el | null = el;
  while (node && !node.props.contentContainerStyle) node = node.parent;
  return (StyleSheet.flatten(node?.props.contentContainerStyle) as { paddingBottom?: number }).paddingBottom ?? 0;
}

test('the last section can scroll clear of the floating tab bar', async () => {
  await render(<ProfileContent profile={PROFILE} gamesPlayed={0} myGames={[]} />);
  expect(scrollBottomPadding(screen.getByText('Greetings Maria!'))).toBeGreaterThanOrEqual(TAB_BAR_HEIGHT);
});
