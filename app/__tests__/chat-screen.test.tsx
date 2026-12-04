import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, AppState } from 'react-native';

import * as chat from '@/api/chat';
import * as safety from '@/api/safety';
import ChatScreen from '@/app/chat/[id]';

const chatId = '11111111-1111-1111-1111-111111111111';
const readAt = '2026-11-30T10:00:00Z';
const sender = { id: 'other', fullName: 'Alex', avatarUrl: null, campus: null };
const first = { id: 'first', senderId: sender.id, sender, body: 'First message', createdAt: '2026-11-30T10:00:01Z' };
const second = { ...first, id: 'second', body: 'Second message', createdAt: '2026-11-30T10:00:02Z' };
const sent = { id: 'sent', senderId: 'me', sender: null, body: 'My message', createdAt: '2026-11-30T10:00:03Z' };

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: '11111111-1111-1111-1111-111111111111' }),
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-safe-area-context', () => ({
  ...require('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/lib/auth', () => ({ onAuthChange: () => jest.fn() }));
jest.mock('@/api/chat', () => ({
  ...jest.requireActual('@/api/chat'),
  getConversation: jest.fn(),
  getMessages: jest.fn(),
  markRead: jest.fn(),
  getMessage: jest.fn(),
  sendMessage: jest.fn(),
  subscribeToMessages: jest.fn(),
}));
jest.mock('@/api/safety', () => ({
  ...jest.requireActual('@/api/safety'),
  report: jest.fn(),
  blockUser: jest.fn(),
}));

let incoming: (id: string) => void;
let online: (connected: boolean) => void;
const stop = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  jest.mocked(chat.sendMessage).mockReset();
  jest.mocked(chat.markRead).mockResolvedValue(undefined);
  jest.mocked(chat.getConversation).mockResolvedValue({ id: chatId, userId: 'me', kind: 'game', title: 'Basketball', lastReadAt: readAt });
  jest.mocked(chat.getMessages).mockResolvedValue([first]);
  jest.mocked(chat.getMessage).mockResolvedValue(second);
  jest.mocked(chat.subscribeToMessages).mockImplementation((_id, onInsert, onConnection) => {
    incoming = onInsert;
    online = onConnection;
    return stop;
  });
});

afterEach(() => jest.restoreAllMocks());

async function open() {
  const tree = await render(<ChatScreen />);
  await act(async () => online(true));
  return tree;
}

function show(...messages: chat.Message[]) {
  return fireEvent(screen.getByTestId('chat-messages'), 'viewableItemsChanged', {
    viewableItems: messages.map((item) => ({ item, isViewable: true })),
  });
}

test('shows a saved send immediately and deduplicates its live echo', async () => {
  jest.mocked(chat.sendMessage).mockResolvedValue(sent);
  jest.mocked(chat.getMessage).mockResolvedValue(sent);
  await open();
  await fireEvent.changeText(screen.getByLabelText('Message'), sent.body);
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  expect(chat.sendMessage).toHaveBeenCalledWith(chatId, sent.body);
  expect(await screen.findByText(sent.body)).toBeTruthy();
  expect(screen.getByLabelText('Message').props.value).toBe('');
  await act(async () => incoming(sent.id));
  expect(screen.getAllByText(sent.body)).toHaveLength(1);
});

test('merges incoming messages, catches up on reconnect and removes the subscription', async () => {
  const tree = await open();
  await act(async () => incoming(second.id));
  expect(screen.getByText(second.body)).toBeTruthy();
  expect(screen.getAllByText(sender.fullName)).toHaveLength(1);  // once per run of messages (W8-57)
  await act(async () => online(false));
  expect(screen.getByText('Connecting to live messages…')).toBeTruthy();
  jest.mocked(chat.getMessages).mockResolvedValue([first, second, sent]);
  await act(async () => online(true));
  expect(screen.getByText(sent.body)).toBeTruthy();
  expect(screen.getAllByText(second.body)).toHaveLength(1);
  expect(screen.getAllByText(/^(My|Second|First) message$/).map((row) => row.props.children)).toEqual([sent.body, second.body, first.body]);
  await tree.unmount();
  expect(stop).toHaveBeenCalledTimes(1);
  jest.mocked(chat.getMessage).mockClear();
  await act(async () => incoming(second.id));
  expect(chat.getMessage).not.toHaveBeenCalled();
});

