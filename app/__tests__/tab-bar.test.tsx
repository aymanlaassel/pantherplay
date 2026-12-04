import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  StyleSheet,
  type GestureResponderEvent,
  type PanResponderGestureState,
} from 'react-native';

import { TAB_BAR_HEIGHT, TabBar, badgeText, tabIndexAt, useTabBarSpace } from '@/components/tab-bar';
import { colors, typography } from '@/theme';

const mockInsets = { top: 0, right: 0, bottom: 34, left: 0 };

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => mockInsets }));
// Liquid Glass is off unless a test turns it on; GlassView is a plain view in Jest.
jest.mock('expo-glass-effect', () => {
  const { View } = jest.requireActual('react-native');
  return { GlassView: View, isLiquidGlassAvailable: jest.fn(() => false), isGlassEffectAPIAvailable: jest.fn(() => false) };
});
jest.mock('react-native-svg', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: View, Path: View, Defs: View, LinearGradient: View, Stop: View, Rect: View };
});

const ROUTES = [
  { name: 'index', title: 'Discover' },
  { name: 'map', title: 'Map' },
  { name: 'create-button', title: '+' },
  { name: 'social', title: 'Social' },
  { name: 'profile', title: 'Profile' },
];

// The same props expo-router hands to a custom tabBar.
function fakeProps(focusedIndex = 0, defaultPrevented = false) {
  const emit = jest.fn(() => ({ defaultPrevented }));
  const navigateToTab = jest.fn();
  const props = {
    state: { index: focusedIndex, routes: ROUTES.map(({ name }) => ({ key: `${name}-key`, name })) },
    descriptors: Object.fromEntries(ROUTES.map(({ name, title }) => [`${name}-key`, { options: { title } }])),
    emitter: { emit },
    navigateToTab,
    insets: mockInsets,
  } as unknown as BottomTabBarProps;
  return { props, emit, navigateToTab };
}

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never) as Record<string, unknown>;

