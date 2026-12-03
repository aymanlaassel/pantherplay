// Figma: Screen/Home header. Greeting on the left, notifications and avatar on the right.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { InitialsAvatar } from '@/components/initials-avatar';
import { SplitBorder } from '@/components/split-border';
import { initials } from '@/lib/initials';
import { colors, space, typography } from '@/theme';

import { Icon } from '@/components/icon';

import type { MyAvatar } from './use-my-avatar';

const AVATAR_SIZE = 48;
const RING_WIDTH = 3;

type HomeHeaderProps = {
  name: string;
  hasUnread: boolean;
  onBellPress: () => void;
  // Your photo or initials (W8-40); null shows the generic person icon until it loads.
  me?: MyAvatar | null;
  onAvatarPress?: () => void;
};

export function greetingFor(hour: number): string {
  if (hour < 12) return 'Good morning,';
  return hour < 17 ? 'Good afternoon,' : 'Good evening,';
}

export function HomeHeader({ name, hasUnread, onBellPress, me = null, onAvatarPress }: HomeHeaderProps) {
  return (
    <View style={styles.row}>
      <View>
        <Text style={styles.greeting}>{greetingFor(new Date().getHours())}</Text>
        <Text style={styles.name}>{name}</Text>
      </View>
      <View style={styles.actions}>
        <Pressable onPress={onBellPress} accessibilityRole="button" accessibilityLabel="Notifications" style={styles.bell}>
          <Icon name="bell" color={colors.icon.active} />
          {hasUnread ? <View testID="unread-dot" style={styles.dot} /> : null}
        </Pressable>
        <Pressable onPress={onAvatarPress} accessibilityRole="button" accessibilityLabel="Your profile">
          <SplitBorder borderWidth={RING_WIDTH} style={styles.avatar}>
            {me ? (
              <InitialsAvatar
                initials={initials(me.fullName)}
                imageUrl={me.avatarUrl}
                size={AVATAR_SIZE - RING_WIDTH * 2}
              />
            ) : (
              <Icon name="person" color={colors.icon.active} />
            )}
          </SplitBorder>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  greeting: { ...typography['Body/Medium'], color: colors.text.muted },
  name: { ...typography['Display/Name'], color: colors.text.primary },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  bell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 10, right: 11, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand.gold },
  avatar: { width: AVATAR_SIZE, height: AVATAR_SIZE, alignItems: 'center', justifyContent: 'center' },
});
