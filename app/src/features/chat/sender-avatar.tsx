// A sender's round photo in Chat (W8-57): their photo, their initials if they have none, or the
// generic person icon for a hidden player (null), never someone else's photo.
import { StyleSheet, View } from 'react-native';

import type { Profile } from '@/api/types';
import { Icon } from '@/components/icon';
import { InitialsAvatar } from '@/components/initials-avatar';
import { initials } from '@/lib/initials';
import { colors } from '@/theme';

export const SENDER_AVATAR_SIZE = 28;

export function SenderAvatar({ profile, size = SENDER_AVATAR_SIZE }: { profile: Profile | null; size?: number }) {
  if (profile) return <InitialsAvatar initials={initials(profile.fullName)} imageUrl={profile.avatarUrl} size={size} />;
  return (
    <View
      testID="hidden-sender-avatar"
      style={[styles.hidden, { width: size, height: size, borderRadius: size / 2 }]}>
      <Icon name="person" size={size / 2} color={colors.icon.muted} />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg.avatar },
});
