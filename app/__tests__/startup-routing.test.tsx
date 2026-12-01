import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { useContext } from 'react';
import { Text } from 'react-native';

import { getMyUsername } from '@/api/usernames';
import AuthLayout from '@/app/(auth)/_layout';
import OnboardingLayout from '@/app/(onboarding)/_layout';
import RootLayout from '@/app/_layout';
import { UsernameSavedContext } from '@/features/username/username-form';
import { getSession, type Session } from '@/lib/auth';

jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn() }));
jest.mock('@/components/animated-icon', () => ({ AnimatedSplashOverlay: () => null }));
jest.mock('@/api/usernames', () => ({ getMyUsername: jest.fn() }));
jest.mock('@/lib/auth', () => ({ getSession: jest.fn(), onAuthChange: () => () => {} }));

const session = { user: { id: 'player' } } as Session;
function ChooseUsernameRoute() {
  const refresh = useContext(UsernameSavedContext);
  return <Text onPress={refresh}>Choose Username route</Text>;
}

const routes = {
  _layout: RootLayout,
  '(auth)/_layout': AuthLayout,
  '(auth)/welcome': () => <Text>Welcome route</Text>,
  '(auth)/sign-in': () => <Text>Sign in route</Text>,
  '(tabs)/index': () => <Text>Discover route</Text>,
  '(onboarding)/_layout': OnboardingLayout,
  '(onboarding)/adult': () => <Text>Adult route</Text>,
  '(onboarding)/campus': () => null,
  '(onboarding)/sports': () => null,
  '(onboarding)/photo': () => null,
  '(onboarding)/enable-notifications': () => null,
  'choose-username': ChooseUsernameRoute,
  'new-chat': () => <Text>New Chat route</Text>,
  'find-players': () => <Text>Find Players route</Text>,
  'game/[id]': () => null,
  'chat/[id]': () => null,
  notifications: () => null,
  'player/[id]': () => null,
  'settings/username': () => null,
  'settings/index': () => null,
  'settings/delete-account': () => null,
  'settings/blocked': () => null,
  'game/create': () => null,
  'theme-preview': () => <Text>Theme preview route</Text>,
  'dev/components': () => <Text>Components preview route</Text>,
};

test.each([
  ['signed out at startup', '/', null, null, 'Welcome route'],
  ['signed out with a preview link', '/theme-preview', null, null, 'Welcome route'],
  ['signed in without a username at startup', '/', session, null, 'Choose Username route'],
  ['signed in without a username with a preview link', '/theme-preview', session, null, 'Choose Username route'],
  ['signed in without a username with a dev components link', '/dev/components', session, null, 'Choose Username route'],
  ['signed in without a username with a new chat link', '/new-chat', session, null, 'Choose Username route'],
  ['signed in without a username with an app link', '/find-players', session, null, 'Choose Username route'],
  ['signed in with a username at startup', '/', session, 'player_one', 'Discover route'],
  ['signed in with a username on the setup URL', '/choose-username', session, 'player_one', 'Discover route'],
])('%s resolves to the correct screen', async (_case, initialUrl, savedSession, username, expected) => {
  jest.mocked(getSession).mockResolvedValue(savedSession);
  jest.mocked(getMyUsername).mockResolvedValue(username);
  await renderRouter(routes, { initialUrl });
  expect(await screen.findByText(expected)).toBeTruthy();
  expect(screen.queryByText('Theme preview route')).toBeNull();
  expect(screen.queryByText('Components preview route')).toBeNull();
});

test('saving a username leaves setup and opens the normal app in the same session', async () => {
  jest.mocked(getSession).mockResolvedValue(session);
  jest.mocked(getMyUsername).mockResolvedValueOnce(null).mockResolvedValueOnce('player_one');
  await renderRouter(routes, { initialUrl: '/' });
  await fireEvent.press(await screen.findByText('Choose Username route'));
  expect(await screen.findByText('Discover route')).toBeTruthy();
  expect(screen.queryByText('Choose Username route')).toBeNull();
});
