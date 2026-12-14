import dotenv from 'dotenv';
import { neon } from '@neondatabase/serverless';

dotenv.config({ path: '.env.local' });
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing');
const sql = neon(process.env.DATABASE_URL);

await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`;
await sql`
  CREATE TABLE IF NOT EXISTS health_report_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL,
    user_email text,
    exam_date date NOT NULL,
    label text NOT NULL,
    question text NOT NULL DEFAULT '',
    payload_cipher text,
    payload_iv text,
    status text NOT NULL CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
    result jsonb,
    error text,
    attempts integer NOT NULL DEFAULT 0,
    leased_at timestamptz,
    expires_at timestamptz NOT NULL,
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )
`;
await sql`CREATE INDEX IF NOT EXISTS health_report_jobs_queue_idx ON health_report_jobs (status, created_at)`;
await sql`CREATE INDEX IF NOT EXISTS health_report_jobs_user_idx ON health_report_jobs (user_id, created_at DESC)`;
await sql`
  CREATE TABLE IF NOT EXISTS health_report_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL,
    job_id uuid REFERENCES health_report_jobs(id) ON DELETE SET NULL,
    exam_date date NOT NULL,
    label text NOT NULL,
    question text NOT NULL DEFAULT '',
    analysis jsonb NOT NULL,
    confirmed_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )
`;
await sql`CREATE UNIQUE INDEX IF NOT EXISTS health_report_records_user_job_idx ON health_report_records (user_id, job_id) WHERE job_id IS NOT NULL`;
await sql`CREATE INDEX IF NOT EXISTS health_report_records_user_date_idx ON health_report_records (user_id, exam_date)`;
await sql`ALTER TABLE health_report_jobs ENABLE ROW LEVEL SECURITY`;
await sql`ALTER TABLE health_report_records ENABLE ROW LEVEL SECURITY`;
await sql`REVOKE ALL ON TABLE health_report_jobs, health_report_records FROM PUBLIC`;
await sql`
  UPDATE neon_auth.project_config
  SET trusted_origins = (
    SELECT jsonb_agg(DISTINCT origin)
    FROM jsonb_array_elements_text(
      coalesce(trusted_origins, '[]'::jsonb) || '["https://preventive-med-mvp.vercel.app"]'::jsonb
    ) AS origins(origin)
  ), updated_at = now()
`;

console.log('health schema ready');
