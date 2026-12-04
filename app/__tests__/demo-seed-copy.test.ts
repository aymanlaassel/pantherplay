// W8-66: `supabase test db` only lets a test read files in supabase/tests, so the demo seed's
// pgTAP test (supabase/tests/demo_seed.test.sql) runs a copy of the script. This makes sure the
// copy is exactly the script Felipe runs on demo morning, so the test checks the real thing.
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8');

test("the demo seed's test copy matches supabase/demo/seed.sql", () => {
  const seed = read('supabase/demo/seed.sql');
  const copy = read('supabase/tests/demo/seed.sql.copy');
  // If this fails, run from the repo root: cp supabase/demo/seed.sql supabase/tests/demo/seed.sql.copy
  expect(copy).toBe(seed);
});
