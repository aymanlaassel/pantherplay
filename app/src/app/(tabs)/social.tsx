import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';

import { getConversations, type Conversation } from '@/api/chat';
import { getFriends, respondToFriendRequest, type FriendsList } from '@/api/friends';
import type { Profile } from '@/api/types';
import { ButtonFilled } from '@/components/button-filled';
import { ButtonOutline } from '@/components/button-outline';
import { InitialsAvatar } from '@/components/initials-avatar';
import { useTabBarSpace } from '@/components/tab-bar';
import { formatDay } from '@/lib/format-time';
import { initials } from '@/lib/initials';
import { colors, radius, space, typography } from '@/theme';

type ChatResult = { attempt: number; data: Conversation[] | null };

function formatTimestamp(iso: string): string {
  const day = formatDay(iso);
  return day === 'Today'
    ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : day;
}

export default function SocialScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<'Chats' | 'Friends'>('Chats');
  const tabBarSpace = useTabBarSpace();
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
          <ButtonOutline label="New Chat" onPress={() => router.push('/new-chat')} />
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
              keyboardShouldPersistTaps="handled"
              data={visibleConversations}
              keyExtractor={(item) => item.id}
              contentContainerStyle={[styles.list, { paddingBottom: tabBarSpace }]}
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
        <>
          <ButtonOutline label="Find Players" onPress={() => router.push('/find-players')} />
          <FriendsTab query={query} openPlayer={(id) => router.push({ pathname: '/player/[id]', params: { id } })} />
        </>
      )}
    </View>
  );
}

function FriendsTab({ query, openPlayer }: { query: string; openPlayer: (id: string) => void }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; data: FriendsList | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(false);
  // Survives the reload that follows, unlike actionError.
  const [gone, setGone] = useState(false);
  const responding = useRef(false);
  const tabBarSpace = useTabBarSpace();

  useFocusEffect(useCallback(() => {
    let active = true;
    setResult(null);
    setActionError(false);
    getFriends().then(
      (data) => { if (active) setResult({ attempt, data }); },
      () => { if (active) setResult({ attempt, data: null }); },
    );
    return () => { active = false; };
  }, [attempt]));

  const reload = () => setAttempt((value) => value + 1);
  const respond = async (id: string, response: 'accept' | 'decline') => {
    if (responding.current) return;
    responding.current = true;
    setBusy(true);
    setActionError(false);
    setGone(false);
    try {
      if ((await respondToFriendRequest(id, response)) === false) setGone(true);
      reload();
    } catch {
      setActionError(true);
    } finally {
      responding.current = false;
      setBusy(false);
    }
  };

  if (result?.attempt !== attempt) return <Text style={styles.empty}>Loading friends…</Text>;
  if (!result.data) {
    return (
      <View style={styles.state}>
        <Text style={styles.empty}>Couldn&apos;t load friends.</Text>
        <ButtonOutline label="Try again" onPress={reload} />
      </View>
    );
  }

  const matches = (profile: Profile) => profile.fullName.toLowerCase().includes(query);
  const sections = [
    {
      key: 'incoming',
      title: 'Incoming requests',
      data: result.data.incoming.filter(matches),
      empty: result.data.incoming.length ? 'No matching requests.' : 'No incoming requests.',
    },
    {
      key: 'friends',
      title: 'Friends',
      data: result.data.friends.filter(matches),
      empty: result.data.friends.length ? 'No matching friends.' : 'No friends yet.',
    },
  ];

  return (
    <SectionList
      keyboardShouldPersistTaps="handled"
      sections={sections}
      style={styles.friendsList}
      keyExtractor={(item) => item.id}
      contentContainerStyle={[styles.list, { paddingBottom: tabBarSpace }]}
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={actionError || gone ? (
        <Text style={styles.actionError} accessibilityLiveRegion="polite">
          {gone ? 'This request is no longer available.' : "Couldn't respond to the request. Try again."}
        </Text>
      ) : undefined}
      renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={styles.sectionTitle}>{section.title}</Text>}
      renderSectionFooter={({ section }) => section.data.length === 0
        ? <Text style={styles.empty}>{section.empty}</Text>
        : null}
      renderItem={({ item, section }) => {
        const identity = (
          <>
            <InitialsAvatar initials={initials(item.fullName)} imageUrl={item.avatarUrl} size={48} />
            <Text numberOfLines={2} style={[styles.name, styles.details]}>{item.fullName}</Text>
          </>
        );

        if (section.key === 'friends') {
          return (
            <Pressable style={styles.row} accessibilityRole="button" accessibilityLabel={item.fullName} onPress={() => openPlayer(item.id)}>
              {identity}
            </Pressable>
          );
        }
        return (
          <View style={styles.request}>
            <View style={styles.identity}>{identity}</View>
            <View style={styles.requestActions}>
              <ButtonFilled label="Accept" disabled={busy} onPress={() => void respond(item.id, 'accept')} />
              <ButtonOutline label="Decline" disabled={busy} onPress={() => void respond(item.id, 'decline')} />
            </View>
          </View>
        );
      }}
    />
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
  filters: { flexDirection: 'row', gap: space[8], marginVertical: space[12] },
  filter: { flex: 1, alignItems: 'center', padding: space[12], borderRadius: radius.pill, backgroundColor: colors.bg.neutral },
  selectedFilter: { backgroundColor: colors.bg.brand },
  filterLabel: { ...typography['Body/Strong'], color: colors.text.primary },
  selectedFilterLabel: { color: colors.text.inverse },
  list: { gap: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[12], padding: space[12], borderRadius: radius.card, backgroundColor: colors.bg.surface },
  friendsList: { marginTop: space[8] },
  sectionTitle: { ...typography['Body/Strong'], color: colors.text.primary, paddingVertical: space[4] },
  request: { gap: space[8], padding: space[12], borderRadius: radius.card, backgroundColor: colors.bg.surface },
  identity: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  requestActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  actionError: { ...typography['Body/Regular'], color: colors.text.error },
  details: { flex: 1, gap: space[8] },
  name: { ...typography['Body/Strong'], color: colors.text.primary },
  supporting: { ...typography['Body/Regular'], color: colors.text.muted },
  metadata: { alignItems: 'flex-end', gap: space[8] },
  unread: { ...typography.Label, color: colors.text.gold },
  state: { alignItems: 'center' },
  empty: { ...typography['Body/Regular'], color: colors.text.muted, textAlign: 'center', padding: space[20] },
});
