// Figma: Tab bar (87:71), Tab/Item (87:70) and Button/Create (86:6). The app's bottom navigation:
// a floating white pill, gray tabs, the selected tab in navy with a gold dot, and a raised navy [+].
// On iOS 26 the pill is Apple's Liquid Glass (Figma W8-54) and every tab is navy.
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { colors, radius, space, typography } from '@/theme';

// The [+] is a route so the layout keeps its slot, but it opens Create game and is never selected.
const CREATE_ROUTE = 'create-button';
const CREATE_LABEL = 'Post';

const TAB_ICONS: Record<string, IconName> = {
  index: 'search',
  map: 'pin',
  social: 'people',
  profile: 'person',
};

const ICON_SIZE = 24;
const CREATE_SIZE = 56;
const CREATE_ICON_SIZE = 28;
// How far the [+] circle pokes above the pill.
const CREATE_RAISE = space[16];
const DOT_SIZE = 5;
const LABEL_HEIGHT = 12; // typography.Label's line height

// The bar's height above its bottom padding, added up from the styles below: room for the raised [+],
// then one tab (top padding, icon, gap, label, gap, dot) and the pill's bottom padding.
// shortcut: a fixed sum, so very large Dynamic Type text can make the bar taller; measure it with onLayout if that matters.
export const TAB_BAR_HEIGHT =
  CREATE_RAISE + space[4] + space[12] + ICON_SIZE + space[4] + LABEL_HEIGHT + space[4] + DOT_SIZE + space[8];

const useBottomPadding = () => Math.max(useSafeAreaInsets().bottom, space[8]);

// The bar floats over the screens, so each tab's list adds this much bottom padding to scroll clear of it.
export const useTabBarSpace = () => TAB_BAR_HEIGHT + useBottomPadding();

// Liquid Glass only on iOS 26 (the API check guards early betas) and only while Reduce Transparency is off.
// Starts on the solid pill until the setting is read, so nothing flashes.
function useGlass() {
  const [reduceTransparency, setReduceTransparency] = useState(true);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then(
      (on) => {
        if (active) setReduceTransparency(on);
      },
      () => {}, // can't read it: stay solid
    );
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduceTransparency);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return !reduceTransparency && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
}

export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const bottomPadding = useBottomPadding();
  const glass = useGlass();
  // On glass every tab is navy; the selected one is told apart by its bolder label and the gold dot.
  const iconColor = (focused: boolean) => (glass || focused ? colors.icon.active : colors.icon.muted);
  const labelStyle = glass ? styles.labelGlass : styles.label;

  return (
    <View
      testID="tab-bar"
      accessibilityRole="tablist"
      // box-none: the see-through space around the pill passes taps to the screen underneath.
      pointerEvents="box-none"
      style={[styles.bar, { paddingBottom: bottomPadding }]}>
      <View testID="tab-bar-pill" style={[styles.pill, !glass && styles.pillSolid]}>
        {/* The glass sits behind the tabs rather than holding them, so it can't clip the raised [+]. */}
        {glass && <GlassView testID="tab-bar-glass" glassEffectStyle="regular" style={styles.glass} />}
        {state.routes.map((route, index) => {
          if (route.name === CREATE_ROUTE) {
            return (
              <View key={route.key} style={styles.createSlot}>
                <Pressable
                  onPress={() => router.push('/game/create')}
                  accessibilityRole="button"
                  accessibilityLabel="Create game"
                  accessibilityState={{ selected: false }}
                  style={styles.create}>
                  <Icon name="plus" color={colors.icon.inverse} size={CREATE_ICON_SIZE} />
                </Pressable>
                <Text style={labelStyle}>{CREATE_LABEL}</Text>
              </View>
            );
          }

          const icon = TAB_ICONS[route.name];
          if (!icon) return null;

          const focused = index === state.index;
          const label = descriptors[route.key].options.title ?? route.name;

          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigateToTab(route.key);
          };

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
              style={styles.item}>
              <Icon name={icon} color={iconColor(focused)} size={ICON_SIZE} />
              <Text style={[labelStyle, focused && styles.labelActive]}>{label}</Text>
              {/* Always laid out, so labels don't shift when the selected tab changes. */}
              <View testID={`tab-dot-${route.name}`} style={[styles.dot, focused && styles.dotActive]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The bar floats over the bottom of the screens so they scroll under the glass;
  // each tab's list pads its bottom with useTabBarSpace() so its last item can clear the bar.
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space[16],
    paddingTop: CREATE_RAISE + space[4],
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderRadius: radius.pill,
    paddingHorizontal: space[8],
    paddingBottom: space[8],
  },
  glass: { ...StyleSheet.absoluteFill, borderRadius: radius.pill },
  pillSolid: {
    backgroundColor: colors.bg.surface,
    shadowColor: colors.bg.brand,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  item: {
    flex: 1,
    minHeight: 44,
    paddingTop: space[12],
    alignItems: 'center',
    gap: space[4],
  },
  label: { ...typography.Caption, color: colors.text.muted },
  labelGlass: { ...typography.Caption, color: colors.text.primary },
  labelActive: { ...typography.Label, color: colors.text.primary },
  dot: { width: DOT_SIZE, height: DOT_SIZE, borderRadius: radius.pill },
  dotActive: { backgroundColor: colors.brand.gold },
  // The circle is pulled up so it rises above the top edge of the pill.
  createSlot: { flex: 1, alignItems: 'center', gap: space[4], marginTop: -CREATE_RAISE },
  create: {
    width: CREATE_SIZE,
    height: CREATE_SIZE,
    borderRadius: radius.pill,
    backgroundColor: colors.bg.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
