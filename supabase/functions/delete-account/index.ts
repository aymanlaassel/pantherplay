import { createClient } from '@supabase/supabase-js';

import { appleConfigFromEnv, appleUserId, revokeAppleSignIn, signedInWithApple } from './apple.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const authOptions = { auth: { persistSession: false, autoRefreshToken: false } };
const auth = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, authOptions).auth;
const admin = createClient(
  url,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  authOptions,
);

// Removes every file in avatars/<userId>/, a page at a time, through the Storage API (which also
// deletes the stored bytes, not just the row). Returns false if Storage reports an error.
// Only files directly in the folder are removed: the app never makes subfolders. If one existed,
// delete_account would still refuse (the user owns a file) and the caller gets an error, not a loop.
async function removeAvatars(userId: string): Promise<boolean> {
  const avatars = admin.storage.from('avatars');
  for (;;) {
    const { data: entries, error } = await avatars.list(userId, { limit: 100 });
    if (error) return false;
    // Folders come back with a null id.
    const paths = (entries ?? []).filter((entry) => entry.id !== null).map((entry) => `${userId}/${entry.name}`);
    if (paths.length === 0) return true;
    const { data: removed, error: removeError } = await avatars.remove(paths);
    if (removeError) return false;
    if (!removed?.length) return true;
  }
}

const appleConfig = appleConfigFromEnv((name) => Deno.env.get(name));

// The app sends { appleAuthorizationCode } for an Apple user (W8-58). Any other body is ignored.
async function authorizationCode(request: Request): Promise<string | null> {
  try {
    const body = await request.json();
    const code = body?.appleAuthorizationCode;
    return typeof code === 'string' && code.trim() ? code.trim() : null;
  } catch {
    return null;  // no body, or not JSON
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  }

  const token = request.headers.get('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return Response.json({ message: 'Sign in required' }, { status: 401 });

  try {
    const { data: { user }, error: authError } = await auth.getUser(token);
    if (authError || !user) {
      if (authError && (!authError.status || authError.status >= 500)) {
        return Response.json({ message: 'Unable to delete account' }, { status: 500 });
      }
      return Response.json({ message: 'Sign in required' }, { status: 401 });
    }

    // Apple users: revoke their Sign in with Apple first (W8-58). If that doesn't work for any reason
    // (no code, a code from another Apple ID, Apple refusing or down, secrets not set), nothing is
    // deleted. Google users skip this.
    if (signedInWithApple(user)) {
      const code = await authorizationCode(request);
      if (!code) return Response.json({ message: 'Unable to delete account' }, { status: 400 });
      const appleId = appleUserId(user);
      if (!appleConfig || !appleId) return Response.json({ message: 'Unable to delete account' }, { status: 500 });
      const revoked = await revokeAppleSignIn({ code, appleUserId: appleId, config: appleConfig, fetch });
      if (!revoked.ok) {
        console.error(`Apple revoke failed: ${revoked.reason}`);
        return Response.json({ message: 'Unable to delete account' }, { status: revoked.reason === 'unreachable' ? 502 : 400 });
      }
    }

    // delete_account refuses while the user owns Storage files, so their photos go first (W8-52).
    if (!(await removeAvatars(user.id))) {
      return Response.json({ message: 'Unable to delete account' }, { status: 500 });
    }

    const { error } = await admin.rpc('delete_account', { p_user_id: user.id });
    if (!error) return Response.json({ deleted: true });
  } catch {
    // Keep credentials and internal errors out of the response.
  }
  return Response.json({ message: 'Unable to delete account' }, { status: 500 });
});
