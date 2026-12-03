// Picking a profile photo in Edit profile and in the onboarding Photo step (W8-53).
// The photo picker and the upload are stand-ins; uploadAvatar itself is tested in api-upload-avatar.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';

import { getProfile, uploadAvatar } from '@/api/profile';
import type { Profile } from '@/api/types';
import PhotoScreen from '@/app/(onboarding)/photo';
import EditProfileScreen from '@/app/settings/profile';
import { getProviderProfile } from '@/lib/auth';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/api/profile', () => ({
  ...jest.requireActual('@/api/profile'),
  getProfile: jest.fn(),
  updateProfile: jest.fn(),
  uploadAvatar: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({ getUserId: jest.fn(), getProviderProfile: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const OLD_URL = 'https://example.com/maria-google.jpg';
const NEW_URL = 'https://project.supabase.co/storage/v1/object/public/avatars/u1/1.jpg';
const MARIA: Profile = { id: 'u1', fullName: 'Maria Gonzalez', avatarUrl: OLD_URL, campus: 'MMC' };
const PICKED = { uri: 'file:///picked.jpg', mimeType: 'image/jpeg' };
const pick = jest.mocked(ImagePicker.launchImageLibraryAsync);

function picks(photo: typeof PICKED | null) {
  pick.mockResolvedValue(
    (photo ? { canceled: false, assets: [photo] } : { canceled: true, assets: null }) as unknown as ImagePicker.ImagePickerResult,
  );
}

const shownPhoto = () => screen.getByTestId('avatar-photo').props.source;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getProfile).mockResolvedValue(MARIA);
  jest.mocked(getProviderProfile).mockResolvedValue({ name: 'Maria Gonzalez', photoUrl: OLD_URL });
});

describe('Edit profile', () => {
  test('picking a photo uploads it and shows it right away', async () => {
    picks(PICKED);
    jest.mocked(uploadAvatar).mockResolvedValue({ ...MARIA, avatarUrl: NEW_URL });
    await render(<EditProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));

    expect(pick).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 0.5 });
    expect(uploadAvatar).toHaveBeenCalledWith(PICKED);
    expect(shownPhoto()).toEqual([expect.objectContaining({ uri: NEW_URL })]);
    expect(router.back).not.toHaveBeenCalled();
  });

  test('cancelling the picker changes nothing', async () => {
    picks(null);
    await render(<EditProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));

    expect(uploadAvatar).not.toHaveBeenCalled();
    expect(shownPhoto()).toEqual([expect.objectContaining({ uri: OLD_URL })]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('a failed upload keeps the old photo and shows the error, and trying again works', async () => {
    picks(PICKED);
    jest.mocked(uploadAvatar).mockRejectedValueOnce(new Error('Network request failed')).mockResolvedValueOnce({ ...MARIA, avatarUrl: NEW_URL });
    await render(<EditProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));

    expect(screen.getByText('Couldn’t save your photo. Try again.')).toBeTruthy();
    expect(shownPhoto()).toEqual([expect.objectContaining({ uri: OLD_URL })]);

    await fireEvent.press(screen.getByRole('button', { name: 'Change photo' }));
    expect(screen.queryByText('Couldn’t save your photo. Try again.')).toBeNull();
    expect(shownPhoto()).toEqual([expect.objectContaining({ uri: NEW_URL })]);
  });

  test('a second tap while the photo uploads does nothing', async () => {
    picks(PICKED);
    let finish!: (profile: Profile) => void;
    jest.mocked(uploadAvatar).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render(<EditProfileScreen />);
    const button = await screen.findByRole('button', { name: 'Change photo' });
    await fireEvent.press(button);
    expect(screen.getByText('Saving your photo…')).toBeTruthy();
    await fireEvent.press(button);
    expect(pick).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ...MARIA, avatarUrl: NEW_URL }));
    expect(shownPhoto()).toEqual([expect.objectContaining({ uri: NEW_URL })]);
  });
});

describe('onboarding Photo step', () => {
  test('picking a photo saves it and shows it before moving on', async () => {
    picks(PICKED);
    jest.mocked(uploadAvatar).mockResolvedValue({ ...MARIA, avatarUrl: NEW_URL });
    await render(<PhotoScreen />);
    await screen.findByTestId('avatar-photo');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' }));

    expect(uploadAvatar).toHaveBeenCalledWith(PICKED);
    expect(shownPhoto()).toEqual([expect.objectContaining({ uri: NEW_URL })]);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(router.push).toHaveBeenCalledWith('./enable-notifications');
  });

  test('Continue and Skip wait while the photo uploads', async () => {
    picks(PICKED);
    let finish!: (profile: Profile) => void;
    jest.mocked(uploadAvatar).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render(<PhotoScreen />);
    await screen.findByTestId('avatar-photo');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Skip for now' }));
    expect(router.push).not.toHaveBeenCalled();

    await act(async () => finish({ ...MARIA, avatarUrl: NEW_URL }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  test('cancelling the picker changes nothing, and the step stays skippable', async () => {
    picks(null);
    await render(<PhotoScreen />);
    await screen.findByTestId('avatar-photo');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' }));

    expect(uploadAvatar).not.toHaveBeenCalled();
    expect(shownPhoto()).toEqual([expect.objectContaining({ uri: OLD_URL })]);
    await fireEvent.press(screen.getByRole('button', { name: 'Skip for now' }));
    expect(router.push).toHaveBeenCalledWith('./enable-notifications');
  });

  test('a failed upload keeps the photo shown before and shows the error', async () => {
    picks(PICKED);
    jest.mocked(uploadAvatar).mockRejectedValue(new Error('Network request failed'));
    await render(<PhotoScreen />);
    await screen.findByTestId('avatar-photo');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' }));

    expect(screen.getByText('Couldn’t save your photo. Try again.')).toBeTruthy();
    expect(shownPhoto()).toEqual([expect.objectContaining({ uri: OLD_URL })]);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(router.push).toHaveBeenCalledWith('./enable-notifications');
  });
});
