// W8-56: Discover's header greets you by first name, and says "Panther!" until your name is known.
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import * as profileApi from '@/api/profile';
import type { Profile } from '@/api/types';
import DiscoverScreen from '@/app/(tabs)/index';
import { greetingName, HomeHeader } from '@/features/home/home-header';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn() }, useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]) }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/api/delay', () => ({ delay: () => Promise.resolve() }));
jest.mock('@/api/games', () => require('@/mock/games-api'));
jest.mock('@/api/profile', () => require('@/mock/profile-api'));

const profile = (fullName: string): Profile => ({ id: 'me', fullName, avatarUrl: null, campus: 'MMC' });

afterEach(() => jest.restoreAllMocks());

describe('greetingName', () => {
  test.each([
    ['Maria Lopez', 'Maria'],
    ['  Maria   Lopez ', 'Maria'],
    ['Cher', 'Cher'],
    ['', 'Panther!'],
    ['   ', 'Panther!'],
  ])('%j shows %j', (fullName, shown) => {
    expect(greetingName({ fullName, avatarUrl: null })).toBe(shown);
  });

  test('shows "Panther!" while your profile is loading', () => {
    expect(greetingName(null)).toBe('Panther!');
  });
});

describe('Discover', () => {
  test('a player named "Maria Lopez" sees "Maria" under the greeting', async () => {
    jest.spyOn(profileApi, 'getProfile').mockResolvedValue(profile('Maria Lopez'));
    await render(<DiscoverScreen />);
    expect(await screen.findByText('Maria')).toBeTruthy();
    expect(screen.queryByText('Panther!')).toBeNull();
  });

  test('shows "Panther!" while the profile loads', async () => {
    jest.spyOn(profileApi, 'getProfile').mockReturnValue(new Promise(() => undefined));  // never answers
    await render(<DiscoverScreen />);
    expect(screen.getByText('Panther!')).toBeTruthy();
  });

  test('keeps "Panther!" for an empty name', async () => {
    const loaded = jest.spyOn(profileApi, 'getProfile').mockResolvedValue(profile(''));
    await render(<DiscoverScreen />);
    await loaded.mock.results[0].value;
    expect(screen.getByText('Panther!')).toBeTruthy();
  });

  test('keeps "Panther!" if the profile fails to load', async () => {
    const failed = jest.spyOn(profileApi, 'getProfile').mockRejectedValue(new Error('offline'));
    await render(<DiscoverScreen />);
    await failed.mock.results[0].value.catch(() => undefined);
    expect(screen.getByText('Panther!')).toBeTruthy();
  });
});

test('a long first name stays on one line, and its column shrinks so the bell and photo keep their width', async () => {
  const long = 'A'.repeat(40);
  await render(<HomeHeader name={long} hasUnread={false} onBellPress={jest.fn()} />);
  const name = screen.getByText(long);
  expect(name.props.numberOfLines).toBe(1);
  expect(StyleSheet.flatten(name.parent?.props.style)).toMatchObject({ flexShrink: 1 });
});
