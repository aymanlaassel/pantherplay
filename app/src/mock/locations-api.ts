// A stand-in for src/api/locations.ts that returns the mock spots, for screen tests.
// In a test: jest.mock('@/api/locations', () => require('@/mock/locations-api'));
import { delay } from '@/api/delay';
import type { Location, SportCode } from '@/api/types';
import type { Campus } from '@/components/campus-toggle';

import { BBC_FIELD, FIELD, LOCATIONS, LONG_NAME, REC } from './locations';

// Which sports each mock spot is for, like the location_sports table (W8-34).
export const LOCATION_SPORTS: Record<string, SportCode[]> = {
  [FIELD.id]: ['soccer', 'flag_football'],
  [REC.id]: ['basketball', 'volleyball'],
  [BBC_FIELD.id]: ['soccer', 'flag_football'],
  [LONG_NAME.id]: ['soccer'],
};

export async function getLocations(campus: Campus, sport?: SportCode | null): Promise<Location[]> {
  await delay();
  return LOCATIONS.filter((l) => l.campus === campus && (!sport || LOCATION_SPORTS[l.id]?.includes(sport)));
}
