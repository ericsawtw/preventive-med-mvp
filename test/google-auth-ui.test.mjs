import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('health report UI only offers Google authentication', async () => {
  const html = await readFile(new URL('../public/report-guide/index.html', import.meta.url), 'utf8');
  const script = await readFile(new URL('../public/assets/report-guide.js', import.meta.url), 'utf8');

  assert.match(html, /使用 Google 帳號繼續/);
  assert.doesNotMatch(html, /type="password"|authPassword|建立私人帳號/);
  assert.match(script, /signIn\.social\(\{provider:'google'/);
  assert.doesNotMatch(script, /signUp\.email|signIn\.email/);
  assert.match(script, /dz\.onclick=e=>\{if\(e\.target!==fileInput\)fileInput\.click\(\)\}/);
  assert.doesNotMatch(script, /currentUser\?\$\('reportFiles'\)\.click/);
});
