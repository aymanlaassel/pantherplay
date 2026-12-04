// Onboarding: shows the photo from the login provider (Google for now), or initials when there isn't one.
// Tapping it picks a photo from the phone and saves it right away (W8-53), so it's saved before
// onboarding finishes. The step stays skippable.
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { uploadAvatar } from '@/api/profile';
import { ButtonFilled } from '@/components/button-filled';
import { InitialsAvatar } from '@/components/initials-avatar';
import { pickPhoto } from '@/features/profile/pick-photo';
import { getProviderProfile } from '@/lib/auth';
import { initials } from '@/lib/initials';
import { useMounted } from '@/lib/use-mounted';
import { colors, space, typography } from '@/theme';

export default function PhotoScreen() {
  const [name, setName] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const picking = useRef(false);
  const isMounted = useMounted();

  // Runs once when the screen opens and fills in the Google name and photo if there are any.
  useEffect(() => {
    getProviderProfile().then((profile) => {
      setName(profile.name);
      // Keep a photo they already picked if this answer arrives late.
      setPhotoUrl((current) => current ?? profile.photoUrl);
    });
  }, []);

  // Picks a photo and saves it. Cancelling changes nothing; a failed upload keeps the photo shown before.
  const changePhoto = async () => {
    if (picking.current) return;
    picking.current = true;
    setError(undefined);
    try {
      const photo = await pickPhoto();
      if (!photo) return;
      setBusy(true);
      const saved = await uploadAvatar(photo);
      if (isMounted()) setPhotoUrl(saved.avatarUrl);
    } catch {
      if (isMounted()) setError('Couldn’t save your photo. Try again.');
    } finally {
      picking.current = false;
      if (isMounted()) setBusy(false);
    }
  };

  // Skip and Continue both go to the next step. A picked photo is already saved; they wait while it uploads.
  const goNext = () => router.push('./enable-notifications');

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.content}>
        <Text style={styles.title}>Add a profile photo</Text>
        <Text style={styles.subtitle}>Teammates see it on your games and profile.</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose a photo"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => void changePhoto()}
          style={({ pressed }) => pressed && styles.pressed}>
          <InitialsAvatar size="large" initials={name ? initials(name) : ''} imageUrl={photoUrl} />
        </Pressable>
        {error ? (
          <Text role="alert" style={styles.error}>{error}</Text>
        ) : (
          <Text style={styles.hint}>{busy ? 'Saving your photo…' : 'Tap the photo to choose one.'}</Text>
        )}
      </View>

      <View style={styles.actions}>
        <Pressable onPress={goNext} disabled={busy} accessibilityRole="button" accessibilityState={{ disabled: busy }} style={({ pressed }) => pressed && styles.pressed}>
          <Text style={styles.skip}>Skip for now</Text>
        </Pressable>
        <ButtonFilled label="Continue" disabled={busy} onPress={goNext} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen, paddingHorizontal: space[20], paddingBottom: space[12] },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[16] },
  title: { ...typography['Title/Game'], color: colors.text.primary, textAlign: 'center' },
  subtitle: { ...typography['Body/Regular'], color: colors.text.muted, textAlign: 'center' },
  actions: { gap: space[16] },
  skip: { ...typography.Button, color: colors.text.muted, textAlign: 'center' },
  hint: { ...typography.Caption, color: colors.text.muted, textAlign: 'center' },
  error: { ...typography.Caption, color: colors.text.error, textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
