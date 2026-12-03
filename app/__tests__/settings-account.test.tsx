// W8-38: Settings shows real values for Sports & levels, Home campus and Notifications, and each row works.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { AppState, Linking } from 'react-native';

import { getMyCampus, getMySports, saveCampus, saveSports } from '@/api/profile';
import CampusScreen from '@/app/(onboarding)/campus';
import SportsScreen from '@/app/(onboarding)/sports';
import SettingsScreen from '@/app/settings';
import EditCampusScreen from '@/app/settings/campus';
import EditSportsScreen from '@/app/settings/sports';
import { sportsLabel } from '@/features/settings/use-account-values';

type Effect = () => void | (() => void);
const mockFocus: Effect[] = [];

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  // Like the real hook it runs on mount; tests fire it again to simulate coming back to Settings.
  useFocusEffect: (effect: Effect) => {
    mockFocus.push(effect);
    require('react').useEffect(effect, [effect]);
  },
}));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  IosAuthorizationStatus: { PROVISIONAL: 3 },
}));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/safety', () => require('@/mock/safety-api'));
jest.mock('@/api/privacy', () => require('@/mock/privacy-api'));
jest.mock('@/api/profile', () => ({
  getMyCampus: jest.fn(),
  getMySports: jest.fn(),
  getProfile: jest.fn().mockResolvedValue({ id: 'u1', fullName: 'Maria Gonzalez', avatarUrl: null, campus: 'MMC' }),
  saveCampus: jest.fn(),
  saveSports: jest.fn(),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/auth', () => ({ signOut: jest.fn() }));

const permission = (granted: boolean) =>
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted, ios: { status: granted ? 2 : 1 } } as never);

beforeEach(() => {
  jest.clearAllMocks();
  mockFocus.length = 0;
  jest.mocked(getMySports).mockResolvedValue([
    { sport: 'soccer', level: 'beginner' },
    { sport: 'tennis', level: 'advanced' },
    { sport: 'volleyball', level: 'intermediate' },
  ]);
  jest.mocked(getMyCampus).mockResolvedValue('BBC');
  permission(true);
});

describe('the values', () => {
  test('Sports & levels, Home campus and Notifications show the real values', async () => {
    await render(<SettingsScreen />);
    expect(await screen.findByRole('button', { name: 'Sports & levels, 3 sports' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Home campus, BBC' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notifications, On' })).toBeTruthy();
    for (const old of ['2 sports', 'MMC']) expect(screen.queryByText(old)).toBeNull();
  });

  test('Notifications shows Off when the phone does not allow them', async () => {
    permission(false);
    await render(<SettingsScreen />);
    expect(await screen.findByRole('button', { name: 'Notifications, Off' })).toBeTruthy();
  });

  test('no sports and no campus say so', async () => {
    jest.mocked(getMySports).mockResolvedValue([]);
    jest.mocked(getMyCampus).mockResolvedValue(null);
    await render(<SettingsScreen />);
    expect(await screen.findByRole('button', { name: 'Sports & levels, None' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Home campus, Not set' })).toBeTruthy();
  });

  test('a value that fails to load is left blank, not made up', async () => {
    jest.mocked(getMyCampus).mockRejectedValue(new Error('offline'));
    await render(<SettingsScreen />);
    await screen.findByRole('button', { name: 'Sports & levels, 3 sports' });
    expect(screen.getByRole('button', { name: 'Home campus' })).toBeTruthy();
  });

  test('sportsLabel counts in words', () => {
    expect([0, 1, 2].map(sportsLabel)).toEqual(['None', '1 sport', '2 sports']);
  });
});

describe('the rows', () => {
  test('Sports & levels and Home campus open their edit screens', async () => {
    await render(<SettingsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Sports & levels, 3 sports' }));
    expect(router.push).toHaveBeenCalledWith('/settings/sports');
    await fireEvent.press(screen.getByRole('button', { name: 'Home campus, BBC' }));
    expect(router.push).toHaveBeenCalledWith('/settings/campus');
  });

  test('Notifications opens the phone settings', async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await render(<SettingsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Notifications, On' }));
    expect(open).toHaveBeenCalled();
  });

  test('coming back from the phone settings shows the new permission', async () => {
    let onChange: (state: string) => void = () => {};
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      onChange = listener as (state: string) => void;
      return { remove: jest.fn() } as never;
    });
    await render(<SettingsScreen />);
    await screen.findByRole('button', { name: 'Notifications, On' });

    permission(false);
    await act(async () => onChange('active'));
    expect(screen.getByRole('button', { name: 'Notifications, Off' })).toBeTruthy();
  });

  test('coming back to Settings after an edit shows the saved value', async () => {
    await render(<SettingsScreen />);
    await screen.findByRole('button', { name: 'Home campus, BBC' });

    jest.mocked(getMyCampus).mockResolvedValue('MMC');
    await act(async () => void mockFocus[mockFocus.length - 1]());
    expect(await screen.findByRole('button', { name: 'Home campus, MMC' })).toBeTruthy();
  });
});

describe('the edit screens', () => {
  test('Home campus: no step bar, Save saves and goes back to Settings', async () => {
    jest.mocked(saveCampus).mockResolvedValue();
    await render(<EditCampusScreen />);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();  // the step bar's own Back
    await fireEvent.press(await screen.findByText('Modesto Maidique Campus (MMC)'));
    await fireEvent.press(screen.getByText('Save'));
    expect(saveCampus).toHaveBeenCalledWith('MMC');
    expect(router.back).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  test('Sports & levels: starts with the saved sports, Save saves and goes back', async () => {
    jest.mocked(saveSports).mockResolvedValue();
    await render(<EditSportsScreen />);
    expect(await screen.findByText('Tennis level')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();

    await fireEvent.press(screen.getByText('Tennis'));  // remove tennis
    await fireEvent.press(screen.getByText('Save'));
    expect(saveSports).toHaveBeenCalledWith([
      { sport: 'soccer', level: 'beginner' },
      { sport: 'volleyball', level: 'intermediate' },
    ]);
    expect(router.back).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  test('Sports & levels: a failed load shows Try again, never an empty form to save', async () => {
    jest.mocked(getMySports).mockRejectedValueOnce(new Error('offline'));
    await render(<EditSportsScreen />);
    expect(await screen.findByText("Couldn't load your sports.")).toBeTruthy();
    expect(screen.queryByText('Save')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Tennis level')).toBeTruthy();
  });

  test('Home campus: the form waits for the saved campus', async () => {
    let answer!: (campus: 'BBC') => void;
    jest.mocked(getMyCampus).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await render(<EditCampusScreen />);
    expect(screen.getByLabelText('Loading campus')).toBeTruthy();
    expect(screen.queryByText('Save')).toBeNull();
    await act(async () => answer('BBC'));
    expect(screen.getByText('Save')).toBeTruthy();
  });

  test('leaving while it saves does not go back a second time', async () => {
    let finish!: () => void;
    jest.mocked(saveCampus).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const view = await render(<EditCampusScreen />);
    await fireEvent.press(await screen.findByText('Save'));
    await view.unmount();
    await act(async () => finish());
    expect(router.back).not.toHaveBeenCalled();
  });

  test('a failed save stays on the screen with the error', async () => {
    jest.mocked(saveCampus).mockRejectedValue(new Error('offline'));
    await render(<EditCampusScreen />);
    await fireEvent.press(await screen.findByText('Biscayne Bay Campus (BBC)'));
    await fireEvent.press(screen.getByText('Save'));
    expect(await screen.findByText("Couldn't save your campus. Try again.")).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
  });

  test('onboarding itself is unchanged: Next goes on to the next step', async () => {
    jest.mocked(saveCampus).mockResolvedValue();
    jest.mocked(saveSports).mockResolvedValue();
    await render(<CampusScreen />);
    await fireEvent.press(await screen.findByText('Modesto Maidique Campus (MMC)'));
    await fireEvent.press(screen.getByText('Next'));
    expect(router.push).toHaveBeenCalledWith('./sports');

    await render(<SportsScreen />);
    await screen.findByText('Tennis level');
    await fireEvent.press(screen.getByText('Next'));
    expect(router.push).toHaveBeenCalledWith('./photo');
  });
});
