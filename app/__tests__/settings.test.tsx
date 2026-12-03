import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import SettingsScreen from '@/app/settings';
import { signOut } from '@/lib/auth';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/safety', () => require('@/mock/safety-api'));
jest.mock('@/api/privacy', () => require('@/mock/privacy-api'));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/auth', () => ({ signOut: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@/api/profile', () => ({
  getProfile: jest.fn(),
  getMySports: jest.fn().mockResolvedValue([]),
  getMyCampus: jest.fn().mockResolvedValue(null),
}));

const MARIA = { id: 'u1', fullName: 'Maria Gonzalez', avatarUrl: 'https://example.com/maria.jpg', campus: 'MMC' as const };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(require('@/api/profile').getProfile).mockResolvedValue(MARIA);
  require('@/mock/privacy-api').resetMockDmPrivacy();
});

test('renders required sections, the real profile, and footer without excluded rows', async () => {
  await render(<SettingsScreen />);
  expect(await screen.findByText('Maria Gonzalez')).toBeTruthy();
  for (const title of ['Settings', 'Account', 'Preferences', 'Privacy & Safety', 'Support', 'Edit profile', 'PantherPlay 1.0 · Made at FIU']) expect(screen.getByText(title)).toBeTruthy();
  expect(screen.getByTestId('avatar-photo').props.source).toEqual([expect.objectContaining({ uri: MARIA.avatarUrl })]);
  expect(screen.queryByText('User')).toBeNull();
  for (const excluded of ['Language', 'Appearance']) expect(screen.queryByText(excluded)).toBeNull();
  expect(screen.queryByText(/chat/i)).toBeNull();
});

test('unfinished rows are labelled and inert', async () => {
  await render(<SettingsScreen />);
  // Sports & levels, Home campus and Notifications work since W8-38 (settings-account.test.tsx).
  for (const label of ['Help & feedback', 'Report a problem']) await fireEvent.press(screen.getByRole('button', { name: label }));
  expect(router.push).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
  expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
});

test('the profile card opens Edit profile', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Maria Gonzalez, Edit profile' }));
  expect(router.push).toHaveBeenCalledWith('/settings/profile');
});

test('Sign out calls the existing auth function', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(signOut).toHaveBeenCalledTimes(1);
});

test('Blocked players shows how many players I blocked and opens the list', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Blocked players, 2' }));
  expect(router.push).toHaveBeenCalledWith('/settings/blocked');
});

test('Terms & Privacy Policy opens the placeholder browser URL', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Terms & Privacy Policy' }));
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://example.com');
});

test('Delete account pushes confirmation and Back returns', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
  expect(router.push).toHaveBeenCalledWith('/settings/delete-account');
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('Who can message me shows Friends only by default and can be changed to Everyone', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Who can message me, Friends only' }));
  expect(screen.getByRole('button', { name: 'Friends only', selected: true })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Everyone' }));
  expect(await screen.findByRole('button', { name: 'Who can message me, Everyone' })).toBeTruthy();
  expect(await require('@/mock/privacy-api').getDmPrivacy()).toBe('everyone');
});
