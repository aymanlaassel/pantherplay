import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { getProfile, updateProfile } from '@/api/profile';
import type { Profile } from '@/api/types';
import EditProfileScreen from '@/app/settings/profile';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
jest.mock('@/api/profile', () => ({
  ...jest.requireActual('@/api/profile'),
  getProfile: jest.fn(),
  updateProfile: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const MARIA: Profile = { id: 'u1', fullName: 'Maria Gonzalez', avatarUrl: 'https://example.com/maria.jpg', campus: 'MMC' };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getProfile).mockResolvedValue(MARIA);
});

test('shows the current name and the photo from Google or Apple', async () => {
  await render(<EditProfileScreen />);
  expect((await screen.findByLabelText('Display name')).props.value).toBe('Maria Gonzalez');
  expect(screen.getByTestId('avatar-photo').props.source).toEqual([expect.objectContaining({ uri: MARIA.avatarUrl })]);
  // Nothing changed yet, so there is nothing to save.
  expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState.disabled).toBe(true);
});

test('saving a new name saves the trimmed name and goes back', async () => {
  jest.mocked(updateProfile).mockResolvedValue({ ...MARIA, fullName: 'Maria G.' });
  await render(<EditProfileScreen />);
  await fireEvent.changeText(await screen.findByLabelText('Display name'), '  Maria G. ');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(updateProfile).toHaveBeenCalledWith({ fullName: 'Maria G.' });
  expect(router.back).toHaveBeenCalledTimes(1);
});

test.each(['', '   '])('an empty name (%j) cannot be saved', async (name) => {
  await render(<EditProfileScreen />);
  await fireEvent.changeText(await screen.findByLabelText('Display name'), name);
  expect(screen.getByText('Enter your name.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(updateProfile).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
});

test('a failed save shows an error, stays on the screen, and can be tried again', async () => {
  jest.mocked(updateProfile).mockRejectedValueOnce(new Error('Network request failed')).mockResolvedValueOnce({ ...MARIA, fullName: 'Maria G.' });
  await render(<EditProfileScreen />);
  await fireEvent.changeText(await screen.findByLabelText('Display name'), 'Maria G.');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Couldn’t save your profile. Try again.')).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('a failed load shows Try again, which loads the profile again', async () => {
  jest.mocked(getProfile).mockRejectedValueOnce(new Error('offline'));
  await render(<EditProfileScreen />);
  expect(await screen.findByText('Couldn’t load your profile.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect((await screen.findByLabelText('Display name')).props.value).toBe('Maria Gonzalez');
});

test('leaving while it saves does not go back a second time', async () => {
  let finish!: (profile: Profile) => void;
  jest.mocked(updateProfile).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const view = await render(<EditProfileScreen />);
  await fireEvent.changeText(await screen.findByLabelText('Display name'), 'Maria G.');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await view.unmount();
  await act(async () => finish({ ...MARIA, fullName: 'Maria G.' }));
  expect(router.back).not.toHaveBeenCalled();
});
