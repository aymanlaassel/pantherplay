import { supabase } from '@/lib/supabase';

export async function deleteAccount(appleAuthorizationCode?: string): Promise<void> {
  const { data, error } = appleAuthorizationCode === undefined
    ? await supabase.functions.invoke<{ deleted: boolean }>('delete-account')
    : await supabase.functions.invoke<{ deleted: boolean }>('delete-account', { body: { appleAuthorizationCode } });
  if (error || data?.deleted !== true) {
    throw new Error('Could not delete your account. Please try again.');
  }
}
