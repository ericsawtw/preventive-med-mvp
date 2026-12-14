import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptJson, encryptJson } from '../api/_lib/crypto.js';
import { normalizeAnalysis, validateUpload } from '../api/_lib/health-validation.js';

process.env.HEALTH_DATA_KEY = Buffer.alloc(32, 7).toString('base64');

test('health payload encryption round trips without plaintext storage', () => {
  const source = [{ name: 'synthetic.png', type: 'image/png', data: 'aGVsbG8=' }];
  const encrypted = encryptJson(source);
  assert.notEqual(encrypted.cipher.includes('synthetic'), true);
  assert.deepEqual(decryptJson(encrypted.cipher, encrypted.iv), source);
});

test('upload validator accepts a synthetic image and rejects missing consent', () => {
  const body = {
    consent: true,
    examDate: '2026-01-10',
    files: [{ name: 'synthetic.png', type: 'image/png', data: 'data:image/png;base64,aGVsbG8=' }]
  };
  assert.equal(validateUpload(body).files.length, 1);
  assert.throws(() => validateUpload({ ...body, consent: false }), /隱私告知/);
});

test('analysis normalization preserves blank values instead of converting them to zero', () => {
  const analysis = normalizeAnalysis({
    summary: '合成測試',
    findings: [{ name: 'A1C', value: '', unit: '%', reference: '', method: '', status: 'high' }]
  });
  assert.equal(analysis.findings[0].value, '');
  assert.equal(analysis.findings[0].reference, '');
  assert.equal(analysis.findings[0].status, 'high');
});
