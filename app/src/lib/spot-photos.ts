// The photo for each game spot. Photos are bundled with the app, keyed by campus and name
// (the same names as the locations table). A spot without a photo gets the placeholder.
import type { ImageSourcePropType } from 'react-native';

import type { Location } from '@/api/types';

export const PLACEHOLDER_PHOTO: ImageSourcePropType = require('@/assets/images/game-photo-placeholder.png');

export const SPOT_PHOTOS: Record<string, ImageSourcePropType> = {
  'MMC/Basketball Court 1': require('@/assets/spots/mmc-basketball-court-1.jpg'),
  'MMC/Basketball Court 2': require('@/assets/spots/mmc-basketball-court-2.jpg'),
  'MMC/Basketball Court 3': require('@/assets/spots/mmc-basketball-court-3.jpg'),
  'MMC/Basketball Court 4': require('@/assets/spots/mmc-basketball-court-4.jpg'),
  'MMC/Soccer & Flag Football Field': require('@/assets/spots/mmc-soccer-flag-football-field.jpg'),
  'MMC/Soccer Field 2': require('@/assets/spots/mmc-soccer-field-2.jpg'),
  'MMC/Volleyball Court': require('@/assets/spots/mmc-volleyball-court.jpg'),
  'MMC/Tennis & Pickleball Courts': require('@/assets/spots/mmc-tennis-pickleball-courts.jpg'),
  'BBC/Basketball Court': require('@/assets/spots/bbc-basketball-court.jpg'),
  'BBC/Soccer & Flag Football Field': require('@/assets/spots/bbc-soccer-flag-football-field.jpg'),
  'BBC/Volleyball Court': require('@/assets/spots/bbc-volleyball-court.jpg'),
  'BBC/Tennis & Pickleball Courts': require('@/assets/spots/bbc-tennis-pickleball-courts.jpg'),
};

export function spotPhoto(location: Pick<Location, 'campus' | 'name'>): ImageSourcePropType {
  const photo = SPOT_PHOTOS[`${location.campus}/${location.name}`];
  if (photo) return photo;
  return PLACEHOLDER_PHOTO;
}
