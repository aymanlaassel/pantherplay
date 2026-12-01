import { createContext, useRef, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';

import { normalizeUsername, saveUsername, USERNAME_FORMAT } from '@/api/usernames';
import { ButtonFilled } from '@/components/button-filled';
import { Field } from '@/components/field';
import { colors, space, typography } from '@/theme';

export const UsernameSavedContext = createContext<() => void>(() => {});

export function UsernameForm({ initial = '', onSaved }: { initial?: string; onSaved: (username: string) => void }) {
  const [draft, setDraft] = useState(initial);
  const [savedUsername, setSavedUsername] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const saving = useRef(false);

  const submit = async () => {
    if (saving.current) return;
    const username = normalizeUsername(draft);
    if (username === savedUsername) return;
    if (!username) {
      setError(USERNAME_FORMAT);
      return;
    }
    saving.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const saved = await saveUsername(draft);
      setSavedUsername(saved);
      Keyboard.dismiss();
      onSaved(saved);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Couldn’t save your username.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text style={styles.body}>Your username is public. Signed-in players can search for it to see your display name and profile photo.</Text>
      <Text style={styles.body}>{USERNAME_FORMAT}</Text>
      <View style={styles.field}>
        <Field label="Username" value={draft} onChangeText={(text) => { setDraft(text); setError(undefined); }}
          autoCapitalize="none" autoCorrect={false} error={error} />
      </View>
      <ButtonFilled label={busy ? 'Saving…' : 'Save username'} disabled={busy || !draft.trim() || normalizeUsername(draft) === savedUsername} onPress={() => void submit()} />
    </View>
  );
}

export const usernameStyles = StyleSheet.create({
  screen: { flex: 1, padding: space[20], backgroundColor: colors.bg.screen },
  content: { gap: space[16] },
  title: { ...typography['Title/Game'], color: colors.text.primary },
  body: { ...typography['Body/Regular'], color: colors.text.muted },
});

const styles = StyleSheet.create({
  form: { gap: space[12] },
  field: { flexDirection: 'row' },
  body: usernameStyles.body,
});
