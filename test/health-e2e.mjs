import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import { neon } from '@neondatabase/serverless';

dotenv.config({ path: '.env.local' });
const site = process.env.HEALTH_E2E_SITE || 'http://localhost:8788';
const origin = new URL(site).origin;
const authBase = process.env.NEON_AUTH_BASE_URL.replace(/\/$/, '');
const callbackURL = `${origin}/report-guide/`;
const db = neon(process.env.DATABASE_URL);

await db`DELETE FROM health_report_records WHERE user_id IN (SELECT id::text FROM neon_auth.user WHERE email LIKE 'health-%@example.test')`;
await db`DELETE FROM health_report_jobs WHERE user_id IN (SELECT id::text FROM neon_auth.user WHERE email LIKE 'health-%@example.test')`;
await db`DELETE FROM neon_auth.user WHERE email LIKE 'health-%@example.test'`;

async function authRequest(path, body, cookie = '') {
  const response = await fetch(`${authBase}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Auth ${path} failed: ${response.status} ${json.message || json.code || ''}`);
  return { response, json };
}

async function signUp(label) {
  const email = `health-${label}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}@example.test`;
  const password = `T-${crypto.randomUUID()}-9a!`;
  const { response } = await authRequest('/sign-up/email', { email, password, name: `Synthetic ${label}`, callbackURL });
  return { email, password, token: await jwtFromCookie(response) };
}

async function signIn(account) {
  const { response } = await authRequest('/sign-in/email', { email: account.email, password: account.password, callbackURL });
  return jwtFromCookie(response);
}

async function jwtFromCookie(response) {
  const cookie = (response.headers.getSetCookie?.() || []).map((value) => value.split(';')[0]).join('; ');
  assert.ok(cookie, 'auth cookie must be present');
  const session = await authRequest('/get-session', null, cookie);
  const token = session.response.headers.get('set-auth-jwt');
  assert.equal(token?.split('.').length, 3, 'signed JWT must be present');
  return token;
}

async function api(path, token, options = {}) {
  const response = await fetch(`${site}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const json = await response.json().catch(() => ({}));
  return { response, json };
}

async function queue(token, filePath, type, examDate, label) {
  const data = (await readFile(filePath)).toString('base64');
  const { response, json } = await api('/api/report-analysis', token, {
    method: 'POST',
    body: JSON.stringify({
      examDate,
      label,
      question: '請整理血糖、血脂、肝腎指標，並保守說明可追蹤方向。',
      consent: true,
      files: [{ name: filePath.split('/').at(-1), type, data: `data:${type};base64,${data}` }]
    })
  });
  assert.equal(response.status, 202, JSON.stringify(json));
  return json.jobId;
}

function workerOnce() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['worker/health-report-worker.mjs', '--once'], {
      cwd: process.cwd(),
      env: { ...process.env, ERICA_HEALTH_ENDPOINT: `${site}/api/worker-queue` },
      stdio: 'inherit'
    });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`worker exited ${code}`)));
  });
}

async function completed(token, jobId, expectedValues = []) {
  const { response, json } = await api(`/api/report-jobs?id=${jobId}`, token);
  assert.equal(response.status, 200, JSON.stringify(json));
  assert.equal(json.status, 'completed', JSON.stringify(json));
  assert.ok(Array.isArray(json.analysis.findings));
  assert.ok(json.analysis.findings.length >= 4, 'worker must extract multiple report findings');
  const values = new Set(json.analysis.findings.map((finding) => String(finding.value)));
  for (const value of expectedValues) assert.ok(values.has(value), `worker must extract value ${value}`);
  return json;
}

async function save(token, job) {
  const { response, json } = await api('/api/report-records', token, {
    method: 'POST',
    body: JSON.stringify({ jobId: job.id, examDate: job.examDate, label: job.label, question: job.question, analysis: job.analysis })
  });
  assert.equal(response.status, 200, JSON.stringify(json));
  return json.record;
}

const [pdfPath, imagePath] = process.argv.slice(2);
assert.ok(pdfPath && imagePath, 'usage: node test/health-e2e.mjs report.pdf report.png');

const userA = await signUp('a');
const userB = await signUp('b');

const firstId = await queue(userA.token, pdfPath, 'application/pdf', '2026-01-10', '合成 PDF 第一次健檢');
await workerOnce();
const firstJob = await completed(userA.token, firstId, ['108', '5.9', '132']);
const firstRecord = await save(userA.token, firstJob);

const crossJob = await api(`/api/report-jobs?id=${firstId}`, userB.token);
assert.equal(crossJob.response.status, 404, 'other user must not read a job');
const crossDelete = await api(`/api/report-records?id=${firstRecord.id}`, userB.token, { method: 'DELETE' });
assert.equal(crossDelete.response.status, 404, 'other user must not delete a record');

const secondId = await queue(userA.token, imagePath, 'image/png', '2026-07-10', '合成照片第二次健檢');
await workerOnce();
const secondJob = await completed(userA.token, secondId, ['101', '5.7', '119']);
await save(userA.token, secondJob);

const history = await api('/api/report-records', userA.token);
assert.equal(history.response.status, 200);
assert.equal(history.json.records.length, 2, 'two reports must be available for comparison');

const freshToken = await signIn(userA);
const reopened = await api('/api/report-records', freshToken);
assert.equal(reopened.json.records.length, 2, 'records must survive a new authenticated session');

const payloadState = await db`
  SELECT id, payload_cipher IS NULL AS cleared
  FROM health_report_jobs WHERE id IN (${firstId}, ${secondId}) ORDER BY id
`;
assert.equal(payloadState.length, 2);
assert.ok(payloadState.every((row) => row.cleared), 'raw report payloads must be removed after analysis');

const removeOne = await api(`/api/report-records?id=${firstRecord.id}`, freshToken, { method: 'DELETE' });
assert.equal(removeOne.response.status, 200);
const removeAll = await api('/api/report-records?id=all', freshToken, { method: 'DELETE' });
assert.equal(removeAll.response.status, 200);
const empty = await api('/api/report-records', freshToken);
assert.equal(empty.json.records.length, 0, 'user must be able to delete all private records');
const userBHistory = await api('/api/report-records', userB.token);
assert.equal(userBHistory.json.records.length, 0, 'second user must remain isolated');
await db`DELETE FROM health_report_jobs WHERE user_id IN (${JSON.parse(Buffer.from(userA.token.split('.')[1], 'base64url')).sub}, ${JSON.parse(Buffer.from(userB.token.split('.')[1], 'base64url')).sub})`;
await db`DELETE FROM neon_auth.user WHERE email IN (${userA.email}, ${userB.email})`;

console.log(JSON.stringify({
  pdfAnalysis: true,
  imageAnalysis: true,
  recordsSaved: 2,
  reopenedSession: true,
  rawPayloadsCleared: true,
  crossUserReadDenied: true,
  crossUserDeleteDenied: true,
  deletionVerified: true
}));
