// W8-65: the tabs layout counts unread chats for Social's badge, and checks again when a tab
// comes back into view (after leaving a chat) and when the app returns to the foreground.
import { act, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import { getConversations, type Conversation } from '@/api/chat';
import { hasConfirmedAdult, hasFinishedOnboarding } from '@/api/profile';
import TabLayout from '@/app/(tabs)/_layout';

// The Tabs navigator, reduced to what the layout hands it: the focus listener and the tab bar.
type TabsProps = { screenListeners: { focus: () => void }; tabBar: (props: object) => ReactNode };
let mockTabsProps: TabsProps | undefined;
jest.mock('expo-router', () => {
  const Tabs = (props: TabsProps) => {
    mockTabsProps = props;
    return <>{props.tabBar({})}</>;
  };
  Tabs.Screen = () => null;
  return { Tabs, Redirect: () => null };
});
// The bar itself is tested in tab-bar.test.tsx; here it just shows the badge counts it was given.
jest.mock('@/components/tab-bar', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return {
    TabBar: ({ badges }: { badges?: Record<string, number> }) => <MockText>{`social badge: ${badges?.social ?? 'none'}`}</MockText>,
  };
});
jest.mock('@/api/chat', () => ({ getConversations: jest.fn() }));
jest.mock('@/api/profile', () => ({ hasConfirmedAdult: jest.fn(), hasFinishedOnboarding: jest.fn() }));
jest.mock('@/lib/push-token', () => ({ registerPushToken: jest.fn(async () => {}) }));

const chats = (...unread: boolean[]) => unread.map((u, i) => ({ id: String(i), unread: u }) as Conversation);

let onAppStateChange: ((state: string) => void) | undefined;
const removeAppStateListener = jest.fn();

beforeEach(() => {
  mockTabsProps = undefined;
  jest.mocked(hasConfirmedAdult).mockResolvedValue(true);
  jest.mocked(hasFinishedOnboarding).mockResolvedValue(true);
  jest.mocked(getConversations).mockReset().mockResolvedValue([]);
  removeAppStateListener.mockClear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, handler: (state: string) => void) => {
    onAppStateChange = handler;
    return { remove: removeAppStateListener };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

async function renderTabs() {
  const result = await render(<TabLayout />);
  await act(async () => {});
  return result;
}

test('Social shows the number of chats with an unread message', async () => {
  jest.mocked(getConversations).mockResolvedValue(chats(true, false, true));
  await renderTabs();
  expect(screen.getByText('social badge: 2')).toBeTruthy();
});

test('no unread chats: the count is 0, which hides the badge', async () => {
  jest.mocked(getConversations).mockResolvedValue(chats(false, false));
  await renderTabs();
  expect(screen.getByText('social badge: 0')).toBeTruthy();
});

test('checks again when a tab comes back into view, for example after leaving a chat', async () => {
  jest.mocked(getConversations).mockResolvedValue(chats(true));
  await renderTabs();
  expect(screen.getByText('social badge: 1')).toBeTruthy();
  jest.mocked(getConversations).mockResolvedValue(chats(false));
  await act(async () => mockTabsProps?.screenListeners.focus());
  expect(screen.getByText('social badge: 0')).toBeTruthy();
});

test('checks again when the app returns to the foreground, and stops listening when the tabs go away', async () => {
  const { unmount } = await renderTabs();
  expect(screen.getByText('social badge: 0')).toBeTruthy();
  jest.mocked(getConversations).mockResolvedValue(chats(true, true, true));
  await act(async () => onAppStateChange?.('background'));
  expect(screen.getByText('social badge: 0')).toBeTruthy();
  await act(async () => onAppStateChange?.('active'));
  expect(screen.getByText('social badge: 3')).toBeTruthy();
  await unmount();
  expect(removeAppStateListener).toHaveBeenCalledTimes(1);
});

test('if the chats cannot be loaded, the last count stays', async () => {
  jest.mocked(getConversations).mockResolvedValue(chats(true));
  await renderTabs();
  jest.mocked(getConversations).mockRejectedValue(new Error('Network request failed'));
  await act(async () => mockTabsProps?.screenListeners.focus());
  expect(screen.getByText('social badge: 1')).toBeTruthy();
});

test('nothing is loaded before the player is let into the tabs', async () => {
  jest.mocked(hasFinishedOnboarding).mockResolvedValue(false);
  await renderTabs();
  expect(getConversations).not.toHaveBeenCalled();
});
