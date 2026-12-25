import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('health report UI only offers Google authentication', async () => {
  const html = await readFile(new URL('../public/report-guide/index.html', import.meta.url), 'utf8');
  const script = await readFile(new URL('../public/assets/report-guide.js', import.meta.url), 'utf8');

  assert.match(html, /使用 Google 帳號繼續/);
  assert.match(html, /LINE 內建瀏覽器無法完成 Google 登入/);
  assert.doesNotMatch(html, /type="password"|authPassword|建立私人帳號/);
  assert.match(script, /signIn\.social\(\{provider:'google'/);
  assert.doesNotMatch(script, /signUp\.email|signIn\.email/);
  assert.match(script, /dz\.onclick=e=>\{if\(e\.target!==fileInput\)fileInput\.click\(\)\}/);
  assert.doesNotMatch(script, /currentUser\?\$\('reportFiles'\)\.click/);
  assert.match(script, /function ready\(\)\{\$\('analyzeBtn'\)\.disabled=!serviceEnabled\|\|analyzing\}/);
  assert.match(script, /請先使用 Google 帳號登入，再開始分析/);
  assert.match(script, /請先填寫這份報告的健檢日期/);
  assert.match(script, /請先確認已遮蔽身分資料，並勾選隱私同意/);
  assert.doesNotMatch(script, /serviceEnabled&&currentUser&&selectedFiles\.length/);
  assert.match(script, /inLineBrowser=\/\\bLine\\\/\/i\.test\(navigator\.userAgent\)/);
  assert.match(script, /openExternalBrowser=1/);
  assert.match(script, /if\(inLineBrowser\)return openOutsideLine\(\)/);
});
