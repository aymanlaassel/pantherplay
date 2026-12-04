// Figma: Tab bar (87:71), Tab/Item (87:70) and Button/Create (86:6), restyled for W8-65 (ADR 0011):
// a floating pill with the four tabs, a lens behind the selected tab that slides (and follows a drag)
// to the next one, and Create as its own round button to the right with the navy/gold split ring.
// On iOS 26 the pill and Create are Apple's Liquid Glass; elsewhere, and with Reduce Transparency
// on, they are solid white in the same layout.
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { SplitBorder } from '@/components/split-border';
import { colors, radius, space, typography } from '@/theme';

// The Create route keeps its slot in the layout, but the bar draws it as the separate round
// button, which opens Create game and is never selected.
const CREATE_ROUTE = 'create-button';

const TAB_ICONS: Record<string, IconName> = {
  index: 'search',
  map: 'pin',
  social: 'people',
  profile: 'person',
};

const ICON_SIZE = 24;
const LABEL_HEIGHT = 12; // typography.Caption's line height, rounded up
const PILL_PADDING = space[4];
const ITEM_PADDING = space[8];
// One tab: padding, icon, gap, label, padding. The pill adds its own padding on both sides.
const PILL_HEIGHT = PILL_PADDING + ITEM_PADDING + ICON_SIZE + space[4] + LABEL_HEIGHT + ITEM_PADDING + PILL_PADDING;
const CREATE_SIZE = PILL_HEIGHT;
const CREATE_ICON_SIZE = 28;
const BADGE_SIZE = 18;
// How much the lens stretches while it moves, then settles back: the "morph".
const LENS_STRETCH = 1.15;
// A drag shorter than this is a tap, so the tab's own press still works.
const DRAG_SLOP = 8;

// The bar's height above its bottom padding: the pill, plus a little room above it.
// shortcut: a fixed sum, so very large Dynamic Type text can make the bar taller; measure it with onLayout if that matters.
export const TAB_BAR_HEIGHT = PILL_HEIGHT + space[8];

const useBottomPadding = () => Math.max(useSafeAreaInsets().bottom, space[8]);

// The bar floats over the screens, so each tab's list adds this much bottom padding to scroll clear of it.
export const useTabBarSpace = () => TAB_BAR_HEIGHT + useBottomPadding();

// Badge counts by route name, for example { social: 3 }. 0 or missing hides the badge.
export type TabBadges = Partial<Record<string, number>>;

/** What the badge shows: nothing at 0, then the count, and "9+" above 9. */
export function badgeText(count: number | undefined): string | null {
  if (!count || count < 1) return null;
  return count > 9 ? '9+' : String(Math.floor(count));
}

/** Which tab a finger at `x` (measured from the left of the tabs) is over, clamped to the bar. */
export function tabIndexAt(x: number, tabWidth: number, tabCount: number): number {
  if (tabWidth <= 0 || tabCount <= 0) return 0;
  return Math.min(Math.max(Math.floor(x / tabWidth), 0), tabCount - 1);
}

// Reads an accessibility setting and follows it live. Starts at `initial` until the phone answers.
function useAccessibilitySetting(
  read: () => Promise<boolean>,
  event: 'reduceTransparencyChanged' | 'reduceMotionChanged',
  initial: boolean,
) {
  const [on, setOn] = useState(initial);
  useEffect(() => {
    let active = true;
    read().then(
      (value) => {
        if (active) setOn(value);
      },
      () => {}, // can't read it: keep the safe default
    );
    const subscription = AccessibilityInfo.addEventListener(event, setOn);
    return () => {
      active = false;
      subscription.remove();
    };
  }, [read, event]);
  return on;
}

const readReduceTransparency = () => AccessibilityInfo.isReduceTransparencyEnabled();
const readReduceMotion = () => AccessibilityInfo.isReduceMotionEnabled();

