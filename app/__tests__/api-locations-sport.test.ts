// W8-34: getLocations with a sport asks only for the spots that are for it.
import { getLocations } from '@/api/locations';
import { supabase } from '@/lib/supabase';

const from = supabase.from as jest.Mock;

// A stand-in for one supabase.from() query: every filter returns the query, awaiting it gives `result`.
function queue(result: { data: unknown; error: { message: string } | null }) {
  const query: Record<string, unknown> = {
    then: (onDone: (r: unknown) => unknown, onFail: (e: unknown) => unknown) => Promise.resolve(result).then(onDone, onFail),
  };
  for (const name of ['select', 'eq', 'order']) query[name] = jest.fn(() => query);
  from.mockReturnValueOnce(query);
  return query as Record<'select' | 'eq' | 'order', jest.Mock>;
}

const ROW = {
  id: 'loc-1',
  campus: 'MMC',
  name: 'Tennis & Pickleball Courts',
  photo_url: null,
  latitude: 25.758,
  longitude: -80.3815,
  location_sports: [{ sport: 'tennis' }],
};

test('with a sport, joins location_sports and filters by it', async () => {
  const query = queue({ data: [ROW], error: null });
  expect(await getLocations('MMC', 'tennis')).toEqual([
    { id: 'loc-1', campus: 'MMC', name: 'Tennis & Pickleball Courts', photoUrl: null, latitude: 25.758, longitude: -80.3815 },
  ]);
  expect(query.select).toHaveBeenCalledWith(expect.stringContaining('location_sports!inner'));
  expect(query.eq).toHaveBeenCalledWith('location_sports.sport', 'tennis');
  expect(query.eq).toHaveBeenCalledWith('campus', 'MMC');
  expect(query.order).toHaveBeenCalledWith('name');
});

test('without a sport, reads every spot on the campus', async () => {
  const query = queue({ data: [], error: null });
  await getLocations('BBC', null);
  expect(query.select).toHaveBeenCalledWith(expect.not.stringContaining('location_sports'));
  expect(query.eq).toHaveBeenCalledTimes(1);
  expect(query.eq).toHaveBeenCalledWith('campus', 'BBC');
});
