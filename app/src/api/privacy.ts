// "Who can message me", from Supabase: profiles.dm_privacy on the signed-in user's row.
// The database enforces it when someone starts a new direct chat (open_direct_conversation).
// Kept apart from profile.ts so onboarding changes there don't collide with this.
import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

import type { DmPrivacy } from './types';

// My setting. Friends only is the default for every new account.
export async function getDmPrivacy(): Promise<DmPrivacy> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  const { data, error } = await supabase.from('profiles').select('dm_privacy').eq('id', me).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Profile not found');
  return (data as { dm_privacy: DmPrivacy }).dm_privacy;
}

// Changes my setting. RLS only lets you update your own profile. Existing chats keep working either way.
export async function setDmPrivacy(value: DmPrivacy): Promise<void> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');
  const { error } = await supabase.from('profiles').update({ dm_privacy: value }).eq('id', me);
  if (error) throw new Error(error.message);
}
