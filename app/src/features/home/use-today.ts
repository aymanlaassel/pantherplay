import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

import { dayStart } from './search-and-day';

// Midnight at the start of today. Moves on when the day changes: at midnight, when the app comes back
// to the front, and when Discover is opened again. The day chips and the filter share it, so they
// can't disagree about which day a chip means.
export function useToday(): Date {
  const [today, setToday] = useState(() => dayStart(0));

  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout>;
      const refresh = () => {
        const next = dayStart(0);
        setToday((prev) => (prev.getTime() === next.getTime() ? prev : next));
        clearTimeout(timer);
        timer = setTimeout(refresh, dayStart(1).getTime() - Date.now() + 1000);
      };
      refresh();
      const listener = AppState.addEventListener('change', (state) => {
        if (state === 'active') refresh();
      });
      return () => {
        clearTimeout(timer);
        listener.remove();
      };
    }, []),
  );

  return today;
}
