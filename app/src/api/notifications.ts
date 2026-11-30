// The signed-in user's notifications and this phone's push token, from Supabase (W8-04).
// The database writes every notification (triggers on games and game_players) and only lets you read
// your own and mark them read, so nothing here sends a user id. Tests that aren't about the database
// use the stand-in: jest.mock('@/api/notifications', () => require('@/mock/notifications-api')).
import type { AppNotification } from '@/components/notification-row';
import { supabase } from '@/lib/supabase';

import { NOTIFICATION_COLUMNS, toNotification, type NotificationRow } from './rows';

// The signed-in user's notifications, newest first.
export async function getNotifications(now: Date = new Date()): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_COLUMNS)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data as unknown as NotificationRow[]).map((row) => toNotification(row, now));
}

// Whether the bell shows its dot: is there at least one unread row?
export async function hasUnreadNotifications(): Promise<boolean> {
  const { data, error } = await supabase.from('notifications').select('id').is('read_at', null).limit(1);
  if (error) throw new Error(error.message);
  return (data as unknown[]).length > 0;
}

// Sets read_at on every unread row, so the bell clears. The database only lets this change your own
// rows, and only their read_at.
export async function markAllRead(): Promise<void> {
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
  if (error) throw new Error(error.message);
}

export type PushPlatform = 'ios' | 'android';

// Remembers this phone's push token for the signed-in user, so send-push (W8-18) can reach it.
// The database fills in the user and the time; saving the same token again only refreshes the row.
export async function savePushToken(token: string, platform: PushPlatform): Promise<void> {
  const { error } = await supabase.from('push_tokens').upsert({ token, platform }, { onConflict: 'user_id,token' });
  if (error) throw new Error(error.message);
}
