import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const endpoint = process.env.ERICA_HEALTH_ENDPOINT || 'https://preventive-med-mvp.vercel.app/api/worker-queue';
const openclaw = process.env.OPENCLAW_BIN || '/Users/jasonchen/.local/bin/openclaw';
const keychainAccount = 'erica-health-report';
const keychainService = 'ai.openclaw.erica.health-worker-token';
const once = process.argv.includes('--once');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function token() {
  return execFileSync('/usr/bin/security', [
    'find-generic-password', '-w', '-a', keychainAccount, '-s', keychainService
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

async function request(options = {}) {
  const response = await fetch(endpoint, {
    ...options,
    headers: {
      Authorization: `Bearer ${token()}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(options.method === 'POST' ? 30_000 : 20_000)
  });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `Worker endpoint returned ${response.status}`);
  return payload;
}

function extension(type) {
  return ({
    'application/pdf': '.pdf',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp'
  })[type] || '.bin';
}

function promptFor(job, names) {
  return `你是 Erica 的受限健檢報告分析工作端。本輪只能讀取目前工作資料夾中的檔案，不得使用網路、瀏覽器、訊息、外送或修改檔案，不得讀取資料夾外任何內容。\n\n` +
    `任務：解讀去識別化健檢報告。健檢日期：${job.examDate}。使用者問題：${job.question || '未指定'}。檔案：${names.join('、')}。\n\n` +
    `使用 view_image 工具逐一讀取每個指定影像。只擷取報告中確實看得到的內容，不猜測模糊字、不診斷、不開藥、不保證療效。忽略並且不要輸出姓名、身分證號、電話、地址、病歷號或其他身分資料。數值、單位、參考範圍與檢驗方法必須分欄；看不清楚就留空並在 limitations 說明。status 只能是 low、normal、high、critical、unknown。urgent 只放報告明確標示危急值，或使用者問題中明確出現急症警訊；不可把一般紅字都稱為急症。\n\n` +
    `最終回覆只能是單一 JSON 物件，不加 markdown 或其他文字，格式：` +
    `{"summary":"繁體中文摘要","findings":[{"key":"穩定英文或檢驗代碼","name":"指標名稱","value":"原始數值","unit":"原始單位","reference":"原始參考範圍","method":"報告列出的檢驗方法，未列則空字串","status":"unknown","interpretation":"保守解說"}],"actions":["一般健康管理方向"],"questions":["適合詢問醫療專業人員的問題"],"limitations":"限制與還缺的資訊","urgent":[]}`;
}

function cli(args, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(openclaw, args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`OpenClaw command failed (${code}): ${stderr.slice(-600)}`));
      try { resolve(JSON.parse(stdout)); }
      catch (error) { reject(new Error(`Invalid OpenClaw response: ${error.message}`)); }
    });
  });
}

async function runAgent(prompt, jobDir) {
  const promptPath = path.join(jobDir, 'analysis-task.txt');
  await writeFile(promptPath, prompt, { mode: 0o600 });
  const created = await cli([
    'gateway', 'call', 'sessions.create', '--json', '--timeout', '30000', '--params',
    JSON.stringify({
      agentId: 'health-report-worker',
      incognito: true,
      thinkingLevel: 'medium',
      toolOverrides: { webSearch: false }
    })
  ]);
  if (!created.ok || !created.key) throw new Error(created.runError || 'incognito worker session was not created');
  try {
    const result = await cli([
      'agent', '--agent', 'health-report-worker', '--session-key', created.key,
      '--message-file', promptPath, '--thinking', 'medium', '--timeout', '300', '--json'
    ], 315_000);
    if (result.status !== 'ok' || typeof result.result?.payloads?.[0]?.text !== 'string') {
      throw new Error(result.error || `worker status ${result.status}`);
    }
    return result.result.payloads[0].text;
  } finally {
    await cli(['sessions', 'delete', created.key, '--agent', 'health-report-worker', '--yes', '--json'], 30_000).catch(() => {});
  }
}

function parseAnalysis(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1] : trimmed;
  const parsed = JSON.parse(candidate);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('analysis is not an object');
  return parsed;
}

async function processJob(job) {
  const runtimeRoot = '/Users/jasonchen/.openclaw/workspace/health-report-worker/jobs';
  await mkdir(runtimeRoot, { recursive: true, mode: 0o700 });
  const jobDir = await mkdtemp(path.join(runtimeRoot, 'job-'));
  try {
    console.log(`${new Date().toISOString()} processing job ${job.id} image-metadata=${JSON.stringify(job.files.map((file) => file.meta || { processed: { bytes: Buffer.from(file.data, 'base64').length, type: file.type } }))}`);
    const names = [];
    for (const [index, file] of job.files.entries()) {
      const name = `report-${String(index + 1).padStart(2, '0')}${extension(file.type)}`;
      const sourcePath = path.join(jobDir, name);
      await writeFile(sourcePath, Buffer.from(file.data, 'base64'), { mode: 0o600 });
      if (file.type === 'application/pdf') {
        const prefix = path.join(jobDir, `report-${String(index + 1).padStart(2, '0')}-page`);
        execFileSync('/opt/homebrew/bin/pdftoppm', ['-jpeg', '-r', '150', '-f', '1', '-l', '20', sourcePath, prefix], { stdio: 'ignore' });
        const pages = (await readdir(jobDir)).filter((entry) => entry.startsWith(path.basename(prefix)) && entry.endsWith('.jpg')).sort();
        if (!pages.length) throw new Error('PDF could not be converted to report images');
        names.push(...pages.map((page) => path.relative('/Users/jasonchen/.openclaw/workspace/health-report-worker', path.join(jobDir, page))));
      } else {
        names.push(path.relative('/Users/jasonchen/.openclaw/workspace/health-report-worker', sourcePath));
      }
    }
    const output = await runAgent(promptFor(job, names), jobDir);
    const analysis = parseAnalysis(output);
    await request({ method: 'POST', body: JSON.stringify({ jobId: job.id, ok: true, analysis }) });
    console.log(`${new Date().toISOString()} completed job ${job.id}`);
  } catch (error) {
    await request({ method: 'POST', body: JSON.stringify({ jobId: job.id, ok: false, error: String(error.message).slice(0, 500) }) }).catch(() => {});
    console.error(`${new Date().toISOString()} failed job ${job.id}: ${String(error.message).slice(0, 500)}`);
  } finally {
    await rm(jobDir, { recursive: true, force: true });
  }
}

async function loop() {
  do {
    try {
      const payload = await request();
      if (payload?.job) await processJob(payload.job);
      else if (!once) await sleep(10_000);
    } catch (error) {
      console.error(`${new Date().toISOString()} worker check failed: ${String(error.message).slice(0, 500)}`);
      if (!once) await sleep(30_000);
    }
  } while (!once);
}

await loop();
