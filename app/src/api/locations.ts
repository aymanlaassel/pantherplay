// The fixed list of game spots, read from the locations table.
import type { Campus } from '@/components/campus-toggle';
import { supabase } from '@/lib/supabase';

import { LOCATION_COLUMNS, toLocation, type LocationRow } from './rows';
import type { Location, SportCode } from './types';

// The spots on one campus, by name. With a sport, only the spots for that sport (W8-34): the
// `!inner` join to location_sports drops spots that have no row for it.
export async function getLocations(campus: Campus, sport?: SportCode | null): Promise<Location[]> {
  const query = sport
    ? supabase.from('locations').select(`${LOCATION_COLUMNS}, location_sports!inner (sport)`).eq('location_sports.sport', sport)
    : supabase.from('locations').select(LOCATION_COLUMNS);
  const { data, error } = await query.eq('campus', campus).order('name');
  if (error) throw new Error(error.message);
  return (data as LocationRow[]).map(toLocation);
}
