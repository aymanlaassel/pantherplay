import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MESSAGE_MAX, type Message } from '@/api/chat';
import { HIDDEN_PLAYER_NAME } from '@/api/rows';
import { ButtonFilled } from '@/components/button-filled';
import { ButtonOutline } from '@/components/button-outline';
import { inputBox } from '@/components/field';
import { Icon } from '@/components/icon';
import { ChatTitle } from '@/features/chat/chat-title';
import { runPositions } from '@/features/chat/message-runs';
import { SENDER_AVATAR_SIZE, SenderAvatar } from '@/features/chat/sender-avatar';
import { useChat } from '@/features/chat/use-chat';
import { useChatPartner } from '@/features/chat/use-chat-partner';
import { ReportSheet } from '@/features/safety/report-sheet';
import { colors, radius, space, typography } from '@/theme';

const viewability = { viewAreaCoveragePercentThreshold: 95 };
const keepPosition = { minIndexForVisible: 0, autoscrollToTopThreshold: 40 };

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Chat key={id} id={id ?? ''} />;
}

function Chat({ id }: { id: string }) {
  const insets = useSafeAreaInsets();
  const { chat, sending, sendError, retry, displayed, send } = useChat(id);
  const [draft, setDraft] = useState('');
  const [tooLong, setTooLong] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: { item: Message }[] }) => {
    displayed(viewableItems.map(({ item }) => item.id));
  }, [displayed]);

  const changeDraft = (text: string) => {
    const exceedsLimit = [...text].length > MESSAGE_MAX;
    setTooLong(exceedsLimit);
    if (!exceedsLimit) setDraft(text);
  };
  const submit = async () => {
    if (tooLong || !draft.trim()) return;
    if (await send(draft)) {
      setDraft('');
      setTooLong(false);
    }
  };

  const selected = chat.status === 'ready' ? chat.messages.find((message) => message.id === selectedId) : undefined;
  // W8-57: a direct chat's header shows the other person's photo; a game chat shows each sender's
  // name above their first message in a row and their photo beside the last.
  const direct = chat.status === 'ready' && chat.conversation.kind === 'direct';
  const partner = useChatPartner(id, direct);
  const runs = chat.status === 'ready' ? runPositions(chat.messages) : new Map<string, never>();
  const title = chat.status === 'ready' ? chat.conversation.title : 'Chat';
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title, ...(direct ? { headerTitle: () => <ChatTitle title={title} partner={partner} /> } : {}) }} />
      {chat.status === 'loading' ? (
        <ActivityIndicator accessibilityLabel="Loading chat" color={colors.icon.active} style={styles.status} />
      ) : null}
      {chat.status === 'missing' ? <Text style={[styles.muted, styles.status]}>This chat is unavailable.</Text> : null}
      {chat.status === 'error' ? (
        <View style={styles.status}>
          <Text style={styles.muted}>Couldn’t load this chat.</Text>
          <ButtonOutline label="Try again" onPress={() => retry()} />
        </View>
      ) : null}
      {chat.status === 'ready' ? (
        <>
          {!chat.live ? (
            <View style={styles.connection}>
              <Text style={styles.muted}>Connecting to live messages…</Text>
              <ButtonOutline label="Retry connection" onPress={() => retry()} />
            </View>
          ) : null}
          <FlatList
            inverted
            testID="chat-messages"
            data={chat.messages.slice().reverse()}
            keyExtractor={(message) => message.id}
            contentContainerStyle={styles.history}
            ListEmptyComponent={<Text style={[styles.muted, styles.status]}>No messages yet.</Text>}
            keyboardShouldPersistTaps="handled"
            maintainVisibleContentPosition={keepPosition}
            viewabilityConfig={viewability}
            onViewableItemsChanged={onViewableItemsChanged}
            renderItem={({ item }) => {
              const mine = item.senderId === chat.conversation.userId;
              const report = () => setSelectedId(item.id);
              const showSender = chat.conversation.kind === 'game' && !mine;
              const run = runs.get(item.id) ?? { first: true, last: true };
              return (
                <View>
                  {showSender && run.first ? (
                    <Text style={styles.sender}>{item.sender?.fullName ?? HIDDEN_PLAYER_NAME}</Text>
                  ) : null}
                  <View style={[styles.row, mine && styles.ownRow]}>
                    {showSender ? (
                      <View style={styles.avatarSlot}>{run.last ? <SenderAvatar profile={item.sender} /> : null}</View>
                    ) : null}
                    <Pressable style={[styles.bubble, mine && styles.ownBubble]} onLongPress={mine ? undefined : report}>
                      <Text style={[styles.body, mine && styles.ownText]}>{item.body}</Text>
                    </Pressable>
                    {!mine ? (
                      <Pressable accessibilityRole="button" accessibilityLabel="Message options" onPress={report} style={styles.more}>
                        <Icon name="more" size={20} color={colors.icon.muted} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            }}
          />
          <View style={[styles.composer, { paddingBottom: insets.bottom + space[12] }]}>
            {tooLong || sendError ? (
              <Text accessibilityLiveRegion="polite" style={styles.error}>
                {tooLong ? `Messages are limited to ${MESSAGE_MAX} characters.` : sendError}
              </Text>
            ) : null}
            <View style={styles.controls}>
              <TextInput
                accessibilityLabel="Message"
                editable={!sending}
                multiline
                onChangeText={changeDraft}
                placeholder="Message"
                placeholderTextColor={colors.text.muted}
                style={styles.input}
                value={draft}
              />
              <ButtonFilled label={sending ? 'Sending…' : 'Send'} disabled={sending || tooLong || !draft.trim()} onPress={() => void submit()} />
            </View>
          </View>
          {selected ? (
            <ReportSheet
              visible
              reports={[{ type: 'message', id: selected.id, label: 'Report message' }]}
              block={selected.sender ?? undefined}
              onBlocked={() => retry(true)}
              onClose={() => setSelectedId(null)}
            />
          ) : null}
        </>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen },
  status: { padding: space[20], gap: space[12], alignItems: 'center', textAlign: 'center' },
  muted: { ...typography['Body/Regular'], color: colors.text.muted },
  connection: { padding: space[8], gap: space[8], alignItems: 'center' },
  history: { padding: space[16], gap: space[8] },
  row: { flexDirection: 'row', alignItems: 'center' },
  ownRow: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '85%', padding: space[12], gap: space[4], borderRadius: radius.card, backgroundColor: colors.bg.surface },
  ownBubble: { backgroundColor: colors.bg.brand },
  // The name lines up with the bubbles, past the photo column.
  sender: { ...typography.Label, color: colors.text.muted, marginLeft: SENDER_AVATAR_SIZE + space[8], marginBottom: space[4] },
  // Holds the sender's photo on the last message of a run, and keeps the other bubbles lined up.
  avatarSlot: { width: SENDER_AVATAR_SIZE, marginRight: space[8], alignSelf: 'flex-end' },
  body: { ...typography['Body/Regular'], lineHeight: 21, color: colors.text.primary },
  ownText: { color: colors.text.inverse },
  more: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  composer: { padding: space[12], gap: space[8], backgroundColor: colors.bg.surface, borderTopWidth: 1, borderColor: colors.border.default },
  controls: { flexDirection: 'row', alignItems: 'flex-end', gap: space[8] },
  input: { ...inputBox, ...typography['Body/Regular'], color: colors.text.primary, flex: 1, maxHeight: 120, paddingVertical: space[12] },
  error: { ...typography['Body/Strong'], color: colors.text.error },
});
