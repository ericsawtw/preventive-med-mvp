import { requireWorker } from './_lib/auth.js';
import { decryptJson } from './_lib/crypto.js';
import { sql } from './_lib/db.js';
import { apiError, method, send } from './_lib/http.js';
import { normalizeAnalysis } from './_lib/health-validation.js';

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST'])) return;
  try {
    requireWorker(req);
    const db = sql();
    if (req.method === 'GET') {
      await db`
        UPDATE health_report_jobs
        SET status = 'failed', error = '分析等待時間已超過，請重新上傳。',
            payload_cipher = NULL, payload_iv = NULL, completed_at = now(), updated_at = now()
        WHERE status IN ('queued', 'processing') AND expires_at < now()
      `;
      const [job] = await db`
        WITH next_job AS (
          SELECT id FROM health_report_jobs
          WHERE (
            status = 'queued'
            OR (status = 'processing' AND leased_at < now() - interval '8 minutes' AND attempts < 3)
          ) AND expires_at >= now()
          ORDER BY created_at ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE health_report_jobs AS jobs
        SET status = 'processing', leased_at = now(), attempts = attempts + 1, updated_at = now()
        FROM next_job
        WHERE jobs.id = next_job.id
        RETURNING jobs.id, jobs.exam_date::text AS exam_date, jobs.label, jobs.question,
                  jobs.payload_cipher, jobs.payload_iv, jobs.attempts
      `;
      if (!job) return res.status(204).end();
      return send(res, 200, {
        job: {
          id: job.id,
          examDate: job.exam_date,
          label: job.label,
          question: job.question,
          files: decryptJson(job.payload_cipher, job.payload_iv),
          attempt: job.attempts
        }
      });
    }
    const id = String(req.body?.jobId || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      const error = new Error('工作編號不正確。');
      error.status = 400;
      throw error;
    }
    if (req.body?.ok === true) {
      const analysis = normalizeAnalysis(req.body.analysis);
      const done = await db`
        UPDATE health_report_jobs
        SET status = 'completed', result = ${JSON.stringify(analysis)}::jsonb,
            error = NULL, payload_cipher = NULL, payload_iv = NULL,
            completed_at = now(), updated_at = now()
        WHERE id = ${id} AND status = 'processing'
        RETURNING id
      `;
      if (!done.length) {
        const error = new Error('工作狀態已變更，結果未寫入。');
        error.status = 409;
        throw error;
      }
      return send(res, 200, { accepted: true });
    }
    const reason = String(req.body?.error || '這次分析未完成，請重新上傳。').slice(0, 500);
    const [failed] = await db`
      UPDATE health_report_jobs
      SET status = CASE WHEN attempts < 3 THEN 'queued' ELSE 'failed' END,
          error = ${reason}, leased_at = NULL,
          payload_cipher = CASE WHEN attempts < 3 THEN payload_cipher ELSE NULL END,
          payload_iv = CASE WHEN attempts < 3 THEN payload_iv ELSE NULL END,
          completed_at = CASE WHEN attempts < 3 THEN NULL ELSE now() END,
          updated_at = now()
      WHERE id = ${id} AND status = 'processing'
      RETURNING status
    `;
    send(res, 200, { accepted: true, status: failed?.status || 'unknown' });
  } catch (error) {
    apiError(res, error, '健檢分析工作端目前無法完成。');
  }
}
