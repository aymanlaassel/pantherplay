// Figma: Photo button (104:286). The game photo in a split border, and the back, More and share buttons over it.
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Location } from '@/api/types';
import { Icon } from '@/components/icon';
import { spotPhoto } from '@/lib/spot-photos';
import { SplitBorder } from '@/components/split-border';
import { colors, radius, space } from '@/theme';

const BORDER_WIDTH = 3;

export function PhotoHeader({ location }: { location: Location }) {
  return (
    <SplitBorder borderWidth={BORDER_WIDTH} borderRadius={radius.card} style={styles.frame}>
      <Image
        source={spotPhoto(location)}
        testID="game-photo"
        accessibilityIgnoresInvertColors
        style={styles.photo}
      />
    </SplitBorder>
  );
}

type HeaderButtonsProps = { onBack: () => void; onMore?: () => void; onShare: () => void };

// Drawn outside the page's ScrollView so the buttons stay put while it scrolls. They start in the same
// spot over the photo as before: the screen's padding plus the inset from the photo's edge.
export function HeaderButtons({ onBack, onMore, onShare }: HeaderButtonsProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.buttons, { top: insets.top + space[16] + space[12] }]}>
      <RoundButton icon="chevronLeft" label="Back" onPress={onBack} />
      <View style={styles.right}>
        {onMore ? <RoundButton icon="more" label="More" onPress={onMore} /> : null}
        <RoundButton icon="share" label="Share" onPress={onShare} />
      </View>
    </View>
  );
}

type RoundButtonProps = { icon: 'chevronLeft' | 'share' | 'more'; label: string; onPress: () => void };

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
    left: space[16] + space[12],
    right: space[16] + space[12],
    flexDirection: 'row',
    justifyContent: 'space-between',
    // Only the buttons take touches; the gap between them lets taps reach the page scrolling underneath.
    pointerEvents: 'box-none',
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
