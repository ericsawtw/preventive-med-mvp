export function send(res, status, body) {
  res.status(status)
    .setHeader('Content-Type', 'application/json; charset=utf-8')
    .setHeader('Cache-Control', 'no-store')
    .setHeader('X-Content-Type-Options', 'nosniff')
    .end(JSON.stringify(body));
}

export function method(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  res.setHeader('Allow', allowed.join(', '));
  send(res, 405, { message: '不支援這個請求方式。' });
  return false;
}

export function bodySize(req, maxBytes) {
  const raw = JSON.stringify(req.body ?? {});
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    const error = new Error('檔案內容超過處理上限。');
    error.status = 413;
    throw error;
  }
}

export function apiError(res, error, fallback = '服務目前無法完成，請稍後再試。') {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (status >= 500) console.error(error);
  send(res, status, { message: status >= 500 ? fallback : error.message });
}