// Accessibility settings, as the phone reports them, plus the listeners the bar subscribes with.
let reduceTransparency = false;
let reduceMotion = false;
const listeners: Record<string, (on: boolean) => void> = {};
const removeListener = jest.fn();

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(false);
  jest.mocked(isGlassEffectAPIAvailable).mockReturnValue(false);
  reduceTransparency = false;
  reduceMotion = false;
  for (const key of Object.keys(listeners)) delete listeners[key];
  removeListener.mockClear();
  jest.spyOn(PanResponder, 'create');
  jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockImplementation(async () => reduceTransparency);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => reduceMotion);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((event: string, handler: (on: boolean) => void) => {
    listeners[event] = handler;
    return { remove: removeListener };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

const glassAvailable = () => {
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(true);
  jest.mocked(isGlassEffectAPIAvailable).mockReturnValue(true);
};

// Renders the bar and lets the settings checks settle.
async function renderBar(props: BottomTabBarProps, badges?: Record<string, number>) {
  const result = await render(<TabBar {...props} badges={badges} />);
  await act(async () => {});
  return result;
}

// Gives the tabs a width, as the phone does on first layout: 4 tabs of 100.
async function layOut(width = 400) {
  await act(async () => fireEvent(screen.getByTestId('tab-bar-tabs'), 'layout', { nativeEvent: { layout: { width, height: 56 } } }));
}

const lensX = () => {
  const transform = flat(screen.getByTestId('tab-bar-lens')).transform as Record<string, number>[];
  return transform.find((step) => 'translateX' in step)?.translateX;
};

// The solid fallback: white pill and Create, no GlassView.
const expectSolid = () => {
  expect(screen.queryByTestId('tab-bar-glass')).toBeNull();
  expect(screen.queryByTestId('tab-bar-create-glass')).toBeNull();
  expect(flat(screen.getByTestId('tab-bar-pill'))).toMatchObject({ backgroundColor: colors.bg.surface });
  expect(flat(screen.getByTestId('tab-bar-create'))).toMatchObject({ backgroundColor: colors.bg.surface });
};

describe('tabs', () => {
  test('the pill holds the four tabs in order, and Create is a separate button', async () => {
    await renderBar(fakeProps().props);
    const labels = screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel);
    expect(labels).toEqual(['Discover', 'Map', 'Social', 'Profile']);
    expect(screen.getByRole('button', { name: 'Create game' })).toBeTruthy();
    // Create sits beside the pill, not inside it.
    expect(within(screen.getByTestId('tab-bar-pill')).queryByRole('button', { name: 'Create game' })).toBeNull();
    expect(within(screen.getByTestId('tab-bar-create')).getByRole('button', { name: 'Create game' })).toBeTruthy();
  });

  test('the selected tab follows the focused route, in navy; the others are gray', async () => {
    await renderBar(fakeProps(3).props); // social (index 3 in the routes, after the Create slot)
    expect(screen.getByRole('tab', { name: 'Social', selected: true })).toBeTruthy();
    for (const name of ['Discover', 'Map', 'Profile']) {
      expect(screen.getByRole('tab', { name, selected: false })).toBeTruthy();
    }
    expect(screen.getByText('Social')).toHaveStyle({ color: colors.text.primary, fontFamily: typography.Label.fontFamily });
    expect(screen.getByText('Map')).toHaveStyle({ color: colors.text.muted, fontFamily: typography.Caption.fontFamily });
  });

  test('pressing an unfocused tab emits tabPress and navigates', async () => {
    const { props, emit, navigateToTab } = fakeProps(0);
    await renderBar(props);
    await fireEvent.press(screen.getByRole('tab', { name: 'Map' }));
    expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'map-key', canPreventDefault: true });
    expect(navigateToTab).toHaveBeenCalledWith('map-key');
  });

  test('pressing the focused tab emits tabPress but does not navigate', async () => {
    const { props, emit, navigateToTab } = fakeProps(0);
    await renderBar(props);
    await fireEvent.press(screen.getByRole('tab', { name: 'Discover' }));
    expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'index-key', canPreventDefault: true });
    expect(navigateToTab).not.toHaveBeenCalled();
  });

  test('a prevented tabPress does not navigate', async () => {
    const { props, navigateToTab } = fakeProps(0, true);
    await renderBar(props);
    await fireEvent.press(screen.getByRole('tab', { name: 'Map' }));
    expect(navigateToTab).not.toHaveBeenCalled();
  });

  test('a long press emits tabLongPress', async () => {
    const { props, emit } = fakeProps(0);
    await renderBar(props);
    await fireEvent(screen.getByRole('tab', { name: 'Profile' }), 'longPress');
    expect(emit).toHaveBeenCalledWith({ type: 'tabLongPress', target: 'profile-key' });
  });
});

