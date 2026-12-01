import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { findPlayerByUsername, normalizeUsername, type FoundPlayer } from '@/api/usernames';
import { ButtonFilled } from '@/components/button-filled';
import { ButtonOutline } from '@/components/button-outline';
import { Field } from '@/components/field';
import { InitialsAvatar } from '@/components/initials-avatar';
import { usernameStyles } from '@/features/username/username-form';
import { initials } from '@/lib/initials';
import { colors, radius, space, typography } from '@/theme';

type SearchState = 'idle' | 'invalid' | 'loading' | 'error' | 'empty' | FoundPlayer;

export default function FindPlayersScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchState>('idle');
  const revision = useRef(0);
  const searching = useRef(false);

  useEffect(() => () => { revision.current++; }, []);

  const search = async () => {
    if (searching.current) return;
    const attempt = ++revision.current;
    if (!normalizeUsername(query, true)) {
      setResult('invalid');
      return;
    }
    searching.current = true;
    Keyboard.dismiss();
    setResult('loading');
    try {
      const player = await findPlayerByUsername(query);
      if (attempt === revision.current) setResult(player ?? 'empty');
    } catch {
      if (attempt === revision.current) setResult('error');
    } finally {
      if (attempt === revision.current) searching.current = false;
    }
  };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets style={usernameStyles.screen} contentContainerStyle={usernameStyles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.field}>
        <Field label="Player username" placeholder="@username" value={query} autoCapitalize="none" autoCorrect={false}
          onChangeText={(value) => { revision.current++; searching.current = false; setQuery(value); setResult('idle'); }}
          error={result === 'invalid' ? 'Enter a username with 3–20 letters, numbers, or underscores.' : undefined} />
      </View>
      <ButtonFilled label="Search" disabled={!query.trim() || result === 'loading'} onPress={() => void search()} />
      {result === 'loading' ? <ActivityIndicator accessibilityLabel="Searching players" /> : null}
      {result === 'error' ? (
        <>
          <Text role="alert" style={usernameStyles.body}>Couldn’t search for players.</Text>
          <ButtonOutline label="Try again" onPress={() => void search()} />
        </>
      ) : null}
      {result === 'empty' ? <Text accessibilityLiveRegion="polite" style={usernameStyles.body}>No players found. Check the exact username and try again.</Text> : null}
      {typeof result === 'object' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${result.display_name}, @${result.username}`} style={styles.row}
          onPress={() => router.push({ pathname: '/player/[id]', params: { id: result.id } })}>
          <InitialsAvatar initials={initials(result.display_name)} imageUrl={result.avatar_url} size={48} />
          <View style={styles.details}>
            <Text numberOfLines={2} style={styles.name}>{result.display_name}</Text>
            <Text style={usernameStyles.body}>@{result.username}</Text>
          </View>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[12], padding: space[12], borderRadius: radius.card, backgroundColor: colors.bg.surface },
  details: { flex: 1, gap: space[4] },
  name: { ...typography['Body/Strong'], color: colors.text.primary },
});
