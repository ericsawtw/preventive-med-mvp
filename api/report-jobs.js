import { requireUser } from './_lib/auth.js';
import { sql } from './_lib/db.js';
import { apiError, method, send } from './_lib/http.js';

export default async function handler(req, res) {
  if (!method(req, res, ['GET'])) return;
  try {
    const user = await requireUser(req);
    const id = String(req.query?.id || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      const error = new Error('分析工作編號不正確。');
      error.status = 400;
      throw error;
    }
    const db = sql();
    const [job] = await db`
      SELECT id, exam_date::text AS exam_date, label, question, status, result, error,
             created_at, completed_at
      FROM health_report_jobs
      WHERE id = ${id} AND user_id = ${user.id}
      LIMIT 1
    `;
    if (!job) {
      const error = new Error('找不到這筆分析工作。');
      error.status = 404;
      throw error;
    }
    send(res, 200, {
      id: job.id,
      examDate: job.exam_date,
      label: job.label,
      question: job.question,
      status: job.status,
      analysis: job.status === 'completed' ? job.result : undefined,
      message: job.status === 'failed' ? (job.error || '這次分析未完成，請重新上傳。') : undefined,
      createdAt: job.created_at,
      completedAt: job.completed_at
    });
  } catch (error) {
    apiError(res, error, '目前無法讀取分析進度。');
  }
}
