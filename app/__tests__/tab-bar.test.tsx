import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { TabBar } from '@/components/tab-bar';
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
  return { __esModule: true, default: View, Path: View };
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

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never);

// Reduce Transparency, as the phone reports it, plus the listener the bar subscribes with.
let reduceTransparency = false;
let onReduceTransparencyChanged: ((on: boolean) => void) | undefined;
const removeListener = jest.fn();

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(false);
  jest.mocked(isGlassEffectAPIAvailable).mockReturnValue(false);
  reduceTransparency = false;
  onReduceTransparencyChanged = undefined;
  removeListener.mockClear();
  jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockImplementation(async () => reduceTransparency);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((event: string, handler: (on: boolean) => void) => {
    if (event === 'reduceTransparencyChanged') onReduceTransparencyChanged = handler;
    return { remove: removeListener };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

const glassAvailable = () => {
  jest.mocked(isLiquidGlassAvailable).mockReturnValue(true);
  jest.mocked(isGlassEffectAPIAvailable).mockReturnValue(true);
};

// The solid pill: white, no GlassView, today's gray inactive tabs.
const expectSolidPill = () => {
  expect(screen.queryByTestId('tab-bar-glass')).toBeNull();
  expect(flat(screen.getByTestId('tab-bar-pill'))).toMatchObject({ backgroundColor: colors.bg.surface });
  expect(screen.getByText('Map')).toHaveStyle({ color: colors.text.muted });
};

test('renders the five items in order', async () => {
  await render(<TabBar {...fakeProps().props} />);
  const labels = screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel);
  expect(labels).toEqual(['Discover', 'Map', 'Social', 'Profile']);
  expect(screen.getByRole('button', { name: 'Create game' })).toBeTruthy();
});

test('selected state follows the focused route', async () => {
  await render(<TabBar {...fakeProps(3).props} />);
  expect(screen.getByRole('tab', { name: 'Social', selected: true })).toBeTruthy();
  for (const name of ['Discover', 'Map', 'Profile']) {
    expect(screen.getByRole('tab', { name, selected: false })).toBeTruthy();
  }
  expect(screen.getByText('Social')).toHaveStyle({ color: colors.text.primary });
  expect(screen.getByText('Map')).toHaveStyle({ color: colors.text.muted });
});

test('only the selected tab shows the gold dot', async () => {
  await render(<TabBar {...fakeProps(1).props} />);
  const dotColor = (route: string) =>
    (flat(screen.getByTestId(`tab-dot-${route}`)) as { backgroundColor?: string }).backgroundColor;
  expect(dotColor('map')).toBe(colors.brand.gold);
  for (const route of ['index', 'social', 'profile']) expect(dotColor(route)).toBeUndefined();
});

test('the bar is a white floating pill with a navy [+] labelled Post', async () => {
  await render(<TabBar {...fakeProps().props} />);
  expect(flat(screen.getByTestId('tab-bar-pill'))).toMatchObject({ backgroundColor: colors.bg.surface });
  expect(flat(screen.getByRole('button', { name: 'Create game' }))).toMatchObject({ backgroundColor: colors.bg.brand });
  expect(screen.getByText('Post')).toBeTruthy();
});

test('pressing an unfocused tab emits tabPress and navigates', async () => {
  const { props, emit, navigateToTab } = fakeProps(0);
  await render(<TabBar {...props} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Map' }));
  expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'map-key', canPreventDefault: true });
  expect(navigateToTab).toHaveBeenCalledWith('map-key');
});

test('pressing the focused tab emits tabPress but does not navigate', async () => {
  const { props, emit, navigateToTab } = fakeProps(0);
  await render(<TabBar {...props} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Discover' }));
  expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'index-key', canPreventDefault: true });
  expect(navigateToTab).not.toHaveBeenCalled();
});

