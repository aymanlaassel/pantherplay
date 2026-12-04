// A direct chat's header title (W8-57, Felipe's chat mockup): the other person's photo and name.
// Until their profile loads (or if it fails) it shows the chat's title with its initials.
import { StyleSheet, Text, View } from 'react-native';

import { HIDDEN_PLAYER_NAME } from '@/api/rows';
import type { Profile } from '@/api/types';
import { colors, space, typography } from '@/theme';

import { SenderAvatar } from './sender-avatar';

const SIZE = 32;

export function ChatTitle({ title, partner }: { title: string; partner: Profile | null | undefined }) {
  const shown = partner !== undefined ? partner : title === HIDDEN_PLAYER_NAME ? null : { id: '', fullName: title, avatarUrl: null, campus: null };
  return (
    <View style={styles.row}>
      <SenderAvatar profile={shown} size={SIZE} />
      <Text style={styles.name} numberOfLines={1}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8], flexShrink: 1 },
  name: { ...typography['Body/Strong'], color: colors.text.primary, flexShrink: 1 },
});
