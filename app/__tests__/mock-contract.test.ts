// W8-50: the hand-written mocks in src/mock/*-api.ts must match the real src/api modules they stand in
// for. Screen tests swap the real module for the mock (jest.mock('@/api/games', () => require(...))),
// so a mock that drifts lets a test pass against something the app doesn't have.
//
// Two checks:
// - Types (run by `npm run typecheck`): every function a mock exports takes exactly the real one's
//   parameters and returns exactly its type. Exact on purpose: TypeScript happily accepts a function
//   with fewer parameters where one with more is expected, so a plain `satisfies` would miss a
//   missing `now`. A mock may leave out real functions no screen test uses.
// - Names (run by `npm test`): everything a mock exports is in the real module, except the test
//   helpers listed below. A renamed real function fails here until its mock is renamed too.
import * as realGames from '@/api/games';
import * as realLocations from '@/api/locations';
import * as realNotifications from '@/api/notifications';
import * as realPrivacy from '@/api/privacy';
import * as realProfile from '@/api/profile';
import * as realSafety from '@/api/safety';
import * as mockGames from '@/mock/games-api';
import * as mockLocations from '@/mock/locations-api';
import * as mockNotifications from '@/mock/notifications-api';
import * as mockPrivacy from '@/mock/privacy-api';
import * as mockProfile from '@/mock/profile-api';
import * as mockSafety from '@/mock/safety-api';

jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

// Exports that only exist for tests (fixtures and ways to drive the mock). Nothing else may be extra.
const HELPERS = {
  games: ['notifyMockChange'],
  locations: ['LOCATION_SPORTS'],
  notifications: ['mockSavedPushTokens'],
  privacy: ['resetMockDmPrivacy'],
  profile: ['MY_PROFILE'],
  safety: [],
} as const;

// ---- The type check ----

// True only when A and B are exactly the same type (optional parameters and all).
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Fn = (...args: never[]) => unknown;

// `true`, or a message saying what's wrong, which typecheck prints next to the export's name.
type Matches<M, R> = M extends Fn
  ? R extends Fn
    ? Same<Parameters<M>, Parameters<R>> extends true
      ? Same<ReturnType<M>, ReturnType<R>> extends true
        ? true
        : 'returns a different type from the real function'
      : 'takes different parameters from the real function'
    : 'is a function in the mock but not in the real module'
  : Same<M, R> extends true
    ? true
    : 'has a different type from the real export';

type Contract<Mock, Real, Helper extends PropertyKey> = {
  [K in Exclude<keyof Mock, Helper>]: K extends keyof Real
    ? Matches<Mock[K], Real[K]>
    : 'is not in the real module: rename it to match, or list it in HELPERS';
};

// Compiles only when every entry of C is `true`.
function expectMatchesReal<C extends { [K in keyof C]: true }>(): void {}

expectMatchesReal<Contract<typeof mockGames, typeof realGames, (typeof HELPERS.games)[number]>>();
expectMatchesReal<Contract<typeof mockLocations, typeof realLocations, (typeof HELPERS.locations)[number]>>();
expectMatchesReal<Contract<typeof mockNotifications, typeof realNotifications, (typeof HELPERS.notifications)[number]>>();
expectMatchesReal<Contract<typeof mockPrivacy, typeof realPrivacy, (typeof HELPERS.privacy)[number]>>();
expectMatchesReal<Contract<typeof mockProfile, typeof realProfile, (typeof HELPERS.profile)[number]>>();
expectMatchesReal<Contract<typeof mockSafety, typeof realSafety, (typeof HELPERS.safety)[number]>>();

// The checker itself, so a broken `Same` can't quietly let everything through.
expectMatchesReal<{ same: Matches<(a: string, b?: Date) => number, (a: string, b?: Date) => number> }>();
// @ts-expect-error a missing optional parameter (the `now` bug) is caught
expectMatchesReal<{ missingNow: Matches<(a: string) => number, (a: string, b?: Date) => number> }>();
// @ts-expect-error a different return type is caught
expectMatchesReal<{ wrongReturn: Matches<() => () => boolean, () => () => void> }>();
// @ts-expect-error an export the real module doesn't have is caught
expectMatchesReal<Contract<{ renamed: () => void }, { original: () => void }, never>>();

// ---- The name check ----

const PAIRS = [
  ['games', mockGames, realGames],
  ['locations', mockLocations, realLocations],
  ['notifications', mockNotifications, realNotifications],
  ['privacy', mockPrivacy, realPrivacy],
  ['profile', mockProfile, realProfile],
  ['safety', mockSafety, realSafety],
] as const;

test.each(PAIRS)('src/mock/%s-api exports only what src/api/%s has, plus its test helpers', (name, mock, real) => {
  const helpers: readonly string[] = HELPERS[name];
  const extra = Object.keys(mock).filter((key) => !(key in real) && !helpers.includes(key));
  expect(extra).toEqual([]);
  // A helper that became a real export should be checked like one, so it can't stay on the list.
  expect(helpers.filter((key) => key in real)).toEqual([]);
});

test.each(PAIRS)('every function src/mock/%s-api shares with src/api is a function in both', (_name, mock, real) => {
  for (const [key, value] of Object.entries(mock)) {
    if (key in real) expect([key, typeof value]).toEqual([key, typeof (real as Record<string, unknown>)[key]]);
  }
});
