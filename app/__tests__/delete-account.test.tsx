import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { deleteAccount } from '@/api/account';
import RootLayout from '@/app/_layout';
import DeleteAccountScreen from '@/app/settings/delete-account';
import { getAppleAuthorizationCode, getSession, onAuthChange, signedInWithApple, signOut, type Session } from '@/lib/auth';

jest.mock('@/api/usernames', () => ({ getMyUsername: jest.fn(async () => 'test_handle') }));
jest.mock('@/api/account', () => ({ deleteAccount: jest.fn() }));
jest.mock('@/lib/auth', () => ({
  getAppleAuthorizationCode: jest.fn(),
  getSession: jest.fn(),
  onAuthChange: jest.fn(),
  signedInWithApple: jest.fn(),
  signOut: jest.fn(),
}));
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn() }));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('expo-router', () => {
  const Stack = ({ children }: { children: React.ReactNode }) => children;
  Stack.Protected = function Protected({ guard, children }: { guard: boolean; children: React.ReactNode }) {
    return guard ? children : null;
  };
  Stack.Screen = function Screen({ name }: { name: string }) {
    if (name === 'settings/delete-account') {
      const DeleteScreen = jest.requireActual('@/app/settings/delete-account').default;
      return <DeleteScreen />;
    }
    if (name === '(auth)') {
      const AuthLayout = jest.requireActual('@/app/(auth)/_layout').default;
      return <AuthLayout />;
    }
    if (name === 'welcome') {
      const Welcome = jest.requireActual('@/app/(auth)/welcome').default;
      return <Welcome />;
    }
    return null;
  };
  return { Stack, router: { back: jest.fn() } };
});
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

const button = () => screen.getByRole('button', { name: 'Delete my account' });
const input = () => screen.getByLabelText('Type DELETE to confirm');
const session = { user: { id: 'user-1' } } as Session;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(deleteAccount).mockResolvedValue();
  jest.mocked(signOut).mockResolvedValue();
  jest.mocked(getSession).mockResolvedValue(null);
  jest.mocked(signedInWithApple).mockReturnValue(false);
  jest.mocked(onAuthChange).mockReturnValue(jest.fn());
});

test('explains which hosted games are deleted and which stay', async () => {
  await render(<DeleteAccountScreen />);
  expect(screen.getByText('This permanently deletes your account.')).toBeTruthy();
  expect(screen.getByText(/Games you host are deleted if no other players have joined/)).toBeTruthy();
  expect(screen.getByText(/Games with other joined players stay without a host/)).toBeTruthy();
});

test('only exact DELETE submits the account deletion request', async () => {
  await render(<DeleteAccountScreen />);
  expect(button()).toBeDisabled();
  await fireEvent.press(button());
  for (const value of ['delete', 'Delete', 'DELET', ' DELETE', 'DELETE ', 'DELETE\n', 'DELETE!']) {
    await fireEvent.changeText(input(), value);
    expect(button()).toBeDisabled();
    await fireEvent.press(button());
  }
  expect(deleteAccount).not.toHaveBeenCalled();
  await fireEvent.changeText(input(), 'DELETE');
  expect(button()).toBeEnabled();
  await fireEvent.changeText(input(), '');
  expect(button()).toBeDisabled();
  await fireEvent.changeText(input(), 'DELETE');
  await fireEvent.press(button());
  expect(deleteAccount).toHaveBeenCalledTimes(1);
});

test.each(['Cancel', 'Back'])('%s returns without requesting deletion', async (label) => {
  await render(<DeleteAccountScreen />);
  await fireEvent.changeText(input(), 'DEL');
  await fireEvent.press(screen.getByRole('button', { name: label }));
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(deleteAccount).not.toHaveBeenCalled();
});

