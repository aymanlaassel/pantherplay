import { useContext, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ButtonOutline } from '@/components/button-outline';
import { UsernameForm, UsernameSavedContext, usernameStyles } from '@/features/username/username-form';
import { signOut } from '@/lib/auth';

export default function ChooseUsernameScreen() {
  const refreshUsername = useContext(UsernameSavedContext);
  const [signOutFailed, setSignOutFailed] = useState(false);

  return (
    <SafeAreaView style={usernameStyles.screen}>
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={usernameStyles.content}>
        <Text style={usernameStyles.title}>Choose a username</Text>
        <UsernameForm onSaved={refreshUsername} />
        {signOutFailed ? <Text role="alert" style={usernameStyles.body}>Couldn’t sign out. Try again.</Text> : null}
        <ButtonOutline label="Sign out" onPress={() => { void signOut({ scope: 'local' }).catch(() => setSignOutFailed(true)); }} />
      </ScrollView>
    </SafeAreaView>
  );
}
