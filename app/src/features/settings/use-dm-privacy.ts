// Loads and saves "Who can message me" for the Settings screen.
import { useEffect, useState } from 'react';

import { getDmPrivacy, setDmPrivacy } from '@/api/privacy';
import type { DmPrivacy } from '@/api/types';

export const DM_PRIVACY_LABELS: Record<DmPrivacy, string> = { friends: 'Friends only', everyone: 'Everyone' };

export function useDmPrivacy() {
  // null until it has loaded (or if loading failed).
  const [value, setValue] = useState<DmPrivacy | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let current = true;
    getDmPrivacy().then(
      (loaded) => current && setValue(loaded),
      () => undefined, // the row just shows no value; the setting stays as saved in the database
    );
    return () => {
      current = false;
    };
  }, []);

  // Shows the new choice straight away, and puts the old one back if saving fails.
  const choose = async (next: DmPrivacy) => {
    const previous = value;
    setValue(next);
    setSaveFailed(false);
    try {
      await setDmPrivacy(next);
    } catch {
      setValue(previous);
      setSaveFailed(true);
    }
  };

  return { value, choose, saveFailed } as const;
}
