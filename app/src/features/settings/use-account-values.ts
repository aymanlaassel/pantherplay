// The real values Settings shows next to Sports & levels, Home campus and Notifications (W8-38).
// Each is undefined until it loads (the row then shows no value), and loads again whenever Settings
// comes back into view: after editing sports or campus, or after visiting the phone's settings.
import { getPermissionsAsync, IosAuthorizationStatus } from 'expo-notifications';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getMyCampus, getMySports } from '@/api/profile';

export type AccountValues = {
  sports: string | undefined;  // "1 sport", "3 sports", or "None"
  campus: string | undefined;  // "MMC", "BBC", or "Not set"
  notifications: string | undefined;  // "On" or "Off", from the phone's permission
};

export const sportsLabel = (count: number) => (count === 0 ? 'None' : `${count} ${count === 1 ? 'sport' : 'sports'}`);

// On when the phone lets PantherPlay send notifications (iOS "provisional" counts too).
export async function notificationsLabel(): Promise<string> {
  const { granted, ios } = await getPermissionsAsync();
  const provisional = ios?.status === IosAuthorizationStatus.PROVISIONAL;
  return granted || provisional ? 'On' : 'Off';
}

export function useAccountValues(): AccountValues {
  const [sports, setSports] = useState<string>();
  const [campus, setCampus] = useState<string>();
  const [notifications, setNotifications] = useState<string>();

  const load = useCallback(() => {
    let current = true;
    // Each one on its own, so one failing doesn't hide the others. A failure keeps the last value.
    getMySports().then((list) => current && setSports(sportsLabel(list.length)), () => undefined);
    getMyCampus().then((value) => current && setCampus(value ?? 'Not set'), () => undefined);
    notificationsLabel().then((value) => current && setNotifications(value), () => undefined);
    return () => {
      current = false;
    };
  }, []);

  useFocusEffect(load);

  // Coming back from the phone's settings doesn't change focus, only the app's state.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') notificationsLabel().then(setNotifications, () => undefined);
    });
    return () => subscription.remove();
  }, []);

  return { sports, campus, notifications };
}
