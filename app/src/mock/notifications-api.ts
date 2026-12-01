// A stand-in for src/api/notifications.ts that works on the mock notifications, for screen tests that
// aren't about the database. In a test: jest.mock('@/api/notifications', () => require('@/mock/notifications-api'));
import { delay } from '@/api/delay';
import type { PushPlatform } from '@/api/notifications';
import type { AppNotification } from '@/components/notification-row';

import { mockNotifications } from './notifications';

export async function getNotifications(): Promise<AppNotification[]> {
  await delay();
  // A copy, so marking read later doesn't move rows on a screen that already shows them.
  return [...mockNotifications()];
}

export async function hasUnreadNotifications(): Promise<boolean> {
  return mockNotifications().some((n) => n.unread);
}

export async function markAllRead(): Promise<void> {
  const list = mockNotifications();
  list.splice(0, list.length, ...list.map((n) => ({ ...n, unread: false })));
}

const savedTokens: { token: string; platform: PushPlatform }[] = [];

export async function savePushToken(token: string, platform: PushPlatform): Promise<void> {
  await delay();
  if (!savedTokens.some((saved) => saved.token === token)) savedTokens.push({ token, platform });
}

// Only for tests: the tokens saved so far.
export const mockSavedPushTokens = () => [...savedTokens];
