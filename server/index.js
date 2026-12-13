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
    { id: 'service-intro', title: 'Erica 預防醫學資訊助手', keywords: ['官方帳號', '用途', '有問必答', '不知道怎麼問'], content: '提供六個方向：健康問題問答、健康需求快篩、預防醫學知識、療程選擇指南、精準健檢解讀及聯絡專人諮詢。可協助理解睡眠、飲食、運動、代謝與三高、健檢數據、健康老化，以及療程的原理、證據、限制與風險；提供一般健康資訊與問題整理，不代替診斷或處方。' }
  ], null, 2));
}

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(root, 'public')));

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, d) => fs.writeFileSync(f, JSON.stringify(d, null, 2));

const serviceIntroAnswer = `你好，我是 Erica，你的預防醫學資訊助手。這裡幫你把健康知識看懂、把想問的問題整理清楚，再一步步深入了解。

💬 有問必答：直接提出健康疑問，例如睡眠、飲食、運動、健檢數據或療程資訊，也可以先選一個主題開始聊。
🌿 健康需求快篩：整理你目前最關心的健康方向，幫助你找到適合先了解的主題；不是疾病檢測或診斷。
📚 預防醫學知識：從生活習慣、代謝與心血管健康等基本觀念開始，逐步理解預防醫學。
🔎 療程選擇指南：認識常見討論方向的原理、證據、限制與風險，知道有哪些問題值得先問清楚。
📋 精準健檢解讀：了解常見檢驗項目的意義，以及為什麼數值、單位、參考範圍和歷次變化需要一起看。
✉️ 聯絡專人諮詢：先整理想詢問的問題，再依頁面提示傳回 LINE；目前不是預約服務，也不會自動寄信。

你可以直接問：「糖化血色素和空腹血糖有什麼不同？」或告訴我：「我最在意的是＿＿，想先了解＿＿。」不用知道專有名詞，我們可以一步一步聊。

我提供健康資訊與問題整理，不代替醫師診斷或開立治療建議。你現在最想先了解哪個方向？`;

const scopeAnswer = '這裡可以協助你了解睡眠、飲食、運動、代謝與三高、健檢數據、健康老化，以及常見療程的原理、證據、限制與風險。你可以直接說最在意的健康問題，我會陪你一步步整理。';

function asksForServiceIntro(question) {
  return /有問必答|不知道怎麼問|介紹.*(官方帳號|官方號|這個帳號)|(官方帳號|官方號|這個帳號).*(用途|功能|可以做|能做|怎麼用|做什麼)/.test(question);
}

function customerSafeAnswer(answer) {
  return /(Telegram|Relay|SOP|堆疊|技術日誌|維運|內部工具|內部系統錯誤)/i.test(answer)
    ? scopeAnswer
    : answer;
}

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

  if (asksForServiceIntro(question)) {
    const intro = docs.find(doc => doc.id === 'service-intro');
    return res.json({ answer: serviceIntroAnswer, citations: intro ? [intro] : [] });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.json({
      answer: `先說重點：\n${ctx.map(c => `- ${c.title}：${c.content}`).join('\n')}\n\n你可以接著告訴我最在意的情境、檢驗名稱與單位，或想了解療程的哪一項證據與風險。這是一般健康資訊，不代替診斷或處方。`,
      citations: ctx
    });
  }

  try {
    const prompt = `你是 Erica 預防醫學資訊助手。只根據下方核定知識，用繁體中文直接回答目前健康問題。回答順序：1. 先說重點；2. 必要的深入說明；3. 證據限制或還缺的資料；4. 2至3個可延伸問題。只呈現可提供的健康資訊與下一步提問，不說明服務背後的系統或處理流程。不得診斷、開藥、保證療效或假稱預約、訊息已送達。若問題涉及胸痛、呼吸困難、意識改變、單側無力等急症，明確建議立即尋求緊急醫療。若知識庫不足，說明目前無法確認，不自行補造。\n\n核定知識：\n${ctx.map(c => `${c.title}: ${c.content}`).join('\n')}\n\n使用者問題：${question}`;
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
    const answer = customerSafeAnswer(j.output_text || '目前暫時無法回答這個問題，請稍後再試，或換一個健康主題詢問。');
    res.json({ answer, citations: ctx });
  } catch (e) {
    console.error('Ask API failed:', e);
    res.status(503).json({
      answer: '目前暫時無法回答這個問題，請稍後再試；你也可以先選擇睡眠、飲食運動、代謝三高、健檢或療程資訊。'
    });
  }
});

const port = process.env.PORT || 8787;
app.listen(port, () => {
  console.log(`MVP running on http://localhost:${port}`);
});
