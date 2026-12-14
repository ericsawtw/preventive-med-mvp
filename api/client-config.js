import { method, send } from './_lib/http.js';

export default async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  const authUrl = process.env.NEON_AUTH_BASE_URL;
  if (!authUrl || authUrl === 'provisioning') {
    return send(res, 503, { message: '登入服務尚未準備完成。' });
  }
  send(res, 200, { authUrl });
}
