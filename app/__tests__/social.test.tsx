import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { getConversations, markRead, type Conversation } from '@/api/chat';
import ChatPlaceholder from '@/app/chat/[id]';

import SocialScreen from '@/app/(tabs)/social';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
  Stack: { Screen: () => null },
}));
jest.mock('@/api/chat', () => ({ getConversations: jest.fn(), markRead: jest.fn() }));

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

test('switches to Friends and searches names without case sensitivity', async () => {
  await render(<SocialScreen />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Friends' }));
  for (const name of ['Igor', 'Felipe', 'Ayman', 'Bryant', 'Asad']) {
    expect(screen.getByText(name)).toBeTruthy();
  }
  expect(screen.queryByRole('button', { name: 'Groups' })).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Search chats or people'), '  FELIPE  ');
  expect(screen.getByText('Felipe')).toBeTruthy();
  expect(screen.getByText('FT')).toBeTruthy();
  expect(screen.queryByText('Igor')).toBeNull();
});

test('shows empty states for both lists and restores chats when search is cleared', async () => {
  await render(<SocialScreen />);
  await fireEvent.changeText(screen.getByLabelText('Search chats or people'), 'no match');
  expect(screen.getByText('No conversations found.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'Friends' }));
  expect(screen.getByText('No friends found.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'Chats' }));
  await fireEvent.changeText(screen.getByLabelText('Search chats or people'), '');
  expect(screen.queryByText('No conversations found.')).toBeNull();
  expect(screen.getByText('Igor')).toBeTruthy();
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

test('opens the selected conversation without clearing unread in the list or placeholder', async () => {
  await render(<SocialScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Igor, unread' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: '1' } });
  expect(screen.getByRole('button', { name: 'Igor, unread' })).toBeTruthy();
  await render(<ChatPlaceholder />);
  expect(screen.getByText('This chat is currently unavailable.')).toBeTruthy();
  expect(markRead).not.toHaveBeenCalled();
});
