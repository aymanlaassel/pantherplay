// W8-33: when the spot already has a game at that time, Create game says so (not the generic error).
import { router } from 'expo-router';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { createGame } from '@/api/games';
import CreateGameScreen from '@/app/game/create';
import { POST_FAILED, postErrorText, SPOT_BOOKED } from '@/features/create-game/post-error';

jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: jest.fn() },
}));
jest.mock('@/api/games', () => ({ createGame: jest.fn() }));
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/locations', () => require('@/mock/locations-api'));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) } }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const BOOKED_TEXT = 'That spot is already booked then. Pick another time or place.';

describe('a spot that is already booked', () => {
  test('Create game shows the "already booked" message and stays on the form', async () => {
    // createGame throws the database's message (src/api/games.ts).
    jest.mocked(createGame).mockRejectedValueOnce(new Error(SPOT_BOOKED));
    await render(<CreateGameScreen />);
    await fireEvent.press(screen.getByText('Soccer'));
    await fireEvent.press(await screen.findByText('Panther Field'));
    await fireEvent.press(screen.getByText('Post game'));

    expect(screen.getByText(BOOKED_TEXT)).toBeTruthy();
    expect(screen.queryByText(POST_FAILED)).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('postErrorText', () => {
  test('the booked message gets a hint on what to change', () => {
    expect(postErrorText(new Error(SPOT_BOOKED))).toBe(BOOKED_TEXT);
  });

  test('anything else gets the generic retry text', () => {
    expect(postErrorText(new Error('offline'))).toBe(POST_FAILED);
    expect(postErrorText('not an error')).toBe(POST_FAILED);
  });
});
