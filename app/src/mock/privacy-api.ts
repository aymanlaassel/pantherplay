// A stand-in for src/api/privacy.ts, for screen tests that aren't about the database.
// In a test: jest.mock('@/api/privacy', () => require('@/mock/privacy-api'));
import { delay } from '@/api/delay';
import type { DmPrivacy } from '@/api/types';

let current: DmPrivacy = 'friends';

// Puts the setting back to the default, for tests that change it.
export function resetMockDmPrivacy(): void {
  current = 'friends';
}

export async function getDmPrivacy(): Promise<DmPrivacy> {
  await delay();
  return current;
}

export async function setDmPrivacy(value: DmPrivacy): Promise<void> {
  await delay();
  current = value;
}
