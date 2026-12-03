import { render, screen } from '@testing-library/react-native';

import type { Game, Location } from '@/api/types';
import { PhotoHeader } from '@/features/game-detail/photo-header';
import { GameCard } from '@/features/home/game-card';
import { PLACEHOLDER_PHOTO, SPOT_PHOTOS, spotPhoto } from '@/lib/spot-photos';
import { mockGames, resetMockGames } from '@/mock/games';

// The seeded spots (supabase/migrations/20261107220845_reference_data.sql) that have a photo.
// MMC Basketball Courts 1 and 2 don't have one yet.
const SPOTS: Pick<Location, 'campus' | 'name'>[] = [
  { campus: 'MMC', name: 'Basketball Court 3' },
  { campus: 'MMC', name: 'Basketball Court 4' },
  { campus: 'MMC', name: 'Soccer & Flag Football Field' },
  { campus: 'MMC', name: 'Soccer Field 2' },
  { campus: 'MMC', name: 'Volleyball Court' },
  { campus: 'MMC', name: 'Tennis & Pickleball Courts' },
  { campus: 'BBC', name: 'Basketball Court' },
  { campus: 'BBC', name: 'Soccer & Flag Football Field' },
  { campus: 'BBC', name: 'Volleyball Court' },
  { campus: 'BBC', name: 'Tennis & Pickleball Courts' },
];

const TENNIS: Location = {
  id: 'loc-tennis',
  campus: 'MMC',
  name: 'Tennis & Pickleball Courts',
  photoUrl: null,
  latitude: 25.758,
  longitude: -80.3815,
};
const UNKNOWN: Location = { ...TENNIS, id: 'loc-new', name: 'A Spot With No Photo' };

// A mock game moved to the given spot.
function gameAt(location: Location): Game {
  resetMockGames();
  const record = mockGames()[0];
  return {
    ...record,
    location,
    spotsFilled: 1,
    hostGamesCount: 1,
    isHost: false,
    myStatus: null,
    waitlistPosition: null,
  };
}

test('every spot with a photo has its own', () => {
  for (const spot of SPOTS) {
    expect(spotPhoto(spot)).not.toBe(PLACEHOLDER_PHOTO);
  }
  // No two spots share a photo.
  expect(new Set(SPOTS.map((spot) => spotPhoto(spot))).size).toBe(SPOTS.length);
  expect(Object.keys(SPOT_PHOTOS)).toHaveLength(SPOTS.length);
});

test('the same name on the other campus is a different photo', () => {
  expect(spotPhoto({ campus: 'MMC', name: 'Volleyball Court' })).not.toBe(
    spotPhoto({ campus: 'BBC', name: 'Volleyball Court' }),
  );
});

test('a spot without a photo falls back to the placeholder', () => {
  expect(spotPhoto({ campus: 'MMC', name: 'Basketball Court 1' })).toBe(PLACEHOLDER_PHOTO);
  expect(spotPhoto({ campus: 'MMC', name: 'Basketball Court 2' })).toBe(PLACEHOLDER_PHOTO);
  expect(spotPhoto(UNKNOWN)).toBe(PLACEHOLDER_PHOTO);
});

test('the game card shows the spot photo', async () => {
  await render(<GameCard game={gameAt(TENNIS)} onPress={() => {}} />);
  expect(screen.getByTestId('game-photo').props.source).toBe(SPOT_PHOTOS['MMC/Tennis & Pickleball Courts']);
});

test('the game card falls back to the placeholder', async () => {
  await render(<GameCard game={gameAt(UNKNOWN)} onPress={() => {}} />);
  expect(screen.getByTestId('game-photo').props.source).toBe(PLACEHOLDER_PHOTO);
});

test('the game detail header shows the spot photo', async () => {
  await render(<PhotoHeader location={TENNIS} onBack={() => {}} />);
  expect(screen.getByTestId('game-photo').props.source).toBe(SPOT_PHOTOS['MMC/Tennis & Pickleball Courts']);
});

test('the game detail header falls back to the placeholder', async () => {
  await render(<PhotoHeader location={UNKNOWN} onBack={() => {}} />);
  expect(screen.getByTestId('game-photo').props.source).toBe(PLACEHOLDER_PHOTO);
});