test('deletes a Google account without opening the Apple sheet or sending a code', async () => {
  jest.mocked(getSession).mockResolvedValueOnce(session);
  await render(<DeleteAccountScreen />);
  await fireEvent.changeText(input(), 'DELETE');
  await fireEvent.press(button());
  expect(getAppleAuthorizationCode).not.toHaveBeenCalled();
  expect(deleteAccount).toHaveBeenCalledWith();
});

test('closing the Apple sheet keeps the account and shows no error', async () => {
  jest.mocked(signedInWithApple).mockReturnValue(true);
  jest.mocked(getAppleAuthorizationCode).mockResolvedValueOnce(null);
  await render(<DeleteAccountScreen />);
  await fireEvent.changeText(input(), 'DELETE');
  await fireEvent.press(button());
  expect(getAppleAuthorizationCode).toHaveBeenCalledTimes(1);
  expect(deleteAccount).not.toHaveBeenCalled();
  expect(signOut).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(button()).toBeEnabled();
});

test('an Apple deletion retry gets a fresh code after the function fails', async () => {
  jest.mocked(signedInWithApple).mockReturnValue(true);
  jest.mocked(getAppleAuthorizationCode).mockResolvedValueOnce('first-code').mockResolvedValueOnce('second-code');
  jest.mocked(deleteAccount).mockRejectedValueOnce(new Error('Deletion failed'));
  await render(<DeleteAccountScreen />);
  await fireEvent.changeText(input(), 'DELETE');
  await fireEvent.press(button());
  expect(screen.getByRole('alert')).toHaveTextContent(/Could not confirm account deletion/);
  expect(signOut).not.toHaveBeenCalled();
  await fireEvent.press(button());
  expect(deleteAccount).toHaveBeenNthCalledWith(1, 'first-code');
  expect(deleteAccount).toHaveBeenNthCalledWith(2, 'second-code');
  expect(signOut).toHaveBeenCalledTimes(1);
});

test('blocks repeated requests until the deletion response arrives', async () => {
  let resolve = () => {};
  jest.mocked(deleteAccount).mockReturnValue(new Promise<void>((done) => { resolve = done; }));
  await render(<DeleteAccountScreen />);
  await fireEvent.changeText(input(), 'DELETE');
  await fireEvent.press(button());
  expect(button()).toBeDisabled();
  await fireEvent.press(button());
  expect(deleteAccount).toHaveBeenCalledTimes(1);
  expect(signOut).not.toHaveBeenCalled();
  await act(async () => resolve());
  expect(signOut).toHaveBeenCalledTimes(1);
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
});

test('reports deletion failure and keeps the signed-in screen open', async () => {
  jest.mocked(getSession).mockResolvedValue(session);
  jest.mocked(deleteAccount).mockRejectedValue(new Error('Network unavailable'));
  await render(<RootLayout />);
  await fireEvent.changeText(input(), 'DELETE');
  await fireEvent.press(button());
  expect(screen.getByRole('alert')).toHaveTextContent(/Could not confirm account deletion/);
  expect(button()).toBeEnabled();
  expect(signOut).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Get started' })).toBeNull();
});

test('signs out after confirmed deletion and the auth gate shows Welcome', async () => {
  jest.mocked(getSession).mockResolvedValue(session);
  jest.mocked(signOut).mockImplementation(async () => {
    jest.mocked(getSession).mockResolvedValue(null);
    jest.mocked(onAuthChange).mock.lastCall?.[0](null);
  });
  await render(<RootLayout />);
  await fireEvent.changeText(input(), 'DELETE');
  await fireEvent.press(button());
  expect(signOut).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Get started' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
});

test('retries session cleanup without requesting deletion again', async () => {
  jest.mocked(getSession).mockResolvedValueOnce(session).mockResolvedValueOnce(session);
  await render(<DeleteAccountScreen />);
  await fireEvent.changeText(input(), 'DELETE');
  await fireEvent.press(button());
  expect(screen.getByRole('alert')).toHaveTextContent(/could not sign out/);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(signOut).toHaveBeenCalledTimes(2);
  expect(deleteAccount).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('alert')).toBeNull();
});
