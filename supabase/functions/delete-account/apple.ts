// Sign in with Apple revocation for delete-account (W8-58). Apple requires an app that offers Sign in
// with Apple to revoke the user's Apple token when they delete their account (App Review 5.1.1(v)).
//
// Apple only revokes a token we hold, and we hold none: the app sends a fresh authorization code from
// Apple's sign-in sheet, we trade it for a refresh token (auth/token), check it belongs to this user's
// Apple ID, then revoke it (auth/revoke). Everything that talks to Apple takes `fetch` as a parameter,
// so the tests can stand in for Apple (like send-push/message.ts).
// Apple's docs: https://developer.apple.com/documentation/sign_in_with_apple/revoke_tokens

const APPLE = 'https://appleid.apple.com';
// How long the client secret is valid. Apple allows up to 6 months; one call only needs minutes.
const SECRET_LIFETIME_SECONDS = 5 * 60;
const TIMEOUT_MS = 10_000;

// The Edge Function secrets this needs (set with `supabase secrets set`, never in the repo).
export const APPLE_SECRET_NAMES = ['APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'] as const;
// Apple's client_id for a code from the iOS app is the app's bundle ID (app/app.json).
export const APPLE_CLIENT_ID = 'edu.fiu.pantherplay';

export type AppleConfig = { teamId: string; keyId: string; privateKey: string; clientId: string };

export type RevokeResult =
  | { ok: true }
  | { ok: false; reason: 'code-refused' | 'wrong-apple-id' | 'revoke-refused' | 'unreachable' };

// The parts of a Supabase user this looks at.
export type AuthUser = {
  identities?: { provider: string; id?: string; identity_data?: Record<string, unknown> }[] | null;
  app_metadata?: { providers?: unknown } | null;
};

// Null when any secret is missing: the caller must then refuse to delete an Apple user.
export function appleConfigFromEnv(get: (name: string) => string | undefined): AppleConfig | null {
  const [teamId, keyId, privateKey] = APPLE_SECRET_NAMES.map((name) => get(name)?.trim());
  if (!teamId || !keyId || !privateKey) return null;
  return { teamId, keyId, privateKey, clientId: APPLE_CLIENT_ID };
}

// True for anyone who has signed in with Apple. Either signal counts: being wrong this way only
// asks for Apple's sheet once more, being wrong the other way would skip a required revoke.
export function signedInWithApple(user: AuthUser): boolean {
  const providers = user.app_metadata?.providers;
  return Boolean(user.identities?.some((identity) => identity.provider === 'apple'))
    || (Array.isArray(providers) && providers.includes('apple'));
}

// The user's Apple ID (Apple's `sub`), or null if the account has no Apple identity.
export function appleUserId(user: AuthUser): string | null {
  const identity = user.identities?.find((entry) => entry.provider === 'apple');
  const sub = identity?.identity_data?.sub;
  if (typeof sub === 'string' && sub) return sub;
  return identity?.id || null;
}

function base64url(bytes: Uint8Array | string): string {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let binary = '';
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64url(text: string): string {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = atob(base64);
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

// The .p8 file Apple gives you is a PKCS#8 PEM. Accepts it with real line breaks or with "\n" typed
// out, since that's how a multi-line secret often ends up after `supabase secrets set`.
async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/\\n/g, '\n').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
  return await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

// The client_secret Apple asks for: a short-lived JWT signed with our Apple key (ES256).
export async function clientSecret(config: AppleConfig, now = new Date()): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: config.keyId }));
  const claims = base64url(JSON.stringify({
    iss: config.teamId,
    iat,
    exp: iat + SECRET_LIFETIME_SECONDS,
    aud: APPLE,
    sub: config.clientId,
  }));
  const key = await importPrivateKey(config.privateKey);
  // WebCrypto's ECDSA signature is already the r||s form JWT needs.
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${header}.${claims}`));
  return `${header}.${claims}.${base64url(new Uint8Array(signature))}`;
}

// The claims of Apple's id_token. Its signature isn't checked: it came straight from Apple, over
// HTTPS, in the answer to a request signed with our own key, so nobody else could have written it.
function idTokenClaims(idToken: unknown): Record<string, unknown> | null {
  if (typeof idToken !== 'string') return null;
  try {
    return JSON.parse(decodeBase64url(idToken.split('.')[1] ?? ''));
  } catch {
    return null;
  }
}

function post(fetcher: typeof fetch, path: string, fields: Record<string, string>): Promise<Response> {
  return fetcher(`${APPLE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

// Trades the app's authorization code for a refresh token, checks it's this user's Apple ID, then
// revokes it. Only { ok: true } means Apple let go of PantherPlay; anything else must stop the deletion.
export async function revokeAppleSignIn(options: {
  code: string;
  appleUserId: string;
  config: AppleConfig;
  fetch: typeof fetch;
  now?: Date;
}): Promise<RevokeResult> {
  const { code, config, fetch: fetcher } = options;
  const secret = await clientSecret(config, options.now);
  try {
    // No redirect_uri: the code came from the app, not a web sign-in.
    const tokenResponse = await post(fetcher, '/auth/token', {
      grant_type: 'authorization_code',
      code,
      client_id: config.clientId,
      client_secret: secret,
    });
    if (!tokenResponse.ok) {
      await tokenResponse.body?.cancel();
      return { ok: false, reason: tokenResponse.status >= 500 ? 'unreachable' : 'code-refused' };
    }
    const tokens = await tokenResponse.json();
    if (typeof tokens?.refresh_token !== 'string' || !tokens.refresh_token) return { ok: false, reason: 'code-refused' };

    // A code from a different Apple ID (someone else's phone) must not count as this user's.
    const claims = idTokenClaims(tokens.id_token);
    if (!claims || claims.sub !== options.appleUserId || claims.aud !== config.clientId) {
      return { ok: false, reason: 'wrong-apple-id' };
    }

    const revokeResponse = await post(fetcher, '/auth/revoke', {
      client_id: config.clientId,
      client_secret: secret,
      token: tokens.refresh_token,
      token_type_hint: 'refresh_token',
    });
    await revokeResponse.body?.cancel();
    return revokeResponse.ok ? { ok: true } : { ok: false, reason: 'revoke-refused' };
  } catch {
    // Network error, timeout or a body that isn't JSON.
    return { ok: false, reason: 'unreachable' };
  }
}
