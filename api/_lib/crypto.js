import crypto from 'node:crypto';

function key() {
  const raw = process.env.HEALTH_DATA_KEY;
  if (!raw) throw new Error('HEALTH_DATA_KEY is not configured');
  const value = Buffer.from(raw, 'base64');
  if (value.length !== 32) throw new Error('HEALTH_DATA_KEY must be 32 bytes');
  return value;
}

export function encryptJson(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    cipher: Buffer.concat([cipher.getAuthTag(), ciphertext]).toString('base64'),
    iv: iv.toString('base64')
  };
}

export function decryptJson(ciphertext, iv) {
  const packed = Buffer.from(ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(packed.subarray(0, 16));
  return JSON.parse(Buffer.concat([decipher.update(packed.subarray(16)), decipher.final()]).toString('utf8'));
}