test('a prevented tabPress does not navigate', async () => {
  const { props, navigateToTab } = fakeProps(0, true);
  await render(<TabBar {...props} />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Map' }));
  expect(navigateToTab).not.toHaveBeenCalled();
});

test('[+] pushes Create game and does not navigate to a tab', async () => {
  const { props, emit, navigateToTab } = fakeProps(0);
  await render(<TabBar {...props} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Create game' }));
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith('/game/create');
  expect(navigateToTab).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
});

test('[+] is never selected, even if its route is focused', async () => {
  await render(<TabBar {...fakeProps(2).props} />);
  expect(screen.getByRole('button', { name: 'Create game', selected: false })).toBeTruthy();
  expect(screen.queryByRole('tab', { selected: true })).toBeNull();
});

test('the bar floats over the screens, passes taps around the pill through, and clears the bottom safe area', async () => {
  await render(<TabBar {...fakeProps().props} />);
  const bar = screen.getByTestId('tab-bar');
  const style = flat(bar) as { position?: string; bottom?: number; paddingBottom?: number; backgroundColor?: string };
  expect(style).toMatchObject({ position: 'absolute', bottom: 0, paddingBottom: mockInsets.bottom });
  expect(style.backgroundColor).toBeUndefined();
  expect(bar.props.pointerEvents).toBe('box-none');
});

describe('Liquid Glass', () => {
  test('draws the pill with GlassView when Liquid Glass is available and Reduce Transparency is off', async () => {
    glassAvailable();
    await render(<TabBar {...fakeProps(1).props} />);
    const glass = await screen.findByTestId('tab-bar-glass');
    expect(glass.props.glassEffectStyle).toBe('regular');
    // The see-through glass replaces the white fill and shadow.
    expect((flat(screen.getByTestId('tab-bar-pill')) as { backgroundColor?: string }).backgroundColor).toBeUndefined();
    // On glass every label is navy; the selected one is bolder and keeps its gold dot.
    for (const label of ['Discover', 'Map', 'Social', 'Profile', 'Post']) {
      expect(screen.getByText(label)).toHaveStyle({ color: colors.text.primary });
    }
    expect(screen.getByText('Map')).toHaveStyle({ fontFamily: typography.Label.fontFamily });
    expect(screen.getByText('Social')).toHaveStyle({ fontFamily: typography.Caption.fontFamily });
    expect((flat(screen.getByTestId('tab-dot-map')) as { backgroundColor?: string }).backgroundColor).toBe(colors.brand.gold);
    // The [+] is unchanged.
    expect(flat(screen.getByRole('button', { name: 'Create game' }))).toMatchObject({ backgroundColor: colors.bg.brand });
  });

  test('keeps the solid pill when Liquid Glass is not available', async () => {
    await render(<TabBar {...fakeProps().props} />);
    await act(async () => {}); // let the Reduce Transparency check settle
    expectSolidPill();
  });

  test('keeps the solid pill on an iOS 26 beta without the glass API', async () => {
    jest.mocked(isLiquidGlassAvailable).mockReturnValue(true);
    await render(<TabBar {...fakeProps().props} />);
    await act(async () => {});
    expectSolidPill();
  });

  test('keeps the solid pill when Reduce Transparency is on, even with glass available', async () => {
    glassAvailable();
    reduceTransparency = true;
    await render(<TabBar {...fakeProps().props} />);
    await act(async () => {});
    expectSolidPill();
  });

  test('switches live when Reduce Transparency is toggled, and stops listening on unmount', async () => {
    glassAvailable();
    const { unmount } = await render(<TabBar {...fakeProps().props} />);
    await screen.findByTestId('tab-bar-glass');
    await act(async () => onReduceTransparencyChanged?.(true));
    expectSolidPill();
    await act(async () => onReduceTransparencyChanged?.(false));
    expect(screen.getByTestId('tab-bar-glass')).toBeTruthy();
    await unmount();
    expect(removeListener).toHaveBeenCalledTimes(1);
  });
});

test('every item has at least a 44pt touch target', async () => {
  await render(<TabBar {...fakeProps().props} />);
  for (const tab of screen.getAllByRole('tab')) {
    expect((flat(tab) as { minHeight: number }).minHeight).toBeGreaterThanOrEqual(44);
  }
  const create = flat(screen.getByRole('button', { name: 'Create game' })) as { width: number; height: number };
  expect(create.width).toBeGreaterThanOrEqual(44);
  expect(create.height).toBeGreaterThanOrEqual(44);
});
