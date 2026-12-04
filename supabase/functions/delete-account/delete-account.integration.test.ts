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

// W8-52: the avatars bucket through the real Storage API, then deleting an account that has a photo.
Deno.test('local avatars: own folder only, 5 MB and image types, and delete-account removes the photo', async () => {
  const url = new URL(Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321');
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname),
    'Account deletion tests require an isolated local Supabase stack');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  assert(anonKey && serviceKey, 'Provide credentials from the local Supabase stack');
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url.origin, serviceKey, options);
  const client = createClient(url.origin, anonKey, options);
  const avatars = client.storage.from('avatars');
  const jpeg = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });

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

    const own = await avatars.upload(`${callerId}/photo.jpg`, jpeg(1024), { contentType: 'image/jpeg' });
    assertEquals(own.error, null, 'A player can upload a photo to their own folder');
    const png = await avatars.upload(`${callerId}/photo.png`, jpeg(1024), { contentType: 'image/png' });
    assertEquals(png.error, null, 'PNG is allowed');

    const others = await avatars.upload(`${otherId}/photo.jpg`, jpeg(1024), { contentType: 'image/jpeg' });
    assert(others.error, 'A player cannot upload to another player\'s folder');
    const tooBig = await avatars.upload(`${callerId}/big.jpg`, jpeg(5 * 1024 * 1024 + 1), { contentType: 'image/jpeg' });
    assert(tooBig.error, 'A file over 5 MB is refused');
    const wrongType = await avatars.upload(`${callerId}/notes.txt`, new Blob(['hi'], { type: 'text/plain' }),
      { contentType: 'text/plain' });
    assert(wrongType.error, 'A file that is not JPEG, PNG or HEIC is refused');

    // Anyone can fetch the photo by its public URL, without signing in.
    const publicUrl = avatars.getPublicUrl(`${callerId}/photo.jpg`).data.publicUrl;
    const fetched = await fetch(publicUrl);
    assertEquals(fetched.status, 200);
    await fetched.body?.cancel();

    const deleted = await fetch(new URL('/functions/v1/delete-account', url), {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: '{}',
      redirect: 'error',
    });
    assertEquals(deleted.status, 200);
    assertEquals(await deleted.json(), { deleted: true });
    assertEquals((await admin.auth.admin.getUserById(callerId)).error?.status, 404);

    const left = await admin.storage.from('avatars').list(callerId);
    assertEquals(left.error, null);
    assertEquals(left.data, [], 'The deleted player\'s photos are removed');
    const gone = await fetch(publicUrl);
    assert(gone.status >= 400, 'The deleted photo is no longer served');
    await gone.body?.cancel();
  } finally {
    for (const id of ids) {
      await admin.storage.from('avatars').list(id).then(({ data }) =>
        data?.length ? admin.storage.from('avatars').remove(data.map((file) => `${id}/${file.name}`)) : null);
      const { error } = await admin.auth.admin.deleteUser(id);
      assert(!error || error.status === 404, 'Could not clean up a local test user');
    }
  }
});

// W8-58: an Apple user must send a fresh Apple authorization code, and the account stays if the
// revoke can't happen. The local stack has no Apple sign-in, so the user is marked as an Apple user
// through app_metadata (which only the service role can write), and has no Apple secrets set.
Deno.test('local delete-account keeps an Apple user without a code, or without the Apple secrets', async () => {
  const url = new URL(Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321');
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname),
    'Account deletion tests require an isolated local Supabase stack');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  assert(anonKey && serviceKey, 'Provide credentials from the local Supabase stack');
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url.origin, serviceKey, options);
  const client = createClient(url.origin, anonKey, options);

  const credentials = { email: `${crypto.randomUUID()}@example.test`, password: crypto.randomUUID() };
  const { data, error } = await admin.auth.admin.createUser({ ...credentials, email_confirm: true });
  assert(!error && data.user, 'Could not create a local test user');
  const id = data.user.id;
  try {
    const marked = await admin.auth.admin.updateUserById(id, { app_metadata: { providers: ['email', 'apple'] } });
    assertEquals(marked.error, null);
    const signedIn = await client.auth.signInWithPassword(credentials);
    assert(!signedIn.error && signedIn.data.session, 'Could not sign in the local caller');
    const token = signedIn.data.session.access_token;
    const { data: { user } } = await client.auth.getUser(token);
    assert(Array.isArray(user?.app_metadata.providers) && user.app_metadata.providers.includes('apple'),
      'The local user must look like an Apple user to the function');

    const call = (body: string) => fetch(new URL('/functions/v1/delete-account', url), {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body,
      redirect: 'error',
    });

    for (const body of ['{}', '', JSON.stringify({ appleAuthorizationCode: '   ' }), JSON.stringify({ appleAuthorizationCode: 42 })]) {
      const refused = await call(body);
      assertEquals(refused.status, 400, `No usable code (${body || 'empty body'}) must refuse`);
      assertEquals(await refused.json(), { message: 'Unable to delete account' });
    }
    assert((await admin.auth.admin.getUserById(id)).data.user, 'An Apple user without a code keeps their account');

    // With a code but no Apple identity or secrets here, the revoke can't happen, so nothing is deleted.
    const unconfigured = await call(JSON.stringify({ appleAuthorizationCode: 'code-from-app' }));
    assertEquals(unconfigured.status, 500);
    assertEquals(await unconfigured.json(), { message: 'Unable to delete account' });
    assert((await admin.auth.admin.getUserById(id)).data.user, 'The account stays when the revoke can\'t run');
  } finally {
    const { error } = await admin.auth.admin.deleteUser(id);
    assert(!error || error.status === 404, 'Could not clean up a local test user');
  }
});
