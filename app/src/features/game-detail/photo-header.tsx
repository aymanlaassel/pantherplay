// Figma: Photo button (104:286). The game photo in a split border with back, More and share buttons.
import { Image, Pressable, StyleSheet, View } from 'react-native';

import type { Location } from '@/api/types';
import { Icon } from '@/components/icon';
import { spotPhoto } from '@/lib/spot-photos';
import { SplitBorder } from '@/components/split-border';
import { colors, radius, space } from '@/theme';

const BORDER_WIDTH = 3;

type PhotoHeaderProps = { location: Location; onBack: () => void; onMore?: () => void };

export function PhotoHeader({ location, onBack, onMore }: PhotoHeaderProps) {
  return (
    <SplitBorder borderWidth={BORDER_WIDTH} borderRadius={radius.card} style={styles.frame}>
      <Image
        source={spotPhoto(location)}
        testID="game-photo"
        accessibilityIgnoresInvertColors
        style={styles.photo}
      />
      <View style={styles.buttons}>
        <RoundButton icon="chevronLeft" label="Back" onPress={onBack} />
        <View style={styles.right}>
          {onMore ? <RoundButton icon="more" label="More" onPress={onMore} /> : null}
          <RoundButton icon="share" label="Share" />
        </View>
      </View>
    </SplitBorder>
  );
}

type RoundButtonProps = { icon: 'chevronLeft' | 'share' | 'more'; label: string; onPress?: () => void };

function RoundButton({ icon, label, onPress }: RoundButtonProps) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.round}>
      <Icon name={icon} color={colors.icon.active} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The border draws under its children, so the padding keeps the photo from covering it.
  frame: { padding: BORDER_WIDTH },
  photo: { width: '100%', height: 176, borderRadius: radius.card - BORDER_WIDTH },
  buttons: {
    position: 'absolute',
    top: space[12],
    left: space[12],
    right: space[12],
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  right: { flexDirection: 'row', gap: space[8] },
  round: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.bg.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
