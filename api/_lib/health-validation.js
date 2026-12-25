const acceptedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const statusValues = new Set(['low', 'normal', 'high', 'critical', 'unknown']);

const text = (value, max = 500) => String(value ?? '').trim().slice(0, max);

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

export function validateUpload(body) {
  if (body?.consent !== true) fail('請先確認隱私告知與資料處理同意。');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.examDate || '')) fail('請填寫正確的健檢日期。');
  const examDate = new Date(`${body.examDate}T00:00:00Z`);
  if (Number.isNaN(examDate.valueOf()) || examDate > new Date()) fail('健檢日期不能晚於今天。');
  const files = Array.isArray(body.files) ? body.files : [];
  if (!files.length) fail('請選擇健檢報告檔案。');
  const pdf = files.some((file) => file?.type === 'application/pdf');
  if ((pdf && files.length !== 1) || (!pdf && files.length > 5)) fail('PDF 一次限一份；照片最多五張，且不可混合上傳。');
  let decodedBytes = 0;
  const normalized = files.map((file, index) => {
    if (!acceptedTypes.has(file?.type)) fail('只支援 PDF、JPG、PNG 或 WebP。');
    const match = String(file.data || '').match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match || match[1] !== file.type) fail(`第 ${index + 1} 個檔案格式不正確。`);
    const bytes = Buffer.from(match[2], 'base64');
    decodedBytes += bytes.length;
    if (!bytes.length) fail('不可上傳空白檔案。');
    return {
      name: text(file.name, 120) || `report-${index + 1}`,
      type: file.type,
      data: match[2],
      meta: {
        original: {
          width: Number.isInteger(file.meta?.original?.width) ? file.meta.original.width : null,
          height: Number.isInteger(file.meta?.original?.height) ? file.meta.original.height : null,
          bytes: Number.isInteger(file.meta?.original?.bytes) ? file.meta.original.bytes : bytes.length,
          type: acceptedTypes.has(file.meta?.original?.type) ? file.meta.original.type : file.type
        },
        processed: {
          width: Number.isInteger(file.meta?.processed?.width) ? file.meta.processed.width : null,
          height: Number.isInteger(file.meta?.processed?.height) ? file.meta.processed.height : null,
          bytes: bytes.length,
          type: file.type
        },
        transformed: file.meta?.transformed === true
      }
    };
  });
  if (decodedBytes > 4 * 1024 * 1024) fail('檔案處理後超過 4 MB，請縮小後再試。', 413);
  return {
    examDate: body.examDate,
    label: text(body.label, 40) || `${body.examDate} 健檢`,
    question: text(body.question, 500),
    files: normalized
  };
}

function stringArray(value, maxItems, maxLength) {
  return (Array.isArray(value) ? value : []).slice(0, maxItems).map((item) => text(item, maxLength)).filter(Boolean);
}

export function normalizeAnalysis(value) {
  if (!value || typeof value !== 'object') fail('分析結果格式不正確。', 422);
  const findings = (Array.isArray(value.findings) ? value.findings : []).slice(0, 80).map((finding, index) => ({
    key: text(finding?.key, 80) || `finding-${index + 1}`,
    name: text(finding?.name, 120) || '未命名指標',
    value: text(finding?.value, 80),
    unit: text(finding?.unit, 60),
    reference: text(finding?.reference, 120),
    method: text(finding?.method, 120),
    status: statusValues.has(finding?.status) ? finding.status : 'unknown',
    interpretation: text(finding?.interpretation, 700)
  }));
  return {
    summary: text(value.summary, 1600) || '未能可靠整理整體摘要。',
    findings,
    actions: stringArray(value.actions, 12, 500),
    questions: stringArray(value.questions, 12, 500),
    limitations: text(value.limitations, 1200) || '請以原始報告與醫療專業人員判讀為準。',
    urgent: stringArray(value.urgent, 8, 500)
  };
}

export function normalizeRecord(body) {
  const analysis = normalizeAnalysis(body?.analysis);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body?.examDate || '')) fail('健檢日期格式不正確。');
  return {
    jobId: text(body.jobId, 80),
    examDate: body.examDate,
    label: text(body.label, 40) || `${body.examDate} 健檢`,
    question: text(body.question, 500),
    analysis
  };
}
