import { requireUser } from './_lib/auth.js';
import { encryptJson } from './_lib/crypto.js';
import { sql } from './_lib/db.js';
import { apiError, bodySize, method, send } from './_lib/http.js';
import { validateUpload } from './_lib/health-validation.js';

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST'])) return;
  if (req.method === 'GET') {
    return send(res, 200, {
      enabled: Boolean(process.env.DATABASE_URL && process.env.NEON_AUTH_JWKS_URL && process.env.HEALTH_DATA_KEY),
      authRequired: true,
      message: '請先登入，再上傳已遮蔽個資的健檢報告。'
    });
  }
  try {
    bodySize(req, 5 * 1024 * 1024);
    const user = await requireUser(req);
    const upload = validateUpload(req.body);
    const encrypted = encryptJson(upload.files);
    const db = sql();
    const [job] = await db`
      INSERT INTO health_report_jobs (
        user_id, user_email, exam_date, label, question,
        payload_cipher, payload_iv, status, expires_at
      ) VALUES (
        ${user.id}, ${user.email}, ${upload.examDate}, ${upload.label}, ${upload.question},
        ${encrypted.cipher}, ${encrypted.iv}, 'queued', now() + interval '30 minutes'
      )
      RETURNING id, status, created_at
    `;
    send(res, 202, {
      jobId: job.id,
      status: job.status,
      createdAt: job.created_at,
      message: '報告已安全排入 Erica 分析。'
    });
  } catch (error) {
    apiError(res, error, '目前無法建立分析工作，請稍後再試。');
  }
}
