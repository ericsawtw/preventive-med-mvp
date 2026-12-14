import { requireUser } from './_lib/auth.js';
import { sql } from './_lib/db.js';
import { apiError, method, send } from './_lib/http.js';
import { normalizeRecord } from './_lib/health-validation.js';

const rowToRecord = (row) => ({
  id: row.id,
  jobId: row.job_id,
  examDate: row.exam_date,
  label: row.label,
  question: row.question,
  ...row.analysis,
  confirmedAt: row.confirmed_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export default async function handler(req, res) {
  if (!method(req, res, ['GET', 'POST', 'DELETE'])) return;
  try {
    const user = await requireUser(req);
    const db = sql();
    if (req.method === 'GET') {
      const rows = await db`
        SELECT id, job_id, exam_date::text AS exam_date, label, question, analysis,
               confirmed_at, created_at, updated_at
        FROM health_report_records
        WHERE user_id = ${user.id}
        ORDER BY exam_date ASC, created_at ASC
      `;
      return send(res, 200, { records: rows.map(rowToRecord) });
    }
    if (req.method === 'POST') {
      const record = normalizeRecord(req.body);
      if (record.jobId) {
        const [owned] = await db`
          SELECT id FROM health_report_jobs
          WHERE id = ${record.jobId} AND user_id = ${user.id} AND status = 'completed'
          LIMIT 1
        `;
        if (!owned) {
          const error = new Error('找不到可保存的分析結果。');
          error.status = 403;
          throw error;
        }
      }
      const [saved] = await db`
        INSERT INTO health_report_records (
          user_id, job_id, exam_date, label, question, analysis, confirmed_at
        ) VALUES (
          ${user.id}, ${record.jobId || null}, ${record.examDate}, ${record.label},
          ${record.question}, ${JSON.stringify(record.analysis)}::jsonb, now()
        )
        ON CONFLICT (user_id, job_id) WHERE job_id IS NOT NULL
        DO UPDATE SET
          exam_date = EXCLUDED.exam_date,
          label = EXCLUDED.label,
          question = EXCLUDED.question,
          analysis = EXCLUDED.analysis,
          confirmed_at = now(),
          updated_at = now()
        RETURNING id, job_id, exam_date::text AS exam_date, label, question, analysis,
                  confirmed_at, created_at, updated_at
      `;
      return send(res, 200, { record: rowToRecord(saved) });
    }
    const id = String(req.query?.id || '').trim();
    if (id === 'all') {
      const deleted = await db`
        DELETE FROM health_report_records WHERE user_id = ${user.id} RETURNING id
      `;
      return send(res, 200, { deleted: deleted.length });
    }
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      const error = new Error('紀錄編號不正確。');
      error.status = 400;
      throw error;
    }
    const deleted = await db`
      DELETE FROM health_report_records
      WHERE id = ${id} AND user_id = ${user.id}
      RETURNING id
    `;
    if (!deleted.length) {
      const error = new Error('找不到可刪除的紀錄。');
      error.status = 404;
      throw error;
    }
    send(res, 200, { deleted: 1 });
  } catch (error) {
    apiError(res, error, '目前無法處理私人健檢紀錄。');
  }
}
