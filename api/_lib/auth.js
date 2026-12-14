import { createRemoteJWKSet, jwtVerify } from 'jose';
import crypto from 'node:crypto';

let jwks;

function bearer(req) {
  const value = req.headers.authorization || '';
  return value.startsWith('Bearer ') ? value.slice(7).trim() : '';
}

export async function requireUser(req) {
  const token = bearer(req);
  if (!token) {
    const error = new Error('請先登入，才能使用私人健檢紀錄。');
    error.status = 401;
    throw error;
  }
  if (!process.env.NEON_AUTH_JWKS_URL) throw new Error('NEON_AUTH_JWKS_URL is not configured');
  if (!process.env.NEON_AUTH_BASE_URL) throw new Error('NEON_AUTH_BASE_URL is not configured');
  jwks ||= createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL));
  try {
    const authOrigin = new URL(process.env.NEON_AUTH_BASE_URL).origin;
    const { payload } = await jwtVerify(token, jwks, {
      algorithms: ['EdDSA'],
      issuer: authOrigin,
      audience: authOrigin
    });
    if (!payload.sub) throw new Error('missing subject');
    return {
      id: String(payload.sub),
      email: typeof payload.email === 'string' ? payload.email : null
    };
  } catch {
    const error = new Error('登入已失效，請重新登入。');
    error.status = 401;
    throw error;
  }
}

export function requireWorker(req) {
  const expected = process.env.ERICA_HEALTH_WORKER_TOKEN;
  const actual = bearer(req);
  if (!expected || !actual || actual.length !== expected.length) {
    const error = new Error('未授權的工作端。');
    error.status = 401;
    throw error;
  }
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  if (!crypto.timingSafeEqual(a, b)) {
    const error = new Error('未授權的工作端。');
    error.status = 401;
    throw error;
  }
}