test('keeps the watermark behind unseen messages, including rows with the same timestamp', async () => {
  const tied = { ...second, createdAt: first.createdAt };
  jest.mocked(chat.getMessages).mockResolvedValue([first, tied, sent]);
  await open();
  expect(chat.markRead).not.toHaveBeenCalled();
  await show(sent);
  await show(first);
  expect(chat.markRead).not.toHaveBeenCalled();
  await show(tied);
  expect(chat.markRead).toHaveBeenCalledTimes(1);
  expect(chat.markRead).toHaveBeenCalledWith(chatId, sent.createdAt);
});

test('allows 1,000 Unicode characters but blocks 1,001', async () => {
  await open();
  await fireEvent.changeText(screen.getByLabelText('Message'), '🏀'.repeat(1001));
  expect(screen.getByText('Messages are limited to 1000 characters.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Send', disabled: true })).toBeTruthy();
  expect(chat.sendMessage).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('Message'), '🏀'.repeat(1000));
  expect(screen.getByRole('button', { name: 'Send', disabled: false })).toBeTruthy();
});

test('retains the draft and reconciles, with no automatic resend after an unconfirmed write', async () => {
  jest.mocked(chat.sendMessage).mockRejectedValue(new Error('Connection lost'));
  await open();
  jest.mocked(chat.getMessages).mockResolvedValue([first, sent]);
  await fireEvent.changeText(screen.getByLabelText('Message'), sent.body);
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText(sent.body)).toBeTruthy();
  expect(screen.getByText('Couldn’t confirm delivery. Check the conversation before sending again.')).toBeTruthy();
  expect(screen.getByLabelText('Message').props.value).toBe(sent.body);
  expect(chat.sendMessage).toHaveBeenCalledTimes(1);
});

test('reports a message through the existing reason picker and confirmation', async () => {
  await open();
  await fireEvent.press(screen.getByLabelText('Message options'));
  await fireEvent.press(screen.getByText('Report message'));
  expect(screen.getByRole('button', { name: 'Send report', disabled: true })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Spam' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Send report' }));
  expect(safety.report).toHaveBeenCalledWith('message', first.id, 'spam', undefined);
  expect(await screen.findByText("Thanks, we'll review it")).toBeTruthy();
});

test('confirming a block revalidates access and clears previously loaded messages', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await open();
  await fireEvent.press(screen.getByLabelText('Message options'));
  await fireEvent.press(screen.getByLabelText('Block Alex'));
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Cancel')?.onPress?.());
  expect(safety.blockUser).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Block Alex'));
  jest.mocked(chat.getConversation).mockResolvedValue(null);
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Block')?.onPress?.());
  expect(safety.blockUser).toHaveBeenCalledWith(sender.id);
  expect(await screen.findByText('This chat is unavailable.')).toBeTruthy();
  expect(screen.queryByText(first.body)).toBeNull();
});

test('shows loading, handles a failed load and retries into an empty chat', async () => {
  let fail!: (error: Error) => void;
  jest.mocked(chat.getMessages).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await render(<ChatScreen />);
  expect(screen.getByLabelText('Loading chat')).toBeTruthy();
  await waitFor(() => expect(fail).toBeDefined());
  await act(async () => fail(new Error('Offline')));
  expect(screen.getByText('Couldn’t load this chat.')).toBeTruthy();
  jest.mocked(chat.getMessages).mockResolvedValue([]);
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No messages yet.')).toBeTruthy();
});

test('clears cached history after a send reveals loss of access', async () => {
  jest.mocked(chat.sendMessage).mockRejectedValue(new chat.ChatPermissionError('Permission denied'));
  await open();
  await fireEvent.changeText(screen.getByLabelText('Message'), 'Draft');
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByText('This chat is unavailable.')).toBeTruthy();
  expect(screen.queryByText(first.body)).toBeNull();
  expect(stop).toHaveBeenCalledTimes(1);
});