describe('Create', () => {
  test('opens Create game and does not navigate to a tab', async () => {
    const { props, emit, navigateToTab } = fakeProps(0);
    await renderBar(props);
    await fireEvent.press(screen.getByRole('button', { name: 'Create game' }));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/game/create');
    expect(navigateToTab).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  test('is never selected, even if its route is focused', async () => {
    await renderBar(fakeProps(2).props);
    expect(screen.getByRole('button', { name: 'Create game', selected: false })).toBeTruthy();
    expect(screen.queryByRole('tab', { selected: true })).toBeNull();
    expect(screen.queryByTestId('tab-bar-lens')).toBeNull();
  });

  test('is a round button with the navy/gold split ring', async () => {
    await renderBar(fakeProps().props);
    const create = screen.getByTestId('tab-bar-create');
    const { width, height, borderRadius } = flat(create) as { width: number; height: number; borderRadius: number };
    expect(width).toBe(height);
    expect(borderRadius).toBeGreaterThanOrEqual(width / 2);
    expect(within(create).getByTestId('tab-bar-create-ring')).toBeTruthy();
  });
});

describe('the lens', () => {
  test('appears behind the selected tab once the tabs have a width', async () => {
    await renderBar(fakeProps(1).props); // Map
    expect(screen.queryByTestId('tab-bar-lens')).toBeNull();
    await layOut();
    expect(flat(screen.getByTestId('tab-bar-lens'))).toMatchObject({ width: 100 });
    expect(screen.getByTestId('tab-bar-lens').props.pointerEvents).toBe('none');
  });

  test('slides (with a spring, on the native thread) to the tapped tab', async () => {
    // Jest can't run native-driver animations, so check where the spring is sent.
    const spring = jest.spyOn(Animated, 'spring');
    const { props } = fakeProps(0);
    const { rerender } = await renderBar(props);
    await layOut();
    spring.mockClear();
    // The navigator focuses Profile (route 4, the 4th tab).
    await rerender(<TabBar {...{ ...props, state: { ...props.state, index: 4 } }} />);
    expect(spring).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 300, useNativeDriver: true }));
  });

  test('with Reduce Motion on, it jumps instead of sliding', async () => {
    reduceMotion = true;
    const { props } = fakeProps(0);
    const { rerender } = await renderBar(props);
    await layOut();
    await rerender(<TabBar {...{ ...props, state: { ...props.state, index: 3 } }} />);
    expect(lensX()).toBe(200); // no timers run: already there
  });

  // A one-finger drag of dx points across the pill. The bar's drag handler is React Native's
  // PanResponder; this calls the callbacks the bar gave it, with the distance moved.
  async function drag(dx: number, dy = 0) {
    const config = jest.mocked(PanResponder.create).mock.calls.at(-1)?.[0];
    if (!config) throw new Error('the bar made no drag handler');
    const gesture = { dx, dy } as PanResponderGestureState;
    const event = {} as GestureResponderEvent;
    await act(async () => {
      if (!config.onMoveShouldSetPanResponder?.(event, gesture)) return;
      config.onPanResponderGrant?.(event, gesture);
      config.onPanResponderMove?.(event, gesture);
      config.onPanResponderRelease?.(event, gesture);
    });
  }

  test('dragging the lens across the pill switches to the tab it ends on', async () => {
    const { props, navigateToTab } = fakeProps(0); // Discover
    await renderBar(props);
    await layOut(); // tabs 100 wide
    await drag(230); // the lens's center ends at 280: Social
    expect(navigateToTab).toHaveBeenCalledWith('social-key');
  });

  test('a short or vertical drag is not a tab switch', async () => {
    const { props, navigateToTab } = fakeProps(0);
    await renderBar(props);
    await layOut();
    await drag(5);
    await drag(20, 80);
    expect(navigateToTab).not.toHaveBeenCalled();
  });

  test('a drag that ends on the same tab goes back without navigating', async () => {
    const { props, navigateToTab } = fakeProps(1); // Map
    await renderBar(props);
    await layOut();
    await drag(30); // center 180: still Map
    expect(navigateToTab).not.toHaveBeenCalled();
  });

  test('a drag ends on the tab under the lens', () => {
    // Tabs 100 wide: the lens's center decides.
    expect(tabIndexAt(50, 100, 4)).toBe(0);
    expect(tabIndexAt(150, 100, 4)).toBe(1);
    expect(tabIndexAt(399, 100, 4)).toBe(3);
    // Dragged past either end, it stays on the first or last tab.
    expect(tabIndexAt(-40, 100, 4)).toBe(0);
    expect(tabIndexAt(900, 100, 4)).toBe(3);
    // Before layout there's no width yet.
    expect(tabIndexAt(50, 0, 4)).toBe(0);
  });
});

