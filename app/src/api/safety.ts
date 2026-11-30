// Block and report, from Supabase. The database fills in who is blocking or reporting from the
// signed-in user, and hides games between people who blocked each other (W8-01).
import { supabase } from '@/lib/supabase';

import { PROFILE_COLUMNS, toProfile, type ProfileRow } from './rows';
import type { Profile } from './types';

export type ReportTarget = 'user' | 'game' | 'message';
export type ReportReason = 'spam' | 'harassment' | 'unsafe' | 'inappropriate' | 'other';
export const REPORT_DETAILS_MAX = 500;

// Postgres's code for a row that already exists: you already blocked this player.
const ALREADY_EXISTS = '23505';

// The players the signed-in user has blocked, most recent first. RLS only returns your own blocks.
export async function getBlockedUsers(): Promise<Profile[]> {
  const { data, error } = await supabase
    .from('blocks')
    .select(`blocked:profiles!blocked_id (${PROFILE_COLUMNS})`)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data as unknown as { blocked: ProfileRow }[]).map((row) => toProfile(row.blocked));
}

// Blocking hides each other's games, both ways. Blocking someone twice is fine.
export async function blockUser(userId: string): Promise<void> {
  const { error } = await supabase.from('blocks').insert({ blocked_id: userId });
  if (error && error.code !== ALREADY_EXISTS) throw new Error(error.message);
}

export async function unblockUser(userId: string): Promise<void> {
  const { error } = await supabase.from('blocks').delete().eq('blocked_id', userId);
  if (error) throw new Error(error.message);
}

// Sends a report for the team to review in the Supabase dashboard. Nobody can read reports in the app.
export async function report(targetType: ReportTarget, targetId: string, reason: ReportReason, details?: string): Promise<void> {
  if (details && details.length > REPORT_DETAILS_MAX) throw new Error(`Details are limited to ${REPORT_DETAILS_MAX} characters`);
  const { error } = await supabase
    .from('reports')
    .insert({ target_type: targetType, target_id: targetId, reason, details: details?.trim() || null });
  if (error) throw new Error(error.message);
}
