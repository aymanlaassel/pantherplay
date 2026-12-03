// Onboarding step 2: pick a home campus. No GPS: the student picks it themselves.
// Figma's frame asks for location instead; issue #88 keeps it to a plain MMC/BBC picker.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getMyCampus, saveCampus } from '@/api/profile';
import { ButtonJoin } from '@/components/button-join';
import type { Campus } from '@/components/campus-toggle';
import { Chip } from '@/components/chip';
import { StepHeader } from '@/features/onboarding/step-header';
import { EditLoadState } from '@/features/settings/edit-load-state';
import { useMounted } from '@/lib/use-mounted';
import { colors, space, typography } from '@/theme';

const CAMPUS_OPTIONS: { campus: Campus; label: string }[] = [
  { campus: 'MMC', label: 'Modesto Maidique Campus (MMC)' },
  { campus: 'BBC', label: 'Biscayne Bay Campus (BBC)' },
];

// `mode="edit"` is Settings > Home campus (app/settings/campus.tsx, W8-38): no step bar, the
// button says Save, and saving goes back to Settings instead of on to the next step.
type CampusScreenProps = { mode?: 'onboarding' | 'edit' };

export default function CampusScreen({ mode = 'onboarding' }: CampusScreenProps) {
  const editing = mode === 'edit';
  const [campus, setCampus] = useState<Campus | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Edit mode waits for the saved answer before showing the form; onboarding doesn't.
  const [load, setLoad] = useState<'loading' | 'failed' | 'ready'>(editing ? 'loading' : 'ready');
  const [attempt, setAttempt] = useState(0);
  const isMounted = useMounted();

  // If they picked a campus before (and closed the app), start with it picked.
  // If reading it fails, they just pick again (in edit mode, they get Try again).
  useEffect(() => {
    let active = true;
    getMyCampus().then(
      (saved) => {
        if (!active) return;
        if (saved) setCampus(saved);
        setLoad('ready');
      },
      () => {
        if (active && editing) setLoad('failed');
      },
    );
    return () => { active = false; };
  }, [attempt, editing]);

  const onNext = async () => {
    if (!campus) return;
    setSaving(true);
    setError(null);
    try {
      await saveCampus(campus);
      // They may have gone back while it was saving.
      if (!isMounted()) return;
      if (editing) router.back();
      else router.push('./sports');
    } catch {
      setError("Couldn't save your campus. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (load !== 'ready') {
    const retry = () => {
      setLoad('loading');
      setAttempt((value) => value + 1);
    };
    return <EditLoadState what="campus" failed={load === 'failed'} onRetry={retry} />;
  }

  return (
    // In edit mode the Settings header sits on top, so only the bottom and sides need the safe area.
    <SafeAreaView style={styles.screen} edges={editing ? ['bottom', 'left', 'right'] : undefined}>
      {editing ? null : <StepHeader step={2} />}

      <View style={styles.intro}>
        <Text style={styles.title}>Which campus?</Text>
        <Text style={styles.subtitle}>We show games on your campus first. You can switch any time.</Text>
      </View>

      <View style={styles.options}>
        {CAMPUS_OPTIONS.map((option) => (
          <Chip
            key={option.campus}
            label={option.label}
            selected={campus === option.campus}
            onPress={() => setCampus(option.campus)}
          />
        ))}
      </View>

      <View style={styles.actions}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <ButtonJoin label={editing ? 'Save' : 'Next'} onPress={() => void onNext()} disabled={!campus || saving} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen, paddingHorizontal: space[20], paddingBottom: space[12] },
  intro: { gap: space[8] },
  title: { ...typography['Title/Game'], color: colors.text.primary },
  subtitle: { ...typography['Body/Regular'], color: colors.text.muted },
  options: { flex: 1, justifyContent: 'center', gap: space[12] },
  actions: { gap: space[12] },
  error: { ...typography.Caption, color: colors.text.error, textAlign: 'center' },
});
