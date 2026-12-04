import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { getMyUsername } from '@/api/usernames';
import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { ButtonOutline } from '@/components/button-outline';
import { UsernameSavedContext, usernameStyles } from '@/features/username/username-form';
import { getSession, onAuthChange, signOut, type Session } from '@/lib/auth';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    BarlowCondensed_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });

  // The auth gate: who is signed in, and whether we've checked the phone for a saved session yet.
  const [session, setSession] = useState<Session | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const userId = session?.user.id;
  const [usernameStatus, setUsernameStatus] = useState<{ userId: string; status: 'ready' | 'missing' | 'error' }>();
  const [usernameAttempt, setUsernameAttempt] = useState(0);
  const refreshUsername = useCallback(() => setUsernameAttempt((attempt) => attempt + 1), []);
  const [signOutFailed, setSignOutFailed] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getMyUsername(userId).then(
      (username) => { if (active) setUsernameStatus({ userId, status: username ? 'ready' : 'missing' }); },
      () => { if (active) setUsernameStatus({ userId, status: 'error' }); },
    );
    return () => { active = false; };
  }, [userId, usernameAttempt]);

  useEffect(() => {
    let active = true;
    let receivedAuthEvent = false;
    const stop = onAuthChange((next) => {
      receivedAuthEvent = true;
      if (!active) return;
      if (!next) setUsernameStatus(undefined);
      setSession(next);
    });
    getSession()
      .then((saved) => { if (active && !receivedAuthEvent) setSession(saved); })
      .catch(() => { if (active && !receivedAuthEvent) setSession(null); })
      .finally(() => { if (active) setSessionChecked(true); });
    return () => { active = false; stop(); };
  }, []);

  // Rendering nothing keeps the native splash up (the overlay hides it), so text never flashes in a fallback font.
  // On a font error we continue with system fonts rather than block the app on the splash.
  if (!fontsLoaded && !fontError) {
    return null;
  }
  // Same for the session check, so a signed-in person never sees Welcome flash by.
  if (!sessionChecked) {
    return null;
  }
  const signedIn = session !== null;
  const status = usernameStatus?.userId === userId ? usernameStatus?.status : undefined;

  if (signedIn && (!status || status === 'error')) {
    return (
      <View style={[usernameStyles.screen, usernameStyles.content]}>
        <AnimatedSplashOverlay />
        {status === 'error' ? (
          <>
            <Text role="alert" style={usernameStyles.body}>Couldn’t check your username.</Text>
            <ButtonOutline label="Try again" onPress={() => { setUsernameStatus(undefined); refreshUsername(); }} />
            <ButtonOutline label="Sign out" onPress={() => { void signOut({ scope: 'local' }).catch(() => setSignOutFailed(true)); }} />
            {signOutFailed ? <Text role="alert" style={usernameStyles.body}>Couldn’t sign out. Try again.</Text> : null}
          </>
        ) : <ActivityIndicator accessibilityLabel="Checking username" />}
      </View>
    );
  }

  // Protected routes can be the initial URL or be restored on reload. Give
  // each failed guard an explicit destination instead of a filesystem fallback.
  const entry = !signedIn ? '/welcome' : status === 'missing' ? '/choose-username' : '/';

  return (
    <UsernameSavedContext.Provider value={refreshUsername}>
      <AnimatedSplashOverlay />
      <Stack>
        <Stack.Protected guard={signedIn && status === 'missing'} redirectTo={entry}>
          <Stack.Screen name="choose-username" options={{ headerShown: false, gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && status === 'ready'} redirectTo={entry}>
          <Stack.Screen name="(tabs)" options={{headerShown: false}} />
          <Stack.Screen name="(onboarding)" options={{headerShown: false}} />
          <Stack.Screen name="game/[id]" options={{headerShown: false}} />
          <Stack.Screen name="chat/[id]" options={{ headerBackButtonDisplayMode: 'minimal' }} />
          <Stack.Screen name="notifications" options={{headerShown: false}} />
          <Stack.Screen name="player/[id]" options={{headerShown: false}} />
          <Stack.Screen name="new-chat" options={{ title: 'New Chat', headerTransparent: false, headerBackButtonDisplayMode: 'minimal' }} />
          <Stack.Screen name="find-players" options={{ title: 'Find Players', headerTransparent: false, headerBackButtonDisplayMode: 'minimal' }} />
          <Stack.Screen name="settings/username" options={{ title: 'Username', headerTransparent: false, headerBackButtonDisplayMode: 'minimal' }} />
          <Stack.Screen name="settings/sports" options={{ title: 'Sports & levels', headerTransparent: false, headerBackButtonDisplayMode: 'minimal' }} />
          <Stack.Screen name="settings/campus" options={{ title: 'Home campus', headerTransparent: false, headerBackButtonDisplayMode: 'minimal' }} />
          <Stack.Screen name="settings/profile" options={{ title: 'Edit profile', headerTransparent: false, headerBackButtonDisplayMode: 'minimal' }} />
          <Stack.Screen name="settings/index" options={{headerShown: false}} />
          <Stack.Screen name="settings/delete-account" options={{headerShown: false}} />
          <Stack.Screen name="settings/blocked" options={{headerShown: false}} />
          <Stack.Screen name="game/create" options={{presentation: 'fullScreenModal', headerShown: false}} />
          <Stack.Screen name="game/edit/[id]" options={{presentation: 'fullScreenModal', headerShown: false}} />
          <Stack.Protected guard={__DEV__} redirectTo="/">
            <Stack.Screen name="theme-preview" />
            <Stack.Screen name="dev/components" />
          </Stack.Protected>
        </Stack.Protected>
        <Stack.Protected guard={!signedIn} redirectTo={entry}>
          <Stack.Screen name="(auth)" options={{headerShown: false}} />
        </Stack.Protected>
      </Stack>
    </UsernameSavedContext.Provider>
  );
}
