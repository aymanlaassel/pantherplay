// Edit profile, opened from "Edit profile" on Profile and from the profile card in Settings.
// Tapping the photo picks a new one from the phone and saves it right away (W8-53). The name is saved
// with Save, which goes back; Profile, Settings and the Home header reload on focus.
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DISPLAY_NAME_REQUIRED, getProfile, updateProfile, uploadAvatar } from '@/api/profile';
import type { Profile } from '@/api/types';
import { ButtonFilled } from '@/components/button-filled';
import { ButtonOutline } from '@/components/button-outline';
import { Field } from '@/components/field';
import { InitialsAvatar } from '@/components/initials-avatar';
import { pickPhoto } from '@/features/profile/pick-photo';
import { initials } from '@/lib/initials';
import { useMounted } from '@/lib/use-mounted';
import { colors, space, typography } from '@/theme';

const NAME_MAX_LENGTH = 50;

export default function EditProfileScreen() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Ignore the answer if the screen closed while it was on its way.
    let active = true;
    getProfile().then(
      (value) => { if (active) setProfile(value); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [attempt]);

  return (
    <ScrollView automaticallyAdjustKeyboardInsets style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {failed ? (
        <>
          <Text role="alert" style={styles.message}>Couldn’t load your profile.</Text>
          <ButtonOutline label="Try again" onPress={() => { setFailed(false); setAttempt((value) => value + 1); }} />
        </>
      ) : profile === null ? (
        <ActivityIndicator accessibilityLabel="Loading profile" color={colors.icon.active} />
      ) : (
        <EditForm profile={profile} />
      )}
    </ScrollView>
  );
}

// The form, shown once the profile has loaded so the name field starts with the current name.
function EditForm({ profile }: { profile: Profile }) {
  const [name, setName] = useState(profile.fullName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  // Stops a second tap from saving twice while the first save is on its way.
  const saving = useRef(false);
  const savingPhoto = useRef(false);
  const isMounted = useMounted();

  // Picks a photo and saves it. Cancelling the picker changes nothing; a failed upload keeps the old photo.
  const changePhoto = async () => {
    if (savingPhoto.current) return;
    savingPhoto.current = true;
    setPhotoError(undefined);
    try {
      const photo = await pickPhoto();
      if (!photo) return;
      setPhotoBusy(true);
      const saved = await uploadAvatar(photo);
      if (isMounted()) setAvatarUrl(saved.avatarUrl);
    } catch {
      if (isMounted()) setPhotoError('Couldn’t save your photo. Try again.');
    } finally {
      savingPhoto.current = false;
      if (isMounted()) setPhotoBusy(false);
    }
  };

  const trimmed = name.trim();
  const unchanged = trimmed === profile.fullName;

  const save = async () => {
    if (saving.current || unchanged) return;
    if (!trimmed) {
      setError(DISPLAY_NAME_REQUIRED);
      return;
    }
    saving.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await updateProfile({ fullName: trimmed });
      // They may have swiped back while it was saving.
      if (!isMounted()) return;
      Keyboard.dismiss();
      router.back();
    } catch {
      setError('Couldn’t save your profile. Try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={styles.form}>
      <View style={styles.photo}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change photo"
          accessibilityState={{ disabled: photoBusy }}
          disabled={photoBusy}
          onPress={() => void changePhoto()}
          style={({ pressed }) => pressed && styles.pressed}>
          <InitialsAvatar initials={initials(trimmed || profile.fullName) || '?'} imageUrl={avatarUrl} size="large" />
        </Pressable>
        {photoError ? (
          <Text role="alert" style={styles.photoError}>{photoError}</Text>
        ) : (
          <Text style={styles.caption}>{photoBusy ? 'Saving your photo…' : 'Tap your photo to change it.'}</Text>
        )}
      </View>
      <View style={styles.field}>
        <Field
          label="Display name"
          required
          value={name}
          maxLength={NAME_MAX_LENGTH}
          autoCapitalize="words"
          autoCorrect={false}
          error={error ?? (trimmed ? undefined : DISPLAY_NAME_REQUIRED)}
          onChangeText={(text) => {
            setName(text);
            setError(undefined);
          }}
        />
      </View>
      <ButtonFilled label={busy ? 'Saving…' : 'Save'} disabled={busy || !trimmed || unchanged} onPress={() => void save()} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg.screen },
  content: { padding: space[20], gap: space[16] },
  message: { ...typography['Body/Regular'], color: colors.text.muted },
  form: { gap: space[20] },
  photo: { alignItems: 'center', gap: space[12] },
  caption: { ...typography.Caption, color: colors.text.muted, textAlign: 'center' },
  photoError: { ...typography.Caption, color: colors.text.error, textAlign: 'center' },
  pressed: { opacity: 0.7 },
  field: { flexDirection: 'row' },
});
