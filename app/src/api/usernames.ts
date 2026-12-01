import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

export const USERNAME_FORMAT = 'Use 3–20 letters, numbers, or underscores.';

export function normalizeUsername(value: string, search = false): string | null {
  const handle = search ? value.trim().replace(/^@/, '') : value.trim();
  return /^[a-zA-Z0-9_]{3,20}$/.test(handle) ? handle.toLowerCase() : null;
}

export async function getMyUsername(userId?: string): Promise<string | null> {
  const id = userId ?? await getUserId();
  if (!id) throw new Error('Sign in to continue.');
  const { data, error } = await supabase.from('profiles').select('username').eq('id', id)
    .single().overrideTypes<{ username: string | null }, { merge: false }>();
  if (error) throw new Error(error.message);
  return data.username;
}

export async function saveUsername(value: string): Promise<string> {
  const username = normalizeUsername(value);
  if (!username) throw new Error(USERNAME_FORMAT);
  const id = await getUserId();
  if (!id) throw new Error('Sign in to continue.');
  const { data, error } = await supabase.from('profiles').update({ username }).eq('id', id)
    .select('username').single().overrideTypes<{ username: string }, { merge: false }>();
  if (error?.code === '23505') throw new Error('That username is already taken.');
  if (error || !data) throw new Error('Couldn’t save your username. Try again.');
  return data.username;
}

export type FoundPlayer = { id: string; username: string; display_name: string; avatar_url: string | null };

export async function findPlayerByUsername(value: string): Promise<FoundPlayer | null> {
  const username = normalizeUsername(value, true);
  if (!username) return null;
  const { data, error } = await supabase.rpc('find_player_by_username', { p_username: username })
    .maybeSingle().overrideTypes<FoundPlayer, { merge: false }>();
  if (error) throw new Error(error.message);
  return data;
}
