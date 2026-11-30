import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { getConversations, type Conversation } from '@/api/chat';
import { ButtonOutline } from '@/components/button-outline';
import { InitialsAvatar } from '@/components/initials-avatar';
import { formatDay } from '@/lib/format-time';
import { initials } from '@/lib/initials';
import { colors, radius, space, typography } from '@/theme';

type Friend = { id: string; name: string; initials: string };
type ChatResult = { attempt: number; data: Conversation[] | null };

function formatTimestamp(iso: string): string {
  const day = formatDay(iso);
  return day === 'Today'
    ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : day;
}

const friends: Friend[] = [
  { id: '1', name: 'Igor', initials: 'IG' },
  { id: '2', name: 'Felipe', initials: 'FT' },
  { id: '3', name: 'Ayman', initials: 'AY' },
  { id: '4', name: 'Bryant', initials: 'BR' },
  { id: '5', name: 'Asad', initials: 'AS' },
];

export default function SocialScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<'Chats' | 'Friends'>('Chats');
  const [filter, setFilter] = useState<'All' | 'Groups' | 'Unread'>('All');
  const [search, setSearch] = useState('');
  const [result, setResult] = useState<ChatResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    if (tab !== 'Chats') return;
    let active = true;
    setResult(null);
    getConversations().then(
      (data) => { if (active) setResult({ attempt, data }); },
      () => { if (active) setResult({ attempt, data: null }); },
    );
    return () => { active = false; };
  }, [attempt, tab]));

  const loaded = result?.attempt === attempt;
  const conversations = result?.data ?? [];
  const query = search.trim().toLowerCase();
  const visibleConversations = conversations.filter((conversation) =>
    (filter === 'All' || (filter === 'Groups' ? conversation.kind === 'game' : conversation.unread)) &&
    conversation.title.toLowerCase().includes(query),
  );
  const visibleFriends = friends.filter((friend) => friend.name.toLowerCase().includes(query));

  return (
    <View style={styles.screen}>
      <TextInput
        accessibilityLabel="Search chats or people"
        placeholder="Search chats or people..."
        placeholderTextColor={colors.text.muted}
        value={search}
        onChangeText={setSearch}
        style={styles.search}
      />
      <View style={styles.tabs}>
        {(['Chats', 'Friends'] as const).map((name) => (
          <Pressable
            key={name}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === name }}
            onPress={() => setTab(name)}
            style={[styles.tab, tab === name && styles.selectedTab]}>
            <Text style={styles.name}>{name}</Text>
          </Pressable>
        ))}
      </View>
      {tab === 'Chats' ? (
        <>
          <View style={styles.filters}>
            {(['All', 'Groups', 'Unread'] as const).map((name) => (
              <Pressable
                key={name}
                accessibilityRole="button"
                accessibilityState={{ selected: filter === name }}
                onPress={() => setFilter(name)}
                style={[styles.filter, filter === name && styles.selectedFilter]}>
                <Text style={[styles.filterLabel, filter === name && styles.selectedFilterLabel]}>{name}</Text>
              </Pressable>
            ))}
          </View>
          {!loaded && <Text style={styles.empty}>Loading conversations…</Text>}
          {loaded && !result.data && (
            <View style={styles.state}>
              <Text style={styles.empty}>Couldn&apos;t load conversations.</Text>
              <ButtonOutline label="Try again" onPress={() => setAttempt((value) => value + 1)} />
            </View>
          )}
          {loaded && result.data && (
            <FlatList
              data={visibleConversations}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.list}
              ListEmptyComponent={
                <Text style={styles.empty}>
                  {conversations.length === 0 ? 'No conversations yet.' : 'No conversations found.'}
                </Text>
              }
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.unread ? `${item.title}, unread` : item.title}
                  onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.id } })}
                  style={styles.row}>
                  <InitialsAvatar initials={initials(item.title)} size={48} />
                  <View style={styles.details}>
                    <Text style={styles.name}>{item.title}</Text>
                    <Text numberOfLines={1} style={styles.supporting}>
                      {item.lastMessage?.body ?? 'No messages yet'}
                    </Text>
                  </View>
                  {item.lastMessage && (
                    <View style={styles.metadata}>
                      <Text style={styles.supporting}>{formatTimestamp(item.lastMessage.createdAt)}</Text>
                      {item.unread && <Text style={styles.unread}>Unread</Text>}
                    </View>
                  )}
                </Pressable>
              )}
            />
          )}
        </>
      ) : (
        <FlatList
          data={visibleFriends}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>No friends found.</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.avatar}><Text style={styles.name}>{item.initials}</Text></View>
              <Text style={styles.name}>{item.name}</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen, padding: space[16] },
  search: {
    ...typography['Body/Regular'],
    color: colors.text.primary,
    backgroundColor: colors.bg.surface,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: radius.card,
    padding: space[16],
  },
  tabs: { flexDirection: 'row', marginVertical: space[12] },
  tab: { flex: 1, alignItems: 'center', padding: space[12], borderBottomWidth: 2, borderBottomColor: colors.border.default },
  selectedTab: { borderBottomColor: colors.border.gold },
  filters: { flexDirection: 'row', gap: space[8], marginBottom: space[12] },
  filter: { flex: 1, alignItems: 'center', padding: space[12], borderRadius: radius.pill, backgroundColor: colors.bg.neutral },
  selectedFilter: { backgroundColor: colors.bg.brand },
  filterLabel: { ...typography['Body/Strong'], color: colors.text.primary },
  selectedFilterLabel: { color: colors.text.inverse },
  list: { gap: space[8], paddingBottom: space[16] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[12], padding: space[12], borderRadius: radius.card, backgroundColor: colors.bg.surface },
  avatar: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: colors.bg.avatar, alignItems: 'center', justifyContent: 'center' },
  details: { flex: 1, gap: space[8] },
  name: { ...typography['Body/Strong'], color: colors.text.primary },
  supporting: { ...typography['Body/Regular'], color: colors.text.muted },
  metadata: { alignItems: 'flex-end', gap: space[8] },
  unread: { ...typography.Label, color: colors.text.gold },
  state: { alignItems: 'center' },
  empty: { ...typography['Body/Regular'], color: colors.text.muted, textAlign: 'center', padding: space[20] },
});
