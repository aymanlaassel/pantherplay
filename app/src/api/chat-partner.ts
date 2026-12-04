// The other person in a direct (1:1) chat, for the chat header's photo and name (W8-57).
// The same read rules as the chat itself: you only see members of chats you're in, and a player
// hidden from you (blocked either way) comes back as null, which the header shows as a hidden player.
import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

import { PROFILE_COLUMNS, toProfile, type ProfileRow } from './rows';
import type { Profile } from './types';

export async function getChatPartner(conversationId: string): Promise<Profile | null> {
  const me = await getUserId();
  if (!me) throw new Error('Not signed in');

  const { data, error } = await supabase
    .from('conversation_members')
    .select(`profile:profiles (${PROFILE_COLUMNS})`)
    .eq('conversation_id', conversationId)
    .neq('user_id', me)
    .limit(1)
    .maybeSingle()
    .overrideTypes<{ profile: ProfileRow | null }, { merge: false }>();
  if (error) throw new Error(error.message);
  return data?.profile ? toProfile(data.profile) : null;
}
