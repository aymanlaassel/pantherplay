// deleteAccount() (W8-50): calls the delete-account Edge Function and only trusts a clear "deleted".
import { deleteAccount } from '@/api/account';
import { supabase } from '@/lib/supabase';

const invoke = jest.fn();
Object.assign(supabase, { functions: { invoke } });

const FAILED = 'Could not delete your account. Please try again.';

beforeEach(() => invoke.mockReset());

test('resolves when the function answers { deleted: true }', async () => {
  invoke.mockResolvedValue({ data: { deleted: true }, error: null });
  await expect(deleteAccount()).resolves.toBeUndefined();
  expect(invoke).toHaveBeenCalledWith('delete-account');
});

test('sends the Apple authorization code in the function request body', async () => {
  invoke.mockResolvedValue({ data: { deleted: true }, error: null });
  await deleteAccount('fresh-code');
  expect(invoke).toHaveBeenCalledWith('delete-account', {
    body: { appleAuthorizationCode: 'fresh-code' },
  });
});

test('throws when the function answers with an error', async () => {
  invoke.mockResolvedValue({ data: null, error: new Error('Edge Function returned a non-2xx status code') });
  await expect(deleteAccount()).rejects.toThrow(FAILED);
});

test.each([
  ['nothing', null],
  ['deleted: false', { deleted: false }],
  ['an unexpected answer', { message: 'Unable to delete account' }],
])('throws when the function answers %s', async (_label, data) => {
  invoke.mockResolvedValue({ data, error: null });
  await expect(deleteAccount()).rejects.toThrow(FAILED);
});

test('throws when the call itself fails (offline)', async () => {
  invoke.mockRejectedValue(new Error('Network request failed'));
  await expect(deleteAccount()).rejects.toThrow('Network request failed');
});
