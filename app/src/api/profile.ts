// The signed-in user's profile and onboarding answers, read from and saved to Supabase.
// Everything is keyed on the Supabase user id from lib/auth.ts.
import type { Campus } from '@/components/campus-toggle';
import { getUserId } from '@/lib/auth';
import { endsAt } from '@/lib/format-time';
import { supabase } from '@/lib/supabase';

import { notEnded, startedAfter, toGames } from './games';
import { GAME_COLUMNS, PROFILE_COLUMNS, toProfile, type GameRow, type ProfileRow } from './rows';
import type { Game, MySport, Profile } from './types';

// Postgres's code for text that isn't a valid id, like a mistyped link.
const INVALID_ID = '22P02';

// Onboarding's first step: records that the student confirmed they are 18 or older (no birthdate is kept).
export async function confirmAdult(): Promise<void> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  const { error } = await supabase.from('profiles').update({ adult_confirmed_at: new Date().toISOString() }).eq('id', me);
  if (error) throw new Error(error.message);
}

// True once confirmAdult() has run for this account. Until then the app keeps them in onboarding.
export async function hasConfirmedAdult(): Promise<boolean> {
  const me = await getUserId();
  if (!me) return false;
  const { data, error } = await supabase.from('profiles').select('adult_confirmed_at').eq('id', me).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as { adult_confirmed_at: string | null } | null;
  return row !== null && row.adult_confirmed_at !== null;
}

// Called when the last onboarding step is done. Stamps profiles.onboarding_completed_at with the
// current time, so this account skips onboarding on every phone from now on.
export async function finishOnboarding(): Promise<void> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  const { error } = await supabase
    .from('profiles')
    .update({ onboarding_completed_at: new Date().toISOString() })
    .eq('id', me);
  if (error) throw new Error(error.message);
}

// True once finishOnboarding() has run for this account (on any phone).
export async function hasFinishedOnboarding(): Promise<boolean> {
  const me = await getUserId();
  if (!me) return false;
  const { data, error } = await supabase.from('profiles').select('onboarding_completed_at').eq('id', me).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as { onboarding_completed_at: string | null } | null;
  return row !== null && row.onboarding_completed_at !== null;
}

// The campus picked in onboarding, or null if not picked yet (or nobody is signed in).
export async function getMyCampus(): Promise<Campus | null> {
  const me = await getUserId();
  if (!me) return null;
  const { data, error } = await supabase.from('profiles').select('campus').eq('id', me).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { campus: Campus | null } | null)?.campus ?? null;
}

// Onboarding step 1: saves the home campus on the signed-in user's profile.
export async function saveCampus(campus: Campus): Promise<void> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  const { error } = await supabase.from('profiles').update({ campus }).eq('id', me);
  if (error) throw new Error(error.message);
}

// The sports and levels picked in onboarding (rows of profile_sports). Empty if none yet.
export async function getMySports(): Promise<MySport[]> {
  const me = await getUserId();
  if (!me) return [];
  const { data, error } = await supabase.from('profile_sports').select('sport, level').eq('user_id', me);
  if (error) throw new Error(error.message);
  return data as MySport[];
}

// Onboarding step 2: replaces the signed-in user's sports with this list.
// Saves the picked sports first, then removes the ones they unpicked. If a step fails, they keep
// their sports and can save again.
export async function saveSports(list: MySport[]): Promise<void> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  if (list.length > 0) {
    const rows = list.map(({ sport, level }) => ({ user_id: me, sport, level }));
    const { error } = await supabase.from('profile_sports').upsert(rows, { onConflict: 'user_id,sport' });
    if (error) throw new Error(error.message);
  }
  const mine = supabase.from('profile_sports').delete().eq('user_id', me);
  const { error: removeError } = await (list.length > 0
    ? mine.not('sport', 'in', `(${list.map(({ sport }) => sport).join(',')})`)
    : mine);
  if (removeError) throw new Error(removeError.message);
}

// The signed-in user's profile: name and photo (from Google or Apple at sign-up) and campus.
// The row is created at sign-up by a database trigger (PR #80), so a missing row is an error.
export async function getProfile(): Promise<Profile> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', me).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Profile not found');
  return toProfile(data as ProfileRow);
}

export const DISPLAY_NAME_REQUIRED = 'Enter your name.';

