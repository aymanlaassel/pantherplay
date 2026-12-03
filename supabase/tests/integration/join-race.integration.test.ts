import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { assert, assertEquals } from '@std/assert';

// W8-46: two players tap Join on the last spot at the same moment. join_game's row lock must let
// exactly one in and waitlist the other. pgTAP can't test this (one transaction, one session), so
// this runs against the local stack with separate signed-in clients, i.e. separate DB connections.
const ROUNDS = 8; // a missing lock would very likely overbook at least once in 8 races

Deno.test('two players joining the last spot at once: one joined, one waitlisted', async () => {
  const url = new URL(Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321');
  assert(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname),
    'Join race tests require an isolated local Supabase stack');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  assert(anonKey && serviceKey, 'Provide credentials from the local Supabase stack');
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const admin = createClient(url.origin, serviceKey, options);

  const userIds: string[] = [];
  const gameIds: string[] = [];
  async function signedInClient(): Promise<[SupabaseClient, string]> {
    const credentials = { email: `${crypto.randomUUID()}@example.test`, password: crypto.randomUUID() };
    const { data, error } = await admin.auth.admin.createUser({ ...credentials, email_confirm: true });
    assert(!error && data.user, 'Could not create a local test user');
    userIds.push(data.user.id);
    const client = createClient(url.origin, anonKey!, options);
    const result = await client.auth.signInWithPassword(credentials);
    assert(!result.error && result.data.session, 'Could not sign in a local test user');
    return [client, data.user.id];
  }

  try {
    const [host] = await signedInClient();
    const [a, aId] = await signedInClient();
    const [b, bId] = await signedInClient();
    // A basketball spot with no games in seed.sql, so create_game never finds it taken.
    const { data: location, error: locationError } = await admin.from('locations').select('id')
      .eq('campus', 'BBC').eq('name', 'Basketball Court').single();
    assertEquals(locationError, null);

    for (let round = 0; round < ROUNDS; round++) {
      // 2 spots, the host already holds one: exactly one spot left.
      const { data: gameId, error } = await host.rpc('create_game', {
        p_sport: 'basketball',
        p_location_id: location!.id,
        // Tomorrow, 2 hours apart per round: two games can't overlap at one spot.
        p_starts_at: new Date(Date.now() + 86_400_000 + round * 7_200_000).toISOString(),
        p_duration_minutes: 60,
        p_max_players: 2,
        p_skill_level: 'beginner',
      });
      assertEquals(error, null);
      gameIds.push(gameId);

      const [joinA, joinB] = await Promise.all([
        a.rpc('join_game', { p_game_id: gameId }),
        b.rpc('join_game', { p_game_id: gameId }),
      ]);
      assertEquals(joinA.error, null);
      assertEquals(joinB.error, null);
      assertEquals([joinA.data, joinB.data].sort(), ['joined', 'waitlisted'], `round ${round}`);

      // Check the database itself, not just what the RPC answered.
      const { data: rows, error: rowsError } = await admin.from('game_players')
        .select('user_id, status').eq('game_id', gameId).in('user_id', [aId, bId]);
      assertEquals(rowsError, null);
      assertEquals(rows!.map((r) => r.status).sort(), ['joined', 'waitlisted'], `round ${round}`);
      assertEquals(rows!.find((r) => r.user_id === aId)?.status, joinA.data, `round ${round}`);
      const { count } = await admin.from('game_players')
        .select('*', { count: 'exact', head: true }).eq('game_id', gameId).eq('status', 'joined');
      assertEquals(count, 2, `round ${round}: joined players must equal max_players`);
    }
  } finally {
    // Games first: deleting the host only clears host_id, it doesn't remove their games.
    if (gameIds.length) {
      const { error } = await admin.from('games').delete().in('id', gameIds);
      assert(!error, 'Could not clean up local test games');
    }
    for (const id of userIds) {
      const { error } = await admin.auth.admin.deleteUser(id);
      assert(!error || error.status === 404, 'Could not clean up a local test user');
    }
  }
});
