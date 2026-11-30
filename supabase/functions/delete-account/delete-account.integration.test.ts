import { createClient } from '@supabase/supabase-js';
import { assert, assertEquals } from '@std/assert';

Deno.test('local delete-account verifies the session and deletes only its owner', async () => {
  const url = new URL(Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321');
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname),
    'Account deletion tests require an isolated local Supabase stack');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  assert(anonKey && serviceKey, 'Provide credentials from the local Supabase stack');
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url.origin, serviceKey, options);
  const client = createClient(url.origin, anonKey, options);
  const endpoint = new URL('/functions/v1/delete-account', url);

  function request(token?: string, userId?: string) {
    return fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: anonKey!,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ userId }),
      redirect: 'error',
    });
  }

  const ids: string[] = [];
  try {
    for (let i = 0; i < 2; i++) {
      const credentials = { email: `${crypto.randomUUID()}@example.test`, password: crypto.randomUUID() };
      const { data, error } = await admin.auth.admin.createUser({ ...credentials, email_confirm: true });
      assert(!error && data.user, 'Could not create a local test user');
      ids.push(data.user.id);
      if (i === 0) {
        const result = await client.auth.signInWithPassword(credentials);
        assert(!result.error && result.data.session, 'Could not sign in the local caller');
      }
    }
    const [callerId, otherId] = ids;
    const { data: { session } } = await client.auth.getSession();
    assert(session);

    for (const token of [undefined, 'invalid-token']) {
      const rejected = await request(token, otherId);
      assertEquals(rejected.status, 401);
      assertEquals(await rejected.json(), { message: 'Sign in required' });
    }

    const direct = await client.rpc('delete_account', { p_user_id: otherId });
    assert(direct.error, 'Signed-in clients must be denied direct RPC access');
    assert((await admin.auth.admin.getUserById(callerId)).data.user);
    assert((await admin.auth.admin.getUserById(otherId)).data.user);

    const deleted = await request(session.access_token, otherId);
    assertEquals(deleted.status, 200);
    assertEquals(await deleted.json(), { deleted: true });
    assertEquals((await admin.auth.admin.getUserById(callerId)).error?.status, 404);
    assert((await admin.auth.admin.getUserById(otherId)).data.user);
    const profile = await admin.from('profiles').select('id').eq('id', callerId).maybeSingle();
    assertEquals(profile.error, null);
    assertEquals(profile.data, null);

    const refresh = await client.auth.refreshSession({ refresh_token: session.refresh_token });
    assert(refresh.error, 'Deleted accounts must not be able to refresh a session');
    const repeated = await request(session.access_token);
    assertEquals(repeated.status, 401);
    await repeated.body?.cancel();
  } finally {
    for (const id of ids) {
      const { error } = await admin.auth.admin.deleteUser(id);
      assert(!error || error.status === 404, 'Could not clean up a local test user');
    }
  }
});
