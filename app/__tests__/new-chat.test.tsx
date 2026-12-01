import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { openDirectConversation } from '@/api/chat';
import { getFriends } from '@/api/friends';
import NewChatScreen from '@/app/new-chat';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('@/api/chat', () => ({ openDirectConversation: jest.fn() }));
jest.mock('@/api/friends', () => ({ getFriends: jest.fn() }));

const maya = { id: 'maya', fullName: 'Maya Torres', avatarUrl: null, campus: null };
const pending = { id: 'alex', fullName: 'Alex Rivera', avatarUrl: null, campus: null };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getFriends).mockResolvedValue({ friends: [maya], incoming: [pending] });
});

test('lists accepted friends only and filters by name', async () => {
  await render(<NewChatScreen />);
  expect(await screen.findByText(maya.fullName)).toBeTruthy();
  expect(screen.queryByText(pending.fullName)).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Search friends'), ' no matches ');
  expect(screen.getByText('No friends match that name.')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Search friends'), ' MAYA ');
  expect(screen.getByText(maya.fullName)).toBeTruthy();
});

test('opens the RPC conversation once and replaces the picker with the chat', async () => {
  let finish!: (id: string) => void;
  jest.mocked(openDirectConversation).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await render(<NewChatScreen />);
  const row = await screen.findByRole('button', { name: maya.fullName });
  await fireEvent.press(row);
  expect(screen.getByLabelText('Opening chat')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: maya.fullName, disabled: true }));
  expect(openDirectConversation).toHaveBeenCalledTimes(1);
  expect(openDirectConversation).toHaveBeenCalledWith(maya.id);
  await act(async () => finish('existing-or-created-id'));
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'existing-or-created-id' } });
});

test('ignores completion if the user has already left the picker', async () => {
  let finish!: (id: string) => void;
  jest.mocked(openDirectConversation).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const tree = await render(<NewChatScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: maya.fullName }));
  await tree.unmount();
  await act(async () => finish('late-id'));
  expect(mockReplace).not.toHaveBeenCalled();
});

test('recovers from a failed list load and shows a useful empty state', async () => {
  jest.mocked(getFriends).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ friends: [], incoming: [] });
  await render(<NewChatScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Add a friend from Social to start a chat.')).toBeTruthy();
});

test('shows neutral, retryable feedback if the conversation cannot be opened', async () => {
  jest.mocked(openDirectConversation).mockRejectedValueOnce(new Error('Player not found')).mockResolvedValueOnce('chat-id');
  await render(<NewChatScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: maya.fullName }));
  expect(screen.getByText('Couldn’t open this chat. Try again.')).toBeTruthy();
  expect(screen.queryByText('Player not found')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: maya.fullName }));
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'chat-id' } });
});
