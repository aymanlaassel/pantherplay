// W8-40: the Home header shows your photo, or your initials, and opens Profile.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { getProfile } from '@/api/profile';
import DiscoverScreen from '@/app/(tabs)/index';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useFocusEffect: (effect: () => void | (() => void)) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/games', () => require('@/mock/games-api'));
jest.mock('@/api/notifications', () => require('@/mock/notifications-api'));
jest.mock('@/api/profile', () => ({ getProfile: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const me = (avatarUrl: string | null) => ({ id: 'me', fullName: 'Maya Thompson', avatarUrl, campus: 'MMC' as const });

beforeEach(() => jest.clearAllMocks());

test('shows your photo when you have one', async () => {
  jest.mocked(getProfile).mockResolvedValue(me('https://example.com/maya.jpg'));
  await render(<DiscoverScreen />);
  expect(await screen.findByTestId('avatar-photo')).toBeTruthy();
});

test('shows your initials when you have no photo', async () => {
  jest.mocked(getProfile).mockResolvedValue(me(null));
  await render(<DiscoverScreen />);
  expect(await screen.findByText('MT')).toBeTruthy();
  expect(screen.queryByTestId('avatar-photo')).toBeNull();
});

test('keeps the person icon if your profile does not load', async () => {
  jest.mocked(getProfile).mockRejectedValue(new Error('offline'));
  await render(<DiscoverScreen />);
  expect(screen.getByRole('button', { name: 'Your profile' })).toBeTruthy();
  expect(screen.queryByText('MT')).toBeNull();
  expect(screen.queryByTestId('avatar-photo')).toBeNull();
});

test('tapping the avatar opens the Profile tab', async () => {
  jest.mocked(getProfile).mockResolvedValue(me(null));
  await render(<DiscoverScreen />);
  await screen.findByText('MT');
  await fireEvent.press(screen.getByRole('button', { name: 'Your profile' }));
  expect(router.navigate).toHaveBeenCalledWith('/profile');
});
