// Opens the phone's photo library for Edit profile and the onboarding Photo step (W8-53).
// The system photo picker (iOS 14+ and Android) needs no permission, so nothing is asked up front;
// if a phone does need one, expo-image-picker asks right then.
import * as ImagePicker from 'expo-image-picker';

import type { PickedPhoto } from '@/api/profile';

// The picker re-saves the photo as a JPEG at this quality, which keeps phone photos well under the
// avatars bucket's 5 MB limit (W8-52) and turns iPhone HEIC photos into JPEG.
const QUALITY = 0.5;

// The photo they picked, or null if they cancelled.
export async function pickPhoto(): Promise<PickedPhoto | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: QUALITY });
  const asset = result.canceled ? undefined : result.assets[0];
  return asset ? { uri: asset.uri, mimeType: asset.mimeType } : null;
}
