import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const membersFile = path.join(dataDir, 'members.json');
const kbFile = path.join(dataDir, 'knowledge.json');

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
if (!fs.existsSync(membersFile)) fs.writeFileSync(membersFile, '[]');
if (!fs.existsSync(kbFile)) {
  fs.writeFileSync(kbFile, JSON.stringify([
    { id: 'service-intro', title: 'Erica 預防醫學資訊助手', keywords: ['官方帳號', '用途', '不知道怎麼問'], content: '協助理解睡眠、飲食、運動、代謝與三高、健檢數據、健康老化，以及療程的原理、證據、限制與風險。提供一般健康資訊與問題整理，不代替診斷、處方、預約或緊急醫療。' }
  ], null, 2));
}

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(root, 'public')));

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, d) => fs.writeFileSync(f, JSON.stringify(d, null, 2));

app.get('/api/health', (_, res) => res.json({ ok: true }));

app.get('/api/members', (_, res) => res.json(readJson(membersFile)));

app.post('/api/members', (req, res) => {
  const members = readJson(membersFile);
  const item = {
    id: Date.now().toString(),
    name: req.body.name || '未命名',
    phone: req.body.phone || '',
    plan: req.body.plan || '入門',
    status: req.body.status || '潛在客戶',
    notes: req.body.notes || '',
    createdAt: new Date().toISOString()
  };
  members.unshift(item);
  writeJson(membersFile, members);
  res.json(item);
});

app.get('/api/knowledge', (_, res) => res.json(readJson(kbFile)));

function retrieve(query, docs) {
  const q = query.toLowerCase();
  const terms = q.split(/[\s，。！？、；：,.!?;:]+/).filter(term => term.length > 1);
  return docs
    .map(d => {
      const haystack = [d.title, d.content, ...(d.keywords || [])].join(' ').toLowerCase();
      const keywordScore = (d.keywords || []).reduce((n, keyword) => n + (q.includes(keyword.toLowerCase()) ? 3 : 0), 0);
      const termScore = terms.reduce((n, term) => n + (haystack.includes(term) ? 1 : 0), 0);
      const score = keywordScore + termScore;
      return { ...d, score };
    })
    .sort((a, b) => b.score - a.score)
    .filter((d, i) => d.score > 0 || i === 0)
    .slice(0, 3);
}

app.post('/api/ask', async (req, res) => {
  const question = req.body.question || '';
  const docs = readJson(kbFile);
  const ctx = retrieve(question, docs);

  if (!process.env.OPENAI_API_KEY) {
    return res.json({
      answer: `先說重點：\n${ctx.map(c => `- ${c.title}：${c.content}`).join('\n')}\n\n你可以接著告訴我最在意的情境、檢驗名稱與單位，或想了解療程的哪一項證據與風險。這是一般健康資訊，不代替診斷或處方。`,
      citations: ctx
    });
  }

  try {
    const prompt = `你是 Erica 預防醫學資訊助手。只根據下方核定知識，用繁體中文直接回答目前問題。回答順序：1. 先說重點；2. 必要的深入說明；3. 證據限制或還缺的資料；4. 2至3個可延伸問題。不得診斷、開藥、保證療效、假稱預約或訊息已送達，也不得提及內部工具、Telegram、SOP、Relay或系統錯誤。若問題涉及胸痛、呼吸困難、意識改變、單側無力等急症，明確建議立即尋求緊急醫療。若知識庫不足，說明目前無法確認，不自行補造。\n\n核定知識：\n${ctx.map(c => `${c.title}: ${c.content}`).join('\n')}\n\n使用者問題：${question}`;
    const r = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
        input: prompt
      })
    });
    const j = await r.json();
    const answer = j.output_text || '目前無法產生回覆';
    res.json({ answer, citations: ctx });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const port = process.env.PORT || 8787;
app.listen(port, () => {
  console.log(`MVP running on http://localhost:${port}`);
});