// Liquid Glass only on iOS 26 (the API check guards early betas) and only while Reduce Transparency is off.
// Starts solid until the setting is read, so nothing flashes.
function useGlass() {
  const reduceTransparency = useAccessibilitySetting(readReduceTransparency, 'reduceTransparencyChanged', true);
  return !reduceTransparency && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
}

type TabBarProps = BottomTabBarProps & { badges?: TabBadges };

// The tabs layout passes the badge counts (Social's unread chats); the bar only draws them.
export function TabBar({ state, descriptors, emitter, navigateToTab, badges = {} }: TabBarProps) {
  const bottomPadding = useBottomPadding();
  const glass = useGlass();
  const reduceMotion = useAccessibilitySetting(readReduceMotion, 'reduceMotionChanged', false);

  const tabs = useMemo(
    () => state.routes.filter((route) => route.name !== CREATE_ROUTE && TAB_ICONS[route.name]),
    [state.routes],
  );
  const focusedKey = state.routes[state.index]?.key;
  const focusedIndex = tabs.findIndex((route) => route.key === focusedKey);

  const [tabWidth, setTabWidth] = useState(0);
  const onTabsLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width / Math.max(tabs.length, 1);
    if (width !== tabWidth) setTabWidth(width);
  };

  // The lens: where it is, and how stretched. Both run on the native thread.
  const lensX = useAnimatedValue(0);
  const lensStretch = useAnimatedValue(1);

  // Slides the lens to a tab, stretching it on the way: the "morph". With Reduce Motion it just jumps.
  const moveLens = useCallback(
    (index: number) => {
      const target = index * tabWidth;
      if (reduceMotion) {
        lensX.setValue(target);
        lensStretch.setValue(1);
        return;
      }
      Animated.parallel([
        Animated.spring(lensX, { toValue: target, useNativeDriver: true, speed: 16, bounciness: 6 }),
        Animated.sequence([
          Animated.timing(lensStretch, { toValue: LENS_STRETCH, duration: 90, useNativeDriver: true }),
          Animated.spring(lensStretch, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 8 }),
        ]),
      ]).start();
    },
    [tabWidth, reduceMotion, lensX, lensStretch],
  );

  // Follow the selected tab whenever it (or the bar's width) changes.
  useEffect(() => {
    if (tabWidth > 0 && focusedIndex >= 0) moveLens(focusedIndex);
  }, [focusedIndex, tabWidth, moveLens]);

  // Returns whether the bar switched to that tab.
  const pressTab = useCallback(
    (index: number) => {
      const route = tabs[index];
      if (!route) return false;
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (route.key === focusedKey || event.defaultPrevented) return false;
      navigateToTab(route.key);
      return true;
    },
    [tabs, focusedKey, emitter, navigateToTab],
  );

  // Dragging sideways across the pill moves the lens under the finger; letting go picks the tab
  // the lens is over. A short or mostly vertical move stays a tap on the tab.
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, gesture) =>
          tabWidth > 0 && focusedIndex >= 0 && Math.abs(gesture.dx) > DRAG_SLOP && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderGrant: () => {
          if (!reduceMotion) Animated.spring(lensStretch, { toValue: LENS_STRETCH, useNativeDriver: true }).start();
        },
        onPanResponderMove: (_e, gesture) => {
          const max = tabWidth * (tabs.length - 1);
          lensX.setValue(Math.min(Math.max(focusedIndex * tabWidth + gesture.dx, 0), max));
        },
        onPanResponderRelease: (_e, gesture) => {
          const target = tabIndexAt(focusedIndex * tabWidth + tabWidth / 2 + gesture.dx, tabWidth, tabs.length);
          // Switching tabs moves the lens there (the effect above); otherwise it goes back.
          if (target === focusedIndex || !pressTab(target)) moveLens(focusedIndex);
        },
        onPanResponderTerminate: () => moveLens(focusedIndex),
      }),
    [tabWidth, focusedIndex, tabs.length, reduceMotion, pressTab, moveLens, lensX, lensStretch],
  );

  return (
    <View
      testID="tab-bar"
      // box-none: the see-through space around the pill and Create passes taps to the screen underneath.
      pointerEvents="box-none"
      style={[styles.bar, { paddingBottom: bottomPadding }]}>
      <View testID="tab-bar-pill" style={[styles.pill, !glass && styles.solid]} {...panResponder.panHandlers}>
        {glass && <GlassView testID="tab-bar-glass" glassEffectStyle="regular" style={styles.fill} />}
        <View testID="tab-bar-tabs" accessibilityRole="tablist" style={styles.tabs} onLayout={onTabsLayout}>
          {tabWidth > 0 && focusedIndex >= 0 && (
            <Animated.View
              testID="tab-bar-lens"
              pointerEvents="none"
              style={[
                styles.lens,
                glass ? styles.lensGlass : styles.lensSolid,
                { width: tabWidth, transform: [{ translateX: lensX }, { scaleX: lensStretch }] },
              ]}
            />
          )}
          {tabs.map((route, index) => {
            const focused = index === focusedIndex;
            const title = descriptors[route.key].options.title ?? route.name;
            const badge = badgeText(badges[route.name]);
            return (
              <Pressable
                key={route.key}
                onPress={() => {
                  pressTab(index);
                }}
                onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
                accessibilityRole="tab"
                accessibilityLabel={badge ? `${title}, ${badge} unread` : title}
                accessibilityState={{ selected: focused }}
                style={styles.item}>
                <View>
                  <Icon name={TAB_ICONS[route.name]} color={focused ? colors.icon.active : colors.icon.inactive} size={ICON_SIZE} />
                  {badge && (
                    <View testID={`tab-badge-${route.name}`} style={styles.badge}>
                      <Text style={styles.badgeText}>{badge}</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.label, focused && styles.labelActive]}>{title}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View testID="tab-bar-create" style={[styles.create, !glass && styles.solid]}>
        {glass && <GlassView testID="tab-bar-create-glass" glassEffectStyle="regular" isInteractive style={styles.fill} />}
        {/* The ring sits over the glass, and the button over both. */}
        <SplitBorder testID="tab-bar-create-ring" style={styles.fill} />
        <Pressable
          onPress={() => router.push('/game/create')}
          accessibilityRole="button"
          accessibilityLabel="Create game"
          accessibilityState={{ selected: false }}
          style={styles.createButton}>
          <Icon name="plus" color={colors.icon.active} size={CREATE_ICON_SIZE} />
        </Pressable>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingHorizontal: space[16],
    paddingTop: space[8],
  },
  pill: {
    flex: 1,
    height: PILL_HEIGHT,
    borderRadius: radius.pill,
    padding: PILL_PADDING,
  },
  // Fallback for the pill and Create: white with a soft shadow.
  solid: {
    backgroundColor: colors.bg.surface,
    shadowColor: colors.bg.brand,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  fill: { ...StyleSheet.absoluteFill, borderRadius: radius.pill },
  tabs: { flex: 1, flexDirection: 'row' },
  lens: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: radius.pill },
  // On glass the lens is a soft tint of the brand color; on the solid pill, the light navy.
  lensGlass: { backgroundColor: colors.bg.avatar, opacity: 0.6 },
  lensSolid: { backgroundColor: colors.bg.avatar },
  item: {
    flex: 1,
    minHeight: 44,
    paddingVertical: ITEM_PADDING,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
  },
  label: { ...typography.Caption, color: colors.text.muted },
  labelActive: { ...typography.Label, color: colors.text.primary },
  // shortcut: there's no badge token yet, so the badge uses the error red (red 500) and white text.
  badge: {
    position: 'absolute',
    top: -space[4],
    right: -space[8],
    minWidth: BADGE_SIZE,
    height: BADGE_SIZE,
    paddingHorizontal: space[4],
    borderRadius: radius.pill,
    backgroundColor: colors.text.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { ...typography.Caption, color: colors.text.inverse },
  create: { width: CREATE_SIZE, height: CREATE_SIZE, borderRadius: radius.pill },
  createButton: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
});