describe('badge', () => {
  test('shows the count on its tab, and screen readers hear it', async () => {
    await renderBar(fakeProps().props, { social: 3 });
    expect(screen.getByTestId('tab-badge-social')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Social, 3 unread' })).toBeTruthy();
    expect(flat(screen.getByTestId('tab-badge-social'))).toMatchObject({ backgroundColor: colors.text.error });
    expect(screen.getByText('3')).toHaveStyle({ color: colors.text.inverse });
    // No other tab has one.
    for (const route of ['index', 'map', 'profile']) expect(screen.queryByTestId(`tab-badge-${route}`)).toBeNull();
  });

  test('is hidden at 0 and when there are no counts', async () => {
    const { rerender } = await renderBar(fakeProps().props, { social: 0 });
    expect(screen.queryByTestId('tab-badge-social')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Social' })).toBeTruthy();
    await rerender(<TabBar {...fakeProps().props} />);
    expect(screen.queryByTestId('tab-badge-social')).toBeNull();
  });

  test('shows 9+ above 9', async () => {
    await renderBar(fakeProps().props, { social: 12 });
    expect(screen.getByText('9+')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Social, 9+ unread' })).toBeTruthy();
  });

  test('the badge text for each count', () => {
    expect(badgeText(undefined)).toBeNull();
    expect(badgeText(0)).toBeNull();
    expect(badgeText(1)).toBe('1');
    expect(badgeText(9)).toBe('9');
    expect(badgeText(10)).toBe('9+');
    expect(badgeText(250)).toBe('9+');
  });
});

describe('Liquid Glass and the fallback', () => {
  test('on iOS 26 the pill and Create are glass, not painted', async () => {
    glassAvailable();
    await renderBar(fakeProps(1).props);
    expect(screen.getByTestId('tab-bar-glass').props.glassEffectStyle).toBe('regular');
    const createGlass = screen.getByTestId('tab-bar-create-glass');
    expect(createGlass.props.glassEffectStyle).toBe('regular');
    expect(createGlass.props.isInteractive).toBe(true);
    expect(flat(screen.getByTestId('tab-bar-pill')).backgroundColor).toBeUndefined();
    expect(flat(screen.getByTestId('tab-bar-create')).backgroundColor).toBeUndefined();
  });

  test('without Liquid Glass (iOS before 26, Android) both are solid white in the same layout', async () => {
    await renderBar(fakeProps().props);
    expectSolid();
    expect(screen.getAllByRole('tab')).toHaveLength(4);
  });

  test('on an iOS 26 beta without the glass API, both stay solid', async () => {
    jest.mocked(isLiquidGlassAvailable).mockReturnValue(true);
    await renderBar(fakeProps().props);
    expectSolid();
  });

  test('with Reduce Transparency on, both stay solid even with glass available', async () => {
    glassAvailable();
    reduceTransparency = true;
    await renderBar(fakeProps().props);
    expectSolid();
  });

  test('switches live when Reduce Transparency is toggled, and stops listening on unmount', async () => {
    glassAvailable();
    const { unmount } = await renderBar(fakeProps().props);
    expect(screen.getByTestId('tab-bar-glass')).toBeTruthy();
    await act(async () => listeners.reduceTransparencyChanged?.(true));
    expectSolid();
    await act(async () => listeners.reduceTransparencyChanged?.(false));
    expect(screen.getByTestId('tab-bar-glass')).toBeTruthy();
    await unmount();
    expect(removeListener).toHaveBeenCalledTimes(2); // Reduce Transparency and Reduce Motion
  });
});

describe('layout', () => {
  test('the bar floats over the screens, passes taps around it through, and clears the bottom safe area', async () => {
    await renderBar(fakeProps().props);
    const bar = screen.getByTestId('tab-bar');
    expect(flat(bar)).toMatchObject({ position: 'absolute', bottom: 0, flexDirection: 'row', paddingBottom: mockInsets.bottom });
    expect(flat(bar).backgroundColor).toBeUndefined();
    expect(bar.props.pointerEvents).toBe('box-none');
  });

  test('screens pad by the bar plus the bottom safe area', async () => {
    let space = 0;
    function Probe() {
      space = useTabBarSpace();
      return null;
    }
    await render(<Probe />);
    expect(space).toBe(TAB_BAR_HEIGHT + mockInsets.bottom);
    // The pill fits inside the space the screens leave.
    expect(TAB_BAR_HEIGHT).toBeGreaterThanOrEqual(44);
  });

  test('every tab and Create has at least a 44pt touch target', async () => {
    await renderBar(fakeProps().props);
    for (const tab of screen.getAllByRole('tab')) {
      expect((flat(tab) as { minHeight: number }).minHeight).toBeGreaterThanOrEqual(44);
    }
    const create = flat(screen.getByTestId('tab-bar-create')) as { width: number; height: number };
    expect(create.width).toBeGreaterThanOrEqual(44);
    expect(create.height).toBeGreaterThanOrEqual(44);
  });
});
