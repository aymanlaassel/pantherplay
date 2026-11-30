// A stand-in for src/api/safety.ts that works on the mock blocks and reports, for screen tests that
// aren't about the database. In a test: jest.mock('@/api/safety', () => require('@/mock/safety-api'));
import { delay } from '@/api/delay';
import type { ReportReason, ReportTarget } from '@/api/safety';
import type { Profile } from '@/api/types';

import { mockBlocked, mockProfile, mockReports } from './blocks';

// Same limit as src/api/safety.ts. Not imported from there: in tests that module is this one.
export const REPORT_DETAILS_MAX = 500;

export async function getBlockedUsers(): Promise<Profile[]> {
  await delay();
  return [...mockBlocked()];
}

export async function blockUser(userId: string): Promise<void> {
  await delay();
  if (!mockBlocked().some((p) => p.id === userId)) mockBlocked().push(mockProfile(userId));
}

export async function unblockUser(userId: string): Promise<void> {
  await delay();
  const blocked = mockBlocked();
  const index = blocked.findIndex((p) => p.id === userId);
  if (index !== -1) blocked.splice(index, 1);
}

export async function report(targetType: ReportTarget, targetId: string, reason: ReportReason, details?: string): Promise<void> {
  await delay();
  if (details && details.length > REPORT_DETAILS_MAX) throw new Error(`Details are limited to ${REPORT_DETAILS_MAX} characters`);
  mockReports().push({ targetType, targetId, reason, details: details?.trim() || null });
}
