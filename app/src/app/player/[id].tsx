// Player profile: another player's photo or initials, name, home campus and games played.
// Opened from Game detail's host and players rows. More opens Report and Block.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getFriendship, sendFriendRequest, type Friendship } from '@/api/friends';
import { ButtonFilled } from '@/components/button-filled';
import { ButtonOutline } from '@/components/button-outline';
import { Icon } from '@/components/icon';
import { InitialsAvatar } from '@/components/initials-avatar';
import { usePlayer } from '@/features/player/use-player';
import { ReportSheet } from '@/features/safety/report-sheet';
import { initials } from '@/lib/initials';
import { colors, radius, space, typography } from '@/theme';

// A page opened directly (web refresh) has no screen behind it, so fall back to home.
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function PlayerProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { data, status, retry } = usePlayer(id);
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + space[16], paddingBottom: insets.bottom + space[20] }]}>
      <View style={styles.topBar}>
        <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.iconButton}>
          <Icon name="chevronLeft" color={colors.icon.active} size={24} />
        </Pressable>
        {data && !data.isMe ? (
          <Pressable onPress={() => setMoreOpen(true)} accessibilityRole="button" accessibilityLabel="More" style={styles.iconButton}>
            <Icon name="more" color={colors.icon.active} size={24} />
          </Pressable>
        ) : null}
      </View>
      {status === 'loading' ? <ActivityIndicator accessibilityLabel="Loading player" color={colors.icon.active} style={styles.message} /> : null}
      {status === 'error' ? (
        <View style={styles.message}>
          <Text style={styles.body}>{"Couldn't load this player."}</Text>
          <ButtonOutline label="Try again" onPress={retry} />
        </View>
      ) : null}
      {status === 'missing' ? <Text style={[styles.body, styles.message]}>{"This player isn't available"}</Text> : null}
      {data ? (
        <>
          <View style={styles.identity}>
            <InitialsAvatar initials={initials(data.profile.fullName) || '?'} imageUrl={data.profile.avatarUrl} size="large" />
            <View style={styles.identityText}>
              <Text style={styles.name} numberOfLines={2}>{data.profile.fullName}</Text>
              {data.profile.campus ? (
                <View style={styles.campus}>
                  <Icon name="pin" color={colors.icon.muted} size={16} />
                  <Text style={styles.caption}>{data.profile.campus}</Text>
                </View>
              ) : null}
            </View>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{data.gamesPlayed}</Text>
            <Text style={styles.statLabel}>{data.gamesPlayed === 1 ? 'Game played' : 'Games played'}</Text>
          </View>
          {!data.isMe ? <FriendshipAction key={data.profile.id} playerId={data.profile.id} /> : null}
          <ReportSheet
            visible={moreOpen}
            reports={[{ type: 'user', id: data.profile.id, label: `Report ${data.profile.fullName}` }]}
            block={data.profile}
            onBlocked={goBack}
            onClose={() => setMoreOpen(false)}
          />
        </>
      ) : null}
    </ScrollView>
  );
}

function FriendshipAction({ playerId }: { playerId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ relationship: Friendship } | 'error' | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    getFriendship(playerId).then(
      (relationship) => { if (active) setResult({ relationship }); },
      () => { if (active) setResult('error'); },
    );
    return () => { active = false; };
  }, [playerId, attempt]);

  const retryStatus = () => {
    setResult(null);
    setAttempt((value) => value + 1);
  };
  const send = async () => {
    if (inFlight.current || submitted || !result || result === 'error' || result.relationship) return;
    inFlight.current = true;
    setSending(true);
    setSendError(false);
    try {
      await sendFriendRequest(playerId);
      setSubmitted(true);
    } catch {
      setSendError(true);
    } finally {
      // Only a visible friendship row confirms the send. The RPC returns
      // success even when it silently skips a request.
      retryStatus();
      inFlight.current = false;
      setSending(false);
    }
  };

  if (!result) return <ActivityIndicator accessibilityLabel="Checking friendship" color={colors.icon.active} />;
  if (result === 'error') {
    return (
      <View style={styles.friendshipAction}>
        <Text style={styles.body}>Couldn&apos;t check friendship status.</Text>
        <ButtonOutline label="Check again" onPress={retryStatus} />
      </View>
    );
  }
  if (result.relationship === 'friends') return <Text style={styles.body}>Friends</Text>;
  if (result.relationship === 'outgoing') return <Text style={styles.body}>Request sent</Text>;
  if (result.relationship === 'incoming') return <Text style={styles.body}>Respond to this request in Social → Friends.</Text>;
  if (submitted) return <Text style={styles.body} accessibilityLiveRegion="polite">Request status unavailable.</Text>;

  return (
    <View style={styles.friendshipAction}>
      {sendError ? <Text style={styles.body} accessibilityLiveRegion="polite">Couldn&apos;t confirm the request. Try again.</Text> : null}
      <ButtonFilled label={sending ? 'Sending…' : 'Add Friend'} disabled={sending} onPress={() => void send()} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen },
  content: { paddingHorizontal: space[20], gap: space[20] },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  iconButton: { minHeight: 44, width: 44, alignItems: 'center', justifyContent: 'center' },
  message: { marginTop: space[20], alignItems: 'center', gap: space[12], textAlign: 'center' },
  body: { ...typography['Body/Regular'], color: colors.text.muted },
  identity: { flexDirection: 'row', alignItems: 'center', gap: space[16] },
  identityText: { flex: 1, gap: space[8] },
  name: { ...typography['Title/Game'], color: colors.text.primary },
  campus: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  caption: { ...typography['Body/Medium'], color: colors.text.muted },
  friendshipAction: { gap: space[8] },
  stat: { padding: space[16], gap: space[4], borderRadius: radius.card, backgroundColor: colors.bg.surface, borderWidth: 1, borderColor: colors.border.default },
  statValue: { ...typography.Price, color: colors.text.primary },
  statLabel: { ...typography.Label, color: colors.text.muted },
});
