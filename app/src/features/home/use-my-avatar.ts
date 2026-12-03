// The signed-in player's name and photo, for the avatar in the Home header (W8-40).
// null until it loads, or if it fails: the header then keeps its generic person icon.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { getProfile } from '@/api/profile';
import type { Profile } from '@/api/types';

export type MyAvatar = Pick<Profile, 'fullName' | 'avatarUrl'>;

export function useMyAvatar(): MyAvatar | null {
  const [avatar, setAvatar] = useState<MyAvatar | null>(null);

  // Re-load on every focus, so a new photo (Edit profile, W8-39) shows when you come back.
  useFocusEffect(
    useCallback(() => {
      let current = true;
      getProfile().then(
        ({ fullName, avatarUrl }) => current && setAvatar({ fullName, avatarUrl }),
        () => undefined,  // keep whatever was shown; the person icon if nothing loaded yet
      );
      return () => {
        current = false;
      };
    }, []),
  );

  return avatar;
}
