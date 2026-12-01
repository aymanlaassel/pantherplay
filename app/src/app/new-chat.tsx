import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { openDirectConversation } from '@/api/chat';
import { getFriends } from '@/api/friends';
import type { Profile } from '@/api/types';
import { ButtonOutline } from '@/components/button-outline';
import { Field } from '@/components/field';
import { InitialsAvatar } from '@/components/initials-avatar';
import { initials } from '@/lib/initials';
import { colors, radius, space, typography } from '@/theme';

export default function NewChatScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [friends, setFriends] = useState<Profile[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [openError, setOpenError] = useState(false);
  const [opening, setOpening] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = useRef(false);
  const openingChat = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    getFriends().then(
      ({ friends }) => { if (current) setFriends(friends); },
      () => { if (current) setLoadError(true); },
    );
    return () => { current = false; };
  }, [attempt]);

  const openChat = async (playerId: string) => {
    if (openingChat.current) return;
    openingChat.current = true;
    setOpening(true);
    setOpenError(false);
    try {
      const id = await openDirectConversation(playerId);
      if (active.current) router.replace({ pathname: '/chat/[id]', params: { id } });
    } catch {
      if (active.current) {
        setOpenError(true);
        setOpening(false);
      }
      openingChat.current = false;
    }
  };

  const visible = friends?.filter((friend) => friend.fullName.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <View style={styles.screen}>
      <View style={styles.field}>
        <Field label="Search friends" value={query} onChangeText={setQuery} placeholder="Search by name" />
      </View>
      {opening ? <ActivityIndicator accessibilityLabel="Opening chat" /> : null}
      {openError ? <Text role="alert" style={styles.message}>Couldn’t open this chat. Try again.</Text> : null}
      {loadError ? (
        <>
          <Text role="alert" style={styles.message}>Couldn’t load friends.</Text>
          <ButtonOutline label="Try again" onPress={() => { setLoadError(false); setAttempt((value) => value + 1); }} />
        </>
      ) : !friends ? <ActivityIndicator accessibilityLabel="Loading friends" /> : (
        <FlatList
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          data={visible}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.message}>{friends.length
            ? 'No friends match that name.'
            : 'Add a friend from Social to start a chat.'}</Text>}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.fullName}
              accessibilityState={{ disabled: opening }}
              disabled={opening}
              onPress={() => void openChat(item.id)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <InitialsAvatar initials={initials(item.fullName)} imageUrl={item.avatarUrl} size={48} />
              <Text numberOfLines={2} style={styles.name}>{item.fullName}</Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: space[16], gap: space[12], backgroundColor: colors.bg.screen },
  field: { flexDirection: 'row' },
  list: { gap: space[8], paddingBottom: space[20] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[12], padding: space[12], borderRadius: radius.card, backgroundColor: colors.bg.surface },
  pressed: { opacity: 0.7 },
  name: { ...typography['Body/Strong'], color: colors.text.primary, flex: 1 },
  message: { ...typography['Body/Regular'], color: colors.text.muted, textAlign: 'center', padding: space[12] },
});
