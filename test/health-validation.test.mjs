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

test('upload validator keeps sanitized image processing metadata', () => {
  const upload = validateUpload({
    consent: true,
    examDate: '2026-01-10',
    files: [{
      name: 'synthetic.jpg', type: 'image/jpeg', data: 'data:image/jpeg;base64,aGVsbG8=',
      meta: { original: { width: 4032, height: 3024, bytes: 5_600_000, type: 'image/jpeg' }, processed: { width: 3600, height: 2700, bytes: 999 }, transformed: true }
    }]
  });
  assert.deepEqual(upload.files[0].meta, {
    original: { width: 4032, height: 3024, bytes: 5_600_000, type: 'image/jpeg' },
    processed: { width: 3600, height: 2700, bytes: 5, type: 'image/jpeg' },
    transformed: true
  });
});
