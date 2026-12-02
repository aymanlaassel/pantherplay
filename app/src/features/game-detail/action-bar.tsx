// Figma: Action bar (104:304). The sticky bottom button; its label and look follow the game state.
// Leave asks first in a bottom sheet; the host gets Cancel game instead, since a host can't leave.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Game, JoinResult } from '@/api/types';
import { BottomSheet } from '@/components/bottom-sheet';
import { ButtonFilled } from '@/components/button-filled';
import { ButtonJoin } from '@/components/button-join';
import { ButtonOutline } from '@/components/button-outline';
import { CONFIRM_CANCEL } from '@/features/game-detail/host-options';
import { confirmDestructive } from '@/lib/confirm';
import { gameState, type GameState } from '@/lib/game-state';
import { ordinal } from '@/lib/ordinal';
import { colors, space, typography } from '@/theme';

export const ACTION_LABEL: Record<GameState, string> = {
  open: 'Join game',
  'starting-soon': 'Join game',
  confirmed: 'Join game',
  'almost-full': 'Join game',
  full: 'Join waitlist',
  joined: 'Leave game',
  cancelled: 'Game cancelled',
};

const ANSWER_LABEL: Record<JoinResult, string> = { joined: 'Joined', waitlisted: 'Waitlisted' };

type ActionBarProps = {
  game: Game;
  answer: JoinResult | null;
  busy: boolean;
  failed: boolean;
  onJoin: () => void;
  onLeave: () => void;
  onCancel: () => void;
};

export function ActionBar({ game, answer, busy, failed, onJoin, onLeave, onCancel }: ActionBarProps) {
  const insets = useSafeAreaInsets();
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const state = gameState(game);
  const cancelled = state === 'cancelled';
  const inGame = game.myStatus !== null;
  const label = ACTION_LABEL[cancelled ? 'cancelled' : inGame ? 'joined' : state];
  // After a reload, Waitlisted still shows: unlike Joined, it has no badge.
  const saved = game.myStatus === 'waitlisted' ? 'waitlisted' : null;
  // The answer from tapping Join, only while it matches the database: a live update can move me off the waitlist.
  const place = cancelled ? null : answer === game.myStatus ? answer : saved;
  const position = place === 'waitlisted' ? game.waitlistPosition : null;

  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom + space[12] }]}>
      {failed ? <Text style={[styles.note, styles.error]}>{"That didn't work. Try again."}</Text> : null}
      {place ? (
        <Text accessibilityLiveRegion="polite" style={styles.note}>
          {ANSWER_LABEL[place]}
        </Text>
      ) : null}
      {game.isHost && !cancelled ? (
        <ButtonOutline label="Cancel game" disabled={busy} onPress={() => confirmDestructive(CONFIRM_CANCEL, onCancel)} />
      ) : inGame || cancelled ? (
        <ButtonOutline label={label} disabled={cancelled || busy} onPress={() => setConfirmingLeave(true)} />
      ) : (
        <ButtonJoin label={label} disabled={busy} onPress={onJoin} />
      )}
      {position ? <Text style={styles.position}>{`${ordinal(position)} on the waitlist`}</Text> : null}
      <BottomSheet visible={confirmingLeave} closeLabel="Close leave confirmation" onClose={() => setConfirmingLeave(false)}>
        <Text style={styles.title}>Leave this game?</Text>
        <Text style={styles.body}>{"You can join again later if there's still room."}</Text>
        <ButtonFilled
          label="Leave"
          disabled={busy}
          onPress={() => {
            setConfirmingLeave(false);
            onLeave();
          }}
        />
        <ButtonOutline label="Cancel" onPress={() => setConfirmingLeave(false)} />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    padding: space[16],
    gap: space[8],
    backgroundColor: colors.bg.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border.default,
  },
  note: { ...typography['Body/Strong'], color: colors.text.success, textAlign: 'center' },
  error: { color: colors.text.error },
  title: { ...typography.Price, color: colors.text.primary },
  body: { ...typography['Body/Regular'], color: colors.text.muted },
  position: { ...typography['Body/Regular'], color: colors.text.muted, textAlign: 'center' },
});
