import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { getConversations, markRead, type Conversation } from '@/api/chat';
import { getFriends, respondToFriendRequest, type FriendsList } from '@/api/friends';

import SocialScreen from '@/app/(tabs)/social';
import { TAB_BAR_HEIGHT } from '@/components/tab-bar';

const mockPush = jest.fn();
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
  Stack: { Screen: () => null },
}));
jest.mock('@/api/chat', () => ({ getConversations: jest.fn(), markRead: jest.fn() }));
jest.mock('@/api/friends', () => ({ getFriends: jest.fn(), respondToFriendRequest: jest.fn() }));

const felipe = { id: 'friend-felipe', fullName: 'Felipe Torres', avatarUrl: null, campus: null };
const maya = { id: 'request-maya', fullName: 'Maya Thomas', avatarUrl: null, campus: null };
const people: FriendsList = { friends: [felipe], incoming: [maya] };

const time = '2025-11-30T18:00:00Z';
const chats: Conversation[] = [
  { id: '1', kind: 'direct', title: 'Igor', createdAt: time, lastMessage: { body: 'Are we still playing at 6?', createdAt: time }, unread: true },
  { id: '2', kind: 'game', title: 'Basketball at MMC', createdAt: time, lastMessage: { body: 'I can bring a ball.', createdAt: time }, unread: true },
  { id: '3', kind: 'game', title: 'Soccer at Panther Field', createdAt: time, lastMessage: null, unread: false },
  { id: '4', kind: 'direct', title: 'Asad', createdAt: time, lastMessage: null, unread: false },
];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getConversations).mockResolvedValue(chats);
  jest.mocked(getFriends).mockResolvedValue(people);
  jest.mocked(respondToFriendRequest).mockResolvedValue(true);
});

test('renders conversations with previews, timestamps, initials, and unread labels', async () => {
  await render(<SocialScreen />);
  expect(screen.getByText('Igor')).toBeTruthy();
  expect(screen.getByText('I')).toBeTruthy();
  expect(screen.getByText('Are we still playing at 6?')).toBeTruthy();
  const date = new Date(time).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  expect(screen.getAllByText(date)).toHaveLength(2);
  expect(screen.getByText('Basketball at MMC')).toBeTruthy();
  expect(screen.getAllByText('Unread').length).toBeGreaterThan(1);
});

test('filters chats by Groups and Unread, then restores All', async () => {
  await render(<SocialScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Groups' }));
  expect(screen.getByText('Basketball at MMC')).toBeTruthy();
  expect(screen.getByText('Soccer at Panther Field')).toBeTruthy();
  expect(screen.queryByText('Igor')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Unread' }));
  expect(screen.getByText('Igor')).toBeTruthy();
  expect(screen.getByText('Basketball at MMC')).toBeTruthy();
  expect(screen.queryByText('Soccer at Panther Field')).toBeNull();
  expect(screen.queryByText('Asad')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'All' }));
  expect(screen.getByText('Asad')).toBeTruthy();
});

async function openFriends() {
  await render(<SocialScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Friends' }));
}

test('shows friends and incoming requests and searches names without case sensitivity', async () => {
  await openFriends();
  await fireEvent.press(screen.getByRole('button', { name: 'Find Players' }));
  expect(mockPush).toHaveBeenCalledWith('/find-players');
  expect(screen.getByText(felipe.fullName)).toBeTruthy();
  expect(screen.getByText(maya.fullName)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Groups' })).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Search chats or people'), '  FELIPE  ');
  expect(screen.getByText(felipe.fullName)).toBeTruthy();
  expect(screen.getByText('FT')).toBeTruthy();
  expect(screen.queryByText(maya.fullName)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: felipe.fullName }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/player/[id]', params: { id: felipe.id } });
  await fireEvent.changeText(screen.getByLabelText('Search chats or people'), 'MAYA');
  expect(screen.getByText(maya.fullName)).toBeTruthy();
  expect(screen.getByText('No matching friends.')).toBeTruthy();
});

test('shows empty states for friends and requests and restores Chats', async () => {
  jest.mocked(getFriends).mockResolvedValue({ friends: [], incoming: [] });
  await openFriends();
  expect(screen.getByText('No friends yet.')).toBeTruthy();
  expect(screen.getByText('No incoming requests.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'Chats' }));
  expect(screen.getByText('Igor')).toBeTruthy();
});

test('shows loading and retries a failed Friends load', async () => {
  let fail!: (error: Error) => void;
  jest.mocked(getFriends).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await openFriends();
  expect(screen.getByText('Loading friends…')).toBeTruthy();
  await act(async () => fail(new Error('Offline')));
  expect(screen.getByText("Couldn't load friends.")).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText(felipe.fullName)).toBeTruthy();
});

test('accept moves a request into Friends and prevents a second response while pending', async () => {
  let finish!: () => void;
  jest.mocked(respondToFriendRequest).mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(true); }));
  await openFriends();
  await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));
  const decline = screen.getByRole('button', { name: 'Decline', disabled: true });
  await fireEvent.press(decline);
  expect(respondToFriendRequest).toHaveBeenCalledTimes(1);
  expect(respondToFriendRequest).toHaveBeenCalledWith(maya.id, 'accept');
  jest.mocked(getFriends).mockResolvedValue({ friends: [felipe, maya], incoming: [] });
  await act(async () => finish());
  expect(screen.getByText('No incoming requests.')).toBeTruthy();
  expect(screen.getByRole('button', { name: maya.fullName })).toBeTruthy();
});

