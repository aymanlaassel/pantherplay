// A stand-in for the part of src/api/profile.ts that Discover uses (the header avatar, W8-40), for
// screen tests. In a test: jest.mock('@/api/profile', () => require('@/mock/profile-api'));
import { delay } from '@/api/delay';
import type { Profile } from '@/api/types';

export const MY_PROFILE: Profile = { id: 'me', fullName: 'Pat Panther', avatarUrl: null, campus: 'MMC' };

export async function getProfile(): Promise<Profile> {
  await delay();
  return MY_PROFILE;
}
