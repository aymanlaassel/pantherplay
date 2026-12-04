// A stand-in for src/api/notifications.ts that works on the mock notifications, for screen tests that
// aren't about the database. In a test: jest.mock('@/api/notifications', () => require('@/mock/notifications-api'));
import { delay } from '@/api/delay';
import type { PushPlatform } from '@/api/notifications';
import { timeAgo } from '@/api/rows';
import type { AppNotification } from '@/components/notification-row';

import { mockNotifications } from './notifications';

// The moment the mock notifications' labels ("12m", "1h", "1d") were written for. The default `now`,
// so screen tests always see those exact labels, whatever the real time.
const MOCK_NOW = new Date('2030-01-01T12:00:00Z');
const MINUTES = { m: 1, h: 60, d: 24 * 60 } as const;

// When a mock notification was created, worked back from its label and MOCK_NOW.
function createdAt(label: string): string {
  const match = /^(\d+)([mhd])$/.exec(label);
  const minutes = match ? Number(match[1]) * MINUTES[match[2] as keyof typeof MINUTES] : 0;
  return new Date(MOCK_NOW.getTime() - minutes * 60_000).toISOString();
}

// Like the real one, `now` is only used for the "how long ago" labels; nothing is filtered.
export async function getNotifications(now: Date = MOCK_NOW): Promise<AppNotification[]> {
  await delay();
  // Copies, so marking read later doesn't move rows on a screen that already shows them.
  return mockNotifications().map((n) => ({ ...n, time: timeAgo(createdAt(n.time), now) }));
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