test('a failed decline can be retried and a successful decline removes the request', async () => {
  jest.mocked(respondToFriendRequest).mockRejectedValueOnce(new Error('Offline'));
  await openFriends();
  await fireEvent.press(screen.getByRole('button', { name: 'Decline' }));
  expect(screen.getByText("Couldn't respond to the request. Try again.")).toBeTruthy();
  expect(screen.getByText(maya.fullName)).toBeTruthy();
  jest.mocked(getFriends).mockResolvedValue({ friends: [felipe], incoming: [] });
  await fireEvent.press(screen.getByRole('button', { name: 'Decline' }));
  expect(respondToFriendRequest).toHaveBeenLastCalledWith(maya.id, 'decline');
  expect(screen.queryByText(maya.fullName)).toBeNull();
  expect(screen.getByText('No incoming requests.')).toBeTruthy();
});

test('combines chat search with the selected filter', async () => {
  await render(<SocialScreen />);
  await fireEvent.changeText(screen.getByLabelText('Search chats or people'), '  IGOR  ');
  expect(screen.getByText('Igor')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Groups' }));
  expect(screen.getByText('No conversations found.')).toBeTruthy();
});

test('shows loading before displaying an empty inbox', async () => {
  let resolveInbox!: (value: Conversation[]) => void;
  jest.mocked(getConversations).mockReturnValueOnce(new Promise((resolve) => { resolveInbox = resolve; }));
  await render(<SocialScreen />);
  expect(screen.getByText('Loading conversations…')).toBeTruthy();
  await act(async () => { resolveInbox([]); });
  expect(screen.getByText('No conversations yet.')).toBeTruthy();
});

test('shows an error and retries the request', async () => {
  jest.mocked(getConversations).mockRejectedValueOnce(new Error('Offline'));
  await render(<SocialScreen />);
  expect(screen.getByText("Couldn't load conversations.")).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(getConversations).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Igor')).toBeTruthy();
});

test('opens the selected conversation without clearing unread in the list', async () => {
  await render(<SocialScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Igor, unread' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: '1' } });
  expect(screen.getByRole('button', { name: 'Igor, unread' })).toBeTruthy();
  expect(markRead).not.toHaveBeenCalled();
});

test('a withdrawn request says so and drops off the list', async () => {
  jest.mocked(respondToFriendRequest).mockResolvedValueOnce(false);
  await openFriends();
  jest.mocked(getFriends).mockResolvedValue({ friends: [felipe], incoming: [] });
  await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));
  expect(screen.getByText('This request is no longer available.')).toBeTruthy();
  expect(screen.queryByText(maya.fullName)).toBeNull();
});

test('refreshes a stale request into Friends if it was already accepted elsewhere', async () => {
  await openFriends();
  jest.mocked(getFriends).mockResolvedValue({ friends: [felipe, maya], incoming: [] });
  await fireEvent.press(screen.getByRole('button', { name: 'Decline' }));
  expect(screen.getByText('No incoming requests.')).toBeTruthy();
  expect(screen.getByRole('button', { name: maya.fullName })).toBeTruthy();
});

test('opens the New Chat picker from Chats', async () => {
  await render(<SocialScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'New Chat' }));
  expect(mockPush).toHaveBeenCalledWith('/new-chat');
});

// The bottom padding of the scroll view holding `el`, so its last item can scroll clear of the floating tab bar (W8-55).
function scrollBottomPadding(el: ReturnType<typeof screen.getByText>) {
  let node: typeof el | null = el;
  while (node && !node.props.contentContainerStyle) node = node.parent;
  return (StyleSheet.flatten(node?.props.contentContainerStyle) as { paddingBottom?: number }).paddingBottom ?? 0;
}

test('the last chat and the last friend can scroll clear of the floating tab bar', async () => {
  await render(<SocialScreen />);
  expect(scrollBottomPadding(await screen.findByText('Igor'))).toBeGreaterThanOrEqual(TAB_BAR_HEIGHT);
  await fireEvent.press(screen.getByRole('tab', { name: 'Friends' }));
  expect(scrollBottomPadding(await screen.findByText('Felipe Torres'))).toBeGreaterThanOrEqual(TAB_BAR_HEIGHT);
});
