// Unit tests for the Sign in with Apple revoke (W8-58). Apple is played by a fake fetch, and the
// .p8 key is a throwaway one made here, so these need no network and no real Apple secrets.
import { assert, assertEquals, assertFalse } from '@std/assert';

import {
  APPLE_CLIENT_ID, appleConfigFromEnv, appleUserId, clientSecret, revokeAppleSignIn, signedInWithApple,
  type AppleConfig,
} from './apple.ts';

const APPLE_ID = '001234.abcdef0123456789.0123';
const NOW = new Date('2026-12-04T12:00:00Z');

const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey));
const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8)).match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----`;
const config: AppleConfig = { teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: pem, clientId: APPLE_CLIENT_ID };

function b64url(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decode(part: string): Record<string, unknown> {
  return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
}
// An id_token as Apple would send it (the signature isn't checked, so any third part works).
function idToken(sub: string, aud = APPLE_CLIENT_ID): string {
  return `${b64url({ alg: 'RS256' })}.${b64url({ iss: 'https://appleid.apple.com', aud, sub })}.sig`;
}

type Call = { url: string; form: URLSearchParams };

// Plays Apple: answers auth/token and auth/revoke with the given responses, and records each call.
function fakeApple(answers: { token?: Response | (() => never); revoke?: Response }) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, form: new URLSearchParams(String(init?.body)) });
    const answer = url.endsWith('/auth/token') ? answers.token : answers.revoke;
    if (typeof answer === 'function') answer();
    return answer ?? new Response('unexpected call', { status: 599 });
  }) as typeof fetch;
  return { calls, fetcher };
}

const goodToken = () => Response.json({ access_token: 'a', refresh_token: 'refresh-1', id_token: idToken(APPLE_ID) });

function revoke(fetcher: typeof fetch) {
  return revokeAppleSignIn({ code: 'code-from-app', appleUserId: APPLE_ID, config, fetch: fetcher, now: NOW });
}

Deno.test('a good code: trades it, then revokes the refresh token', async () => {
  const { calls, fetcher } = fakeApple({ token: goodToken(), revoke: new Response(null, { status: 200 }) });
  assertEquals(await revoke(fetcher), { ok: true });

  assertEquals(calls.map((call) => call.url), ['https://appleid.apple.com/auth/token', 'https://appleid.apple.com/auth/revoke']);
  const [token, revoked] = calls.map((call) => call.form);
  assertEquals(token.get('grant_type'), 'authorization_code');
  assertEquals(token.get('code'), 'code-from-app');
  assertEquals(token.get('client_id'), 'edu.fiu.pantherplay');
  assertFalse(token.has('redirect_uri'));
  assertEquals(revoked.get('client_id'), 'edu.fiu.pantherplay');
  assertEquals(revoked.get('token'), 'refresh-1');
  assertEquals(revoked.get('token_type_hint'), 'refresh_token');
  assertEquals(revoked.get('client_secret'), token.get('client_secret'));
});

Deno.test('a refused code (used, expired or made up): no revoke, not ok', async () => {
  const { calls, fetcher } = fakeApple({ token: Response.json({ error: 'invalid_grant' }, { status: 400 }) });
  assertEquals(await revoke(fetcher), { ok: false, reason: 'code-refused' });
  assertEquals(calls.length, 1);
});

Deno.test('a code from a different Apple ID: no revoke, not ok', async () => {
  const { calls, fetcher } = fakeApple({
    token: Response.json({ refresh_token: 'refresh-1', id_token: idToken('000999.someone-else.0001') }),
  });
  assertEquals(await revoke(fetcher), { ok: false, reason: 'wrong-apple-id' });
  assertEquals(calls.length, 1);
});

Deno.test("a code for another app (aud isn't PantherPlay): not ok", async () => {
  const { fetcher } = fakeApple({ token: Response.json({ refresh_token: 'r', id_token: idToken(APPLE_ID, 'com.other.app') }) });
  assertEquals(await revoke(fetcher), { ok: false, reason: 'wrong-apple-id' });
});

Deno.test('an answer with no refresh token or a broken id_token: not ok', async () => {
  for (const body of [{ id_token: idToken(APPLE_ID) }, { refresh_token: 'r', id_token: 'not-a-jwt' }, { refresh_token: 'r' }]) {
    const { calls, fetcher } = fakeApple({ token: Response.json(body) });
    const result = await revoke(fetcher);
    assertFalse(result.ok);
    assertEquals(calls.length, 1);
  }
});

Deno.test('Apple refusing the revoke: not ok', async () => {
  const { fetcher } = fakeApple({ token: goodToken(), revoke: Response.json({ error: 'invalid_client' }, { status: 400 }) });
  assertEquals(await revoke(fetcher), { ok: false, reason: 'revoke-refused' });
});

Deno.test('Apple down or unreachable: not ok', async () => {
  const down = fakeApple({ token: new Response('oops', { status: 503 }) });
  assertEquals(await revoke(down.fetcher), { ok: false, reason: 'unreachable' });
  const offline = fakeApple({ token: () => { throw new TypeError('network error'); } });
  assertEquals(await revoke(offline.fetcher), { ok: false, reason: 'unreachable' });
});

Deno.test('the client secret is an ES256 JWT Apple accepts, signed with our key', async () => {
  const secret = await clientSecret(config, NOW);
  const [header, claims, signature] = secret.split('.');
  assertEquals(decode(header), { alg: 'ES256', kid: 'KEY1234567' });
  const iat = NOW.getTime() / 1000;
  assertEquals(decode(claims), { iss: 'TEAM123456', iat, exp: iat + 300, aud: 'https://appleid.apple.com', sub: 'edu.fiu.pantherplay' });
  const raw = Uint8Array.from(atob(signature.replace(/-/g, '+').replace(/_/g, '/').padEnd(88, '=')), (c) => c.charCodeAt(0));
  assertEquals(raw.length, 64);  // r||s, as JWT wants (not DER)
  assert(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.publicKey, raw, new TextEncoder().encode(`${header}.${claims}`)));
});

Deno.test('the key works with "\\n" typed out, as a one-line secret', async () => {
  const oneLine = { ...config, privateKey: pem.replace(/\n/g, '\\n') };
  assertEquals((await clientSecret(oneLine, NOW)).split('.').length, 3);
});

Deno.test('config: all three secrets are needed', () => {
  const env: Record<string, string> = { APPLE_TEAM_ID: 'T', APPLE_KEY_ID: 'K', APPLE_PRIVATE_KEY: 'P' };
  assertEquals(appleConfigFromEnv((name) => env[name]), { teamId: 'T', keyId: 'K', privateKey: 'P', clientId: 'edu.fiu.pantherplay' });
  for (const missing of Object.keys(env)) {
    assertEquals(appleConfigFromEnv((name) => (name === missing ? '  ' : env[name])), null);
  }
});

Deno.test('who counts as an Apple user, and their Apple ID', () => {
  const apple = { identities: [{ provider: 'apple', id: 'identity-id', identity_data: { sub: APPLE_ID } }] };
  const google = { identities: [{ provider: 'google', id: 'g', identity_data: { sub: 'g' } }], app_metadata: { providers: ['google'] } };
  assert(signedInWithApple(apple));
  assertEquals(appleUserId(apple), APPLE_ID);
  assertFalse(signedInWithApple(google));
  assertEquals(appleUserId(google), null);
  // Linked both ways, or only known from app_metadata: still Apple.
  assert(signedInWithApple({ identities: [...google.identities, ...apple.identities] }));
  assert(signedInWithApple({ identities: [], app_metadata: { providers: ['email', 'apple'] } }));
  assertEquals(appleUserId({ identities: [{ provider: 'apple', id: 'identity-id' }] }), 'identity-id');
});
