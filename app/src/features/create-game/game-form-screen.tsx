// The Create game form as a full screen: title and Close, the fields, and the footer button.
// Edit game reuses it with the game's details filled in and the sport locked (W8-36).
import { router, type Href } from 'expo-router';
import { useRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ButtonFilled } from '@/components/button-filled';
import { colors, space, typography } from '@/theme';

import { confirmDiscard } from './confirm-discard';
import { GameCrowd } from './game-crowd';
import { GameDetails } from './game-details';
import { useGameForm, type GameFormSave } from './use-game-form';
import type { GameForm } from './validate';

type GameFormScreenProps = {
  title: string;
  submitLabel: string;
  discardTitle: string;
  // Where Close goes when there's no screen behind (a page opened directly, like a web refresh).
  fallback: Href;
  initial?: () => GameForm;
  save?: GameFormSave;
  sportLocked?: boolean;
  // Edit game: Players can't go below the players already joined (W8-49). Create game leaves it at 2.
  minPlayers?: number;
};

export function GameFormScreen({ title, submitLabel, discardTitle, fallback, initial, save, sportLocked = false, minPlayers }: GameFormScreenProps) {
  const { form, set, errors, status, isDirty, posting, submit } = useGameForm(initial, save);
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);

  // Every error-prone field that starts empty is in the top section, so jump there.
  const post = async () => {
    if ((await submit()) === 'invalid') scroll.current?.scrollTo({ y: 0, animated: true });
  };

  const leave = () => (router.canGoBack() ? router.back() : router.replace(fallback));
  const close = () => (isDirty ? confirmDiscard(discardTitle, leave) : leave());

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        {/* Not while saving: the save can't be taken back, so Discard would be a lie. */}
        <Pressable onPress={close} disabled={posting} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}>
          <Text style={styles.closeText}>Close</Text>
        </Pressable>
      </View>
      <ScrollView ref={scroll} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        {/* Sport is the only starred field, so a locked sport leaves nothing to explain. */}
        {sportLocked ? null : <Text style={styles.legend}>* Required. Everything else is pre-filled.</Text>}
        <GameDetails form={form} errors={errors} set={set} sportLocked={sportLocked} />
        <GameCrowd form={form} errors={errors} set={set} minPlayers={minPlayers} />
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space[12] }]}>
        <Text accessibilityLiveRegion="polite" style={styles.status}>
          {status}
        </Text>
        <ButtonFilled label={submitLabel} onPress={post} disabled={posting} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: space[16] },
  title: { ...typography['Title/Game'], color: colors.text.primary },
  close: { minHeight: 44, paddingHorizontal: space[8], justifyContent: 'center' },
  closeText: { ...typography['Body/Strong'], color: colors.text.primary },
  legend: { ...typography.Caption, color: colors.text.muted },
  form: { padding: space[16], gap: space[20] },
  footer: { padding: space[16], gap: space[8], backgroundColor: colors.bg.surface, borderTopWidth: 1, borderTopColor: colors.border.default },
  status: { ...typography.Caption, color: colors.text.muted },
});
