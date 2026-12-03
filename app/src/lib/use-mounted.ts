import { useEffect, useRef } from 'react';

// Says whether the screen is still open. Check it before going back after a slow save: if the player
// already left, a second "back" would close the screen behind it too.
export function useMounted(): () => boolean {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return () => mounted.current;
}