// Edit profile: saves a new display name on the signed-in user's profile and returns the saved profile.
// Spaces around the name are removed. An empty name is refused, because display_name is required.
export async function updateProfile(changes: { fullName: string }): Promise<Profile> {
  const fullName = changes.fullName.trim();
  if (!fullName) throw new Error(DISPLAY_NAME_REQUIRED);
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  const { data, error } = await supabase
    .from('profiles')
    .update({ display_name: fullName })
    .eq('id', me)
    .select(PROFILE_COLUMNS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Profile not found');
  return toProfile(data as ProfileRow);
}

// A photo picked on the phone: its file address and type, as expo-image-picker gives them.
export type PickedPhoto = { uri: string; mimeType?: string | null };

// The avatars bucket (W8-52) takes JPEG, PNG and HEIC up to 5 MB.
const PHOTO_EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic' };

// Edit profile and onboarding: uploads the picked photo to avatars/<my id>/, saves its public URL as
// my avatar_url and returns the saved profile. Each upload gets a new file name, so the old photo
// keeps working until the new one is saved (and phones don't show a cached old photo). If saving the
// URL fails, the new file is removed and the old photo stays. Older files are tidied up afterwards.
export async function uploadAvatar(photo: PickedPhoto): Promise<Profile> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  const contentType = photo.mimeType ?? 'image/jpeg';
  const fileName = `${Date.now()}.${PHOTO_EXTENSIONS[contentType] ?? 'jpg'}`;
  const path = `${me}/${fileName}`;
  const avatars = supabase.storage.from('avatars');

  // Read the photo off the phone as raw bytes, which is what the upload sends.
  const bytes = await (await fetch(photo.uri)).arrayBuffer();
  const { error: uploadError } = await avatars.upload(path, bytes, { contentType });
  if (uploadError) throw new Error(uploadError.message);

  const { data: { publicUrl } } = avatars.getPublicUrl(path);
  const { data, error } = await supabase
    .from('profiles')
    .update({ avatar_url: publicUrl })
    .eq('id', me)
    .select(PROFILE_COLUMNS)
    .maybeSingle();
  if (error || !data) {
    await avatars.remove([path]).catch(() => undefined);
    throw new Error(error?.message ?? 'Profile not found');
  }

  // Remove my older photos. The new one is already saved, so a failure here changes nothing visible.
  try {
    const { data: files } = await avatars.list(me);
    const old = (files ?? []).filter((file) => file.id !== null && file.name !== fileName).map((file) => `${me}/${file.name}`);
    if (old.length > 0) await avatars.remove(old);
  } catch {
    // Left for the next upload, or for account deletion.
  }
  return toProfile(data as ProfileRow);
}

// Another player's profile, from Supabase. null if nobody has this id (or their account was deleted).
export async function getPlayer(id: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle();
  if (error?.code === INVALID_ID) return null;
  if (error) throw new Error(error.message);
  return data ? toProfile(data as ProfileRow) : null;
}

type PlayedRow = { game: { starts_at: string; duration_minutes: number } };

// How many games this player was in (joined, not waitlisted) that have ended. Cancelled games don't count.
export async function getGamesPlayed(userId: string, now: Date = new Date()): Promise<number> {
  const { data, error } = await supabase
    .from('game_players')
    .select('game:games!inner (starts_at, duration_minutes)')
    .eq('user_id', userId)
    .eq('status', 'joined')
    .neq('game.status', 'cancelled')
    .lt('game.starts_at', now.toISOString());
  if (error) throw new Error(error.message);
  // The database can only filter by start, so drop games still being played.
  return (data as unknown as PlayedRow[]).filter(({ game }) => new Date(endsAt(game.starts_at, game.duration_minutes)) <= now).length;
}

// The signed-in user's games played (see getGamesPlayed). 0 when nobody is signed in.
export async function getMyGamesPlayed(): Promise<number> {
  const me = await getUserId();
  return me ? getGamesPlayed(me) : 0;
}

// My Games: games I host or joined that haven't ended, soonest first. Cancelled games are left out.
export async function getMyGames(now: Date = new Date()): Promise<Game[]> {
  const me = await getUserId();
  if (!me) return [];
  const { data: mine, error: mineError } = await supabase.from('game_players').select('game_id').eq('user_id', me).eq('status', 'joined');
  if (mineError) throw new Error(mineError.message);
  const ids = (mine as { game_id: string }[]).map((row) => row.game_id);
  // Ids come from the database, so they are safe to put in the filter.
  const joined = ids.length > 0 ? `,id.in.(${ids.join(',')})` : '';
  const { data, error } = await supabase
    .from('games')
    .select(GAME_COLUMNS)
    .or(`host_id.eq.${me}${joined}`)
    .neq('status', 'cancelled')
    .gt('starts_at', startedAfter(now))
    .order('starts_at');
  if (error) throw new Error(error.message);
  return notEnded(await toGames(data as unknown as GameRow[]), now);
}
