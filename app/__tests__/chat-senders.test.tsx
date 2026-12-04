// W8-57: Chat shows who sent each message, as in Felipe's chat mockup. In a game chat: the sender's
// name above the first of their messages in a row and their photo (or initials) beside the last.
// In a direct chat: nothing on the messages, the other person's photo and name in the header.
import { act, render, screen, within } from '@testing-library/react-native';
import { AppState, StyleSheet } from 'react-native';

import * as chat from '@/api/chat';
import * as partnerApi from '@/api/chat-partner';
import type { Profile } from '@/api/types';
import ChatScreen from '@/app/chat/[id]';
import { runPositions } from '@/features/chat/message-runs';

const chatId = '11111111-1111-1111-1111-111111111111';

// Renders the header title like the real Stack does, so the test can see it.
jest.mock('expo-router', () => {
  const { View } = require('react-native');
  return {
    Stack: {
      Screen: ({ options }: { options: { title: string; headerTitle?: () => unknown } }) =>
        <View testID="header">{options.headerTitle ? options.headerTitle() : null}</View>,
    },
    useLocalSearchParams: () => ({ id: '11111111-1111-1111-1111-111111111111' }),
    useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
  };
});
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
jest.mock('@/api/chat-partner', () => ({ getChatPartner: jest.fn() }));

const ana: Profile = { id: 'ana', fullName: 'Ana Martins', avatarUrl: 'https://example.com/ana.jpg', campus: 'MMC' };
const diego: Profile = { id: 'diego', fullName: 'Diego Fernandez', avatarUrl: null, campus: null };

let n = 0;
function message(senderId: string, sender: Profile | null, body: string): chat.Message {
  n += 1;
  return { id: `m${n}`, senderId, sender, body, createdAt: `2026-11-30T10:00:${String(n).padStart(2, '0')}Z` };
}

let online: (connected: boolean) => void;

function setUp(kind: 'game' | 'direct', messages: chat.Message[], title = kind === 'game' ? 'Soccer at Panther Field' : 'Ana Martins') {
  jest.mocked(chat.getConversation).mockResolvedValue({ id: chatId, userId: 'me', kind, title, lastReadAt: '2026-11-30T09:00:00Z' });
  jest.mocked(chat.getMessages).mockResolvedValue(messages);
}

async function open() {
  await render(<ChatScreen />);
  await act(async () => online(true));
}

// The photo or initials beside a message: they live in the same row as its bubble.
function rowOf(body: string) {
  let node = screen.getByText(body).parent;
  while (node && StyleSheet.flatten(node.props.style)?.flexDirection !== 'row') node = node.parent;
  return within(node!);
}

beforeEach(() => {
  jest.clearAllMocks();
  n = 0;
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  jest.mocked(chat.markRead).mockResolvedValue(undefined);
  jest.mocked(chat.subscribeToMessages).mockImplementation((_id, _onInsert, onConnection) => {
    online = onConnection;
    return jest.fn();
  });
  jest.mocked(partnerApi.getChatPartner).mockResolvedValue(ana);
});

afterEach(() => jest.restoreAllMocks());

