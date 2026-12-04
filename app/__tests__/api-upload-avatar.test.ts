// uploadAvatar (W8-53): the picked photo goes to avatars/<my id>/, its public URL becomes my avatar_url.
import { uploadAvatar } from '@/api/profile';
import { getUserId } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/auth', () => ({ getUserId: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const NOW = 1764800000000;
const BYTES = new ArrayBuffer(3);
const PUBLIC_BASE = 'https://project.supabase.co/storage/v1/object/public/avatars/';

// A stand-in for supabase.storage.from('avatars').
const bucket = {
  upload: jest.fn(),
  getPublicUrl: jest.fn((path: string) => ({ data: { publicUrl: PUBLIC_BASE + path } })),
  remove: jest.fn(),
  list: jest.fn(),
};
const storageFrom = jest.fn(() => bucket);
Object.assign(supabase, { storage: { from: storageFrom } });
const from = supabase.from as jest.Mock;

// A stand-in for the profiles update: every filter returns the query; maybeSingle gives `result`.
function profilesUpdate(result: { data: unknown; error: { message: string } | null }) {
  const query: Record<string, jest.Mock> = { maybeSingle: jest.fn(async () => result) };
  for (const name of ['update', 'eq', 'select']) query[name] = jest.fn(() => query);
  from.mockReturnValueOnce(query);
  return query;
}

beforeEach(() => {
  jest.clearAllMocks();
  from.mockReset();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  jest.mocked(getUserId).mockResolvedValue('me');
  global.fetch = jest.fn(async () => ({ arrayBuffer: async () => BYTES })) as unknown as typeof fetch;
  bucket.upload.mockResolvedValue({ data: {}, error: null });
  bucket.remove.mockResolvedValue({ data: [], error: null });
  bucket.list.mockResolvedValue({ data: [], error: null });
});

test('uploads to my folder, saves the public URL as my photo and returns my profile', async () => {
  const url = `${PUBLIC_BASE}me/${NOW}.jpg`;
  const query = profilesUpdate({ data: { id: 'me', display_name: 'Maya', avatar_url: url, campus: 'MMC' }, error: null });

  const saved = await uploadAvatar({ uri: 'file:///photo.jpg', mimeType: 'image/jpeg' });

  expect(global.fetch).toHaveBeenCalledWith('file:///photo.jpg');
  expect(storageFrom).toHaveBeenCalledWith('avatars');
  expect(bucket.upload).toHaveBeenCalledWith(`me/${NOW}.jpg`, BYTES, { contentType: 'image/jpeg' });
  expect(from).toHaveBeenCalledWith('profiles');
  expect(query.update).toHaveBeenCalledWith({ avatar_url: url });
  expect(query.eq).toHaveBeenCalledWith('id', 'me');
  expect(saved).toEqual({ id: 'me', fullName: 'Maya', avatarUrl: url, campus: 'MMC' });
});

test('names the file after its type, and treats an unknown type as JPEG', async () => {
  profilesUpdate({ data: { id: 'me', display_name: 'Maya', avatar_url: 'x', campus: 'MMC' }, error: null });
  await uploadAvatar({ uri: 'file:///photo.png', mimeType: 'image/png' });
  expect(bucket.upload).toHaveBeenLastCalledWith(`me/${NOW}.png`, BYTES, { contentType: 'image/png' });

  profilesUpdate({ data: { id: 'me', display_name: 'Maya', avatar_url: 'x', campus: 'MMC' }, error: null });
  await uploadAvatar({ uri: 'file:///photo', mimeType: null });
  expect(bucket.upload).toHaveBeenLastCalledWith(`me/${NOW}.jpg`, BYTES, { contentType: 'image/jpeg' });
});

test('removes my older photos once the new one is saved, and keeps going if that fails', async () => {
  profilesUpdate({ data: { id: 'me', display_name: 'Maya', avatar_url: 'x', campus: 'MMC' }, error: null });
  bucket.list.mockResolvedValue({
    data: [{ id: 'a', name: 'old.jpg' }, { id: 'b', name: `${NOW}.jpg` }, { id: null, name: 'folder' }],
    error: null,
  });
  await uploadAvatar({ uri: 'file:///photo.jpg', mimeType: 'image/jpeg' });
  expect(bucket.list).toHaveBeenCalledWith('me');
  expect(bucket.remove).toHaveBeenCalledWith(['me/old.jpg']);

  profilesUpdate({ data: { id: 'me', display_name: 'Maya', avatar_url: 'x', campus: 'MMC' }, error: null });
  bucket.list.mockRejectedValue(new Error('offline'));
  await expect(uploadAvatar({ uri: 'file:///photo.jpg', mimeType: 'image/jpeg' })).resolves.toMatchObject({ id: 'me' });
});

test('a failed upload throws and leaves my profile alone', async () => {
  bucket.upload.mockResolvedValue({ data: null, error: { message: 'The object exceeded the maximum allowed size' } });
  await expect(uploadAvatar({ uri: 'file:///big.jpg', mimeType: 'image/jpeg' })).rejects.toThrow('maximum allowed size');
  expect(from).not.toHaveBeenCalled();
});

test('if saving the URL fails, the new file is removed and it throws', async () => {
  profilesUpdate({ data: null, error: { message: 'Network request failed' } });
  await expect(uploadAvatar({ uri: 'file:///photo.jpg', mimeType: 'image/jpeg' })).rejects.toThrow('Network request failed');
  expect(bucket.remove).toHaveBeenCalledWith([`me/${NOW}.jpg`]);
  expect(bucket.list).not.toHaveBeenCalled();
});

test('throws without uploading when nobody is signed in', async () => {
  jest.mocked(getUserId).mockResolvedValue(null);
  await expect(uploadAvatar({ uri: 'file:///photo.jpg' })).rejects.toThrow('Not signed in');
  expect(bucket.upload).not.toHaveBeenCalled();
});
