import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { findPlayerByUsername, getMyUsername, saveUsername, type FoundPlayer } from '@/api/usernames';
import ChooseUsernameScreen from '@/app/choose-username';
import FindPlayersScreen from '@/app/find-players';
import UsernameSettingsScreen from '@/app/settings/username';
import { UsernameSavedContext } from '@/features/username/username-form';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/auth', () => ({ signOut: jest.fn() }));
jest.mock('@/api/usernames', () => ({
  ...jest.requireActual('@/api/usernames'),
  getMyUsername: jest.fn(), saveUsername: jest.fn(), findPlayerByUsername: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const maya = { id: 'maya-id', username: 'maya_2', display_name: 'Maya Thomas', avatar_url: null };

beforeEach(() => jest.clearAllMocks());

test('setup waits for a saved username and lets the player correct an unavailable one', async () => {
  const saved = jest.fn();
  jest.mocked(saveUsername).mockRejectedValueOnce(new Error('That username is already taken.')).mockResolvedValueOnce('new_handle');
  await render(
    <UsernameSavedContext.Provider value={saved}>
      <ChooseUsernameScreen />
    </UsernameSavedContext.Provider>,
  );
  await fireEvent.changeText(screen.getByLabelText('Username'), 'taken');
  await fireEvent.press(screen.getByRole('button', { name: 'Save username' }));
  expect(screen.getByText('That username is already taken.')).toBeTruthy();
  expect(saved).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('Username'), 'NEW_HANDLE');
  await fireEvent.press(screen.getByRole('button', { name: 'Save username' }));
  expect(saved).toHaveBeenCalledWith('new_handle');
});

test('Settings displays the current public username and updates it after saving', async () => {
  jest.mocked(getMyUsername).mockResolvedValueOnce('old_handle');
  jest.mocked(saveUsername).mockResolvedValueOnce('new_handle');
  await render(<UsernameSettingsScreen />);
  expect(screen.getByText('@old_handle')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Username'), 'new_handle');
  await fireEvent.press(screen.getByRole('button', { name: 'Save username' }));
  expect(screen.getByText('@new_handle')).toBeTruthy();
});

test('Find Players ignores an obsolete search, shows loading, and opens the existing profile', async () => {
  let complete!: (player: FoundPlayer | null) => void;
  jest.mocked(findPlayerByUsername).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }))
    .mockResolvedValueOnce(maya);
  await render(<FindPlayersScreen />);
  const input = screen.getByLabelText('Player username');
  await fireEvent.changeText(input, 'earlier');
  await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
  expect(screen.getByLabelText('Searching players')).toBeTruthy();
  await fireEvent.changeText(input, '@MAYA_2');
  await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
  await act(async () => complete(null));
  expect(screen.getByText('@maya_2')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Maya Thomas, @maya_2' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/player/[id]', params: { id: maya.id } });
});

test('Find Players retries a network error and displays no matches', async () => {
  jest.mocked(findPlayerByUsername).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null);
  await render(<FindPlayersScreen />);
  await fireEvent.changeText(screen.getByLabelText('Player username'), 'hidden');
  await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
  expect(screen.getByText('Couldn’t search for players.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('No players found. Check the exact username and try again.')).toBeTruthy();
});