describe('game chat', () => {
  test("a sender with a photo: their name once, their photo beside their last message in a row", async () => {
    setUp('game', [message('ana', ana, 'Are we still on for 7?'), message('ana', ana, 'I can bring cones')]);
    await open();
    expect(screen.getAllByText('Ana Martins')).toHaveLength(1);
    expect(rowOf('Are we still on for 7?').queryByTestId('avatar-photo')).toBeNull();
    expect(rowOf('I can bring cones').getByTestId('avatar-photo').props.source).toEqual([{ uri: ana.avatarUrl }]);
  });

  test('a sender with no photo shows their initials', async () => {
    setUp('game', [message('diego', diego, "I'll be 10 min late")]);
    await open();
    expect(screen.getByText('Diego Fernandez')).toBeTruthy();
    expect(rowOf("I'll be 10 min late").getByText('DF')).toBeTruthy();
    expect(screen.queryByTestId('avatar-photo')).toBeNull();
  });

  test('a hidden sender shows the hidden name and the person icon, no photo', async () => {
    setUp('game', [message('blocked', null, 'Message from a player you blocked')]);
    await open();
    expect(screen.getByText('Hidden player')).toBeTruthy();
    expect(rowOf('Message from a player you blocked').getByTestId('hidden-sender-avatar')).toBeTruthy();
    expect(screen.queryByTestId('avatar-photo')).toBeNull();
  });

  test('a new run starts when someone else speaks, and your own messages stay unchanged', async () => {
    setUp('game', [
      message('ana', ana, 'Are we still on for 7?'),
      message('me', null, 'Yes! See you at Panther Field'),
      message('diego', diego, "I'll be 10 min late"),
      message('ana', ana, 'Bring a white and a dark shirt'),
    ]);
    await open();
    expect(screen.getAllByText('Ana Martins')).toHaveLength(2);
    expect(screen.getAllByTestId('avatar-photo')).toHaveLength(2);
    const mine = rowOf('Yes! See you at Panther Field');
    expect(mine.queryByTestId('avatar-photo')).toBeNull();
    expect(mine.queryByTestId('hidden-sender-avatar')).toBeNull();
    expect(mine.queryByLabelText('Message options')).toBeNull();
    expect(screen.queryByText('Hidden player')).toBeNull();  // your own name is never shown
  });

  test('the header keeps its plain title', async () => {
    setUp('game', [message('ana', ana, 'Hi')]);
    await open();
    expect(screen.getByTestId('header').children).toHaveLength(0);
    expect(partnerApi.getChatPartner).not.toHaveBeenCalled();
  });
});

describe('direct chat', () => {
  test("messages have no name or photo; the header shows the other person's photo and name", async () => {
    setUp('direct', [message('ana', ana, 'Good game today!'), message('me', null, "For sure. I'll bring the pump")]);
    await open();
    expect(partnerApi.getChatPartner).toHaveBeenCalledWith(chatId);
    expect(rowOf('Good game today!').queryByTestId('avatar-photo')).toBeNull();
    const header = within(screen.getByTestId('header'));
    expect(header.getByText('Ana Martins')).toBeTruthy();
    expect(header.getByTestId('avatar-photo').props.source).toEqual([{ uri: ana.avatarUrl }]);
    expect(screen.getAllByText('Ana Martins')).toHaveLength(1);
  });

  test('a partner with no photo shows initials in the header', async () => {
    jest.mocked(partnerApi.getChatPartner).mockResolvedValue({ ...ana, avatarUrl: null });
    setUp('direct', []);
    await open();
    expect(within(screen.getByTestId('header')).getByText('AM')).toBeTruthy();
  });

  test('a hidden partner shows the person icon, not a photo', async () => {
    jest.mocked(partnerApi.getChatPartner).mockResolvedValue(null);
    setUp('direct', [], 'Hidden player');
    await open();
    const header = within(screen.getByTestId('header'));
    expect(header.getByText('Hidden player')).toBeTruthy();
    expect(header.getByTestId('hidden-sender-avatar')).toBeTruthy();
    expect(header.queryByTestId('avatar-photo')).toBeNull();
  });

  test("if the partner can't be loaded, the header shows the title's initials", async () => {
    jest.mocked(partnerApi.getChatPartner).mockRejectedValue(new Error('offline'));
    setUp('direct', []);
    await open();
    const header = within(screen.getByTestId('header'));
    expect(header.getByText('Ana Martins')).toBeTruthy();
    expect(header.getByText('AM')).toBeTruthy();
  });
});

test('runPositions marks the first and last message of each run', () => {
  const messages = [message('a', null, '1'), message('a', null, '2'), message('b', null, '3'), message('a', null, '4')];
  expect([...runPositions(messages).values()]).toEqual([
    { first: true, last: false },
    { first: false, last: true },
    { first: true, last: true },
    { first: true, last: true },
  ]);
});
