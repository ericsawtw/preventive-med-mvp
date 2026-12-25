import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('health report UI only offers Google authentication', async () => {
  const html = await readFile(new URL('../public/report-guide/index.html', import.meta.url), 'utf8');
  const script = await readFile(new URL('../public/assets/report-guide.js', import.meta.url), 'utf8');

  assert.match(html, /使用 Google 帳號繼續/);
  assert.match(html, /LINE 內建瀏覽器與 Safari／Chrome 不共用登入 cookie/);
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
  assert.match(script, /inLineBrowser=.*Line.*test\(navigator\.userAgent\)/);
  assert.match(html, /openExternalBrowser=1/);
  assert.match(html, /id="lineExternalLink"/);
  assert.match(html, /rel="external noopener"/);
  assert.match(script, /\$\('lineExternalLink'\)\.hidden=false;\$\('googleSignInBtn'\)\.hidden=true/);
  assert.doesNotMatch(script, /window\.location\.href=.*openExternalBrowser/);
  assert.doesNotMatch(script, /const max=1800|toDataURL\('image\/jpeg',\.82\)/);
  assert.match(script, /Math\.min\(3600,Math\.max\(original\.width,original\.height\)\)/);
  assert.match(script, /file\.type==='image\/jpeg'&&file\.size<=budget/);
  assert.match(script, /\$\('saveResultBtn'\)\.hidden=!editable\|\|!usable/);
});
