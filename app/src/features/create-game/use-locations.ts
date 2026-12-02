// Loads the fixed game spots for a campus, and only those for the sport once one is picked
// (W8-34): the list, null while loading, or 'failed'.
import { useEffect, useState } from 'react';

import { getLocations } from '@/api/locations';
import type { Location, SportCode } from '@/api/types';
import type { Campus } from '@/components/campus-toggle';

type Result = { key: string; list: Location[] | 'failed' };

export function useLocations(campus: Campus, sport: SportCode | null = null): Location[] | 'failed' | null {
  const [result, setResult] = useState<Result | null>(null);
  const key = `${campus}/${sport ?? ''}`;

  useEffect(() => {
    // Ignore the answer if the campus or sport changed while it was on its way.
    let current = true;
    getLocations(campus, sport).then(
      (list) => current && setResult({ key, list }),
      () => current && setResult({ key, list: 'failed' }),
    );
    return () => {
      current = false;
    };
  }, [campus, sport, key]);

  return result?.key === key ? result.list : null;
}
