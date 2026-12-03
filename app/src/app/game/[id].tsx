import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BadgeStatus } from '@/components/badge-status';
import { SpotsBar } from '@/components/spots-bar';
import { ActionBar } from '@/features/game-detail/action-bar';
import { CancellationCard } from '@/features/game-detail/cancellation-card';
import { DetailMessage } from '@/features/game-detail/detail-message';
import { DetailRows } from '@/features/game-detail/detail-rows';
import { HostOptions } from '@/features/game-detail/host-options';
import { ReportSheet } from '@/features/safety/report-sheet';
import { HostNotes } from '@/features/game-detail/host-notes';
import { HostRow } from '@/features/game-detail/host-row';
import { HeaderButtons, PhotoHeader } from '@/features/game-detail/photo-header';
import { PlayersRow } from '@/features/game-detail/players-row';
import { shareGame } from '@/features/game-detail/share-game';
import { useGame } from '@/features/game-detail/use-game';
import { useGameActions } from '@/features/game-detail/use-game-actions';
import { canEditGame, gameState } from '@/lib/game-state';
import { colors, space, typography } from '@/theme';

const CANCELLATION_RULE = 'Leaving less than 2 hours before the start counts as a late cancel.';

// A page opened directly (web refresh) has no screen behind it, so fall back to home.
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function GameDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { game, status, retry, refresh } = useGame(id);
  const { busy, failed, answer, join, leave, cancel } = useGameActions(id, refresh);
  const [moreOpen, setMoreOpen] = useState(false);
  // A ref, not state, so a fast double tap can't open two share sheets before a re-render.
  const sharing = useRef(false);

  if (status === 'loading') return <DetailMessage onBack={goBack} />;
  if (status === 'error') return <DetailMessage message="Couldn't load this game." onBack={goBack} onRetry={retry} />;
  if (!game) return <DetailMessage message="Game not found" onBack={goBack} />;

  const state = gameState(game);
  const joined = game.players.filter((p) => p.status === 'joined');
  const canCancel = game.isHost && state !== 'cancelled';
  // One More button: the host gets host options, everyone else Report and Block.
  const hasMore = canCancel || !game.isHost;
  const share = async () => {
    if (sharing.current) return;
    sharing.current = true;
    await shareGame(game);
    sharing.current = false;
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + space[16] }]}>
        <PhotoHeader location={game.location} />
        <View style={styles.titleRow}>
          <Text style={styles.title}>{game.sport.name}</Text>
          {state === 'open' ? null : <BadgeStatus status={state} />}
        </View>
        <HostRow host={game.host} hostGamesCount={game.hostGamesCount} />
        <View style={styles.divider} />
        <DetailRows game={game} />
        <View style={styles.divider} />
        <SpotsBar filled={game.spotsFilled} max={game.maxPlayers} />
        <PlayersRow players={joined.slice(0, 5).map((p) => p.profile)} filled={game.spotsFilled} />
        {game.notes ? <HostNotes notes={game.notes} /> : null}
        <CancellationCard rule={CANCELLATION_RULE} />
      </ScrollView>
      <HeaderButtons onBack={goBack} onMore={hasMore ? () => setMoreOpen(true) : undefined} onShare={share} />
      <ActionBar game={game} answer={answer} busy={busy} failed={failed} onJoin={join} onLeave={leave} onCancel={cancel} />
      {game.isHost ? (
        <HostOptions
          visible={moreOpen && canCancel}
          onEditGame={canEditGame(game) ? () => router.push(`/game/edit/${game.id}`) : undefined}
          onCancelGame={cancel}
          onClose={() => setMoreOpen(false)}
        />
      ) : (
        <ReportSheet
          visible={moreOpen}
          reports={[
            { type: 'game', id: game.id, label: 'Report game' },
            { type: 'user', id: game.host.id, label: `Report ${game.host.fullName}` },
          ]}
          block={game.host}
          onBlocked={goBack}
          onClose={() => setMoreOpen(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.surface },
  content: { paddingHorizontal: space[16], paddingBottom: space[20], gap: space[16] },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...typography['Title/Game'], color: colors.text.primary, flex: 1 },
  divider: { height: 1, backgroundColor: colors.border.default },
});
