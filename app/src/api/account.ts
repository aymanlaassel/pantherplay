import { supabase } from '@/lib/supabase';

export async function deleteAccount(): Promise<void> {
  const { data, error } = await supabase.functions.invoke<{ deleted: boolean }>('delete-account');
  if (error || data?.deleted !== true) {
    throw new Error('Could not delete your account. Please try again.');
  }
}
