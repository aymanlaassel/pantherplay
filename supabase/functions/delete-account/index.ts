import { createClient } from '@supabase/supabase-js';

const url = Deno.env.get('SUPABASE_URL')!;
const authOptions = { auth: { persistSession: false, autoRefreshToken: false } };
const auth = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, authOptions).auth;
const admin = createClient(
  url,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  authOptions,
);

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

    const { error } = await admin.rpc('delete_account', { p_user_id: user.id });
    if (!error) return Response.json({ deleted: true });
  } catch {
    // Keep credentials and internal errors out of the response.
  }
  return Response.json({ message: 'Unable to delete account' }, { status: 500 });
});
