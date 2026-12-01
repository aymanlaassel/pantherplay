import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text } from 'react-native';

import { getMyUsername } from '@/api/usernames';
import { ButtonOutline } from '@/components/button-outline';
import { UsernameForm, usernameStyles } from '@/features/username/username-form';

export default function UsernameSettingsScreen() {
  const [username, setUsername] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getMyUsername().then(
      (value) => { if (active) setUsername(value ?? ''); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [attempt]);

  return (
    <ScrollView automaticallyAdjustKeyboardInsets style={usernameStyles.screen} contentContainerStyle={usernameStyles.content} keyboardShouldPersistTaps="handled">
      {failed ? (
        <>
          <Text role="alert" style={usernameStyles.body}>Couldn’t load your username.</Text>
          <ButtonOutline label="Try again" onPress={() => { setFailed(false); setAttempt((value) => value + 1); }} />
        </>
      ) : username === null ? <ActivityIndicator accessibilityLabel="Loading username" /> : (
        <>
          {username ? <Text style={usernameStyles.title} accessibilityLiveRegion="polite">@{username}</Text> : null}
          <UsernameForm key={username} initial={username} onSaved={setUsername} />
        </>
      )}
    </ScrollView>
  );
}
