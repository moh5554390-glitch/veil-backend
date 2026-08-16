/**
 * Veil Backend — zero npm deps (Node 18+)
 * GET  /health
 * GET  /api/cases
 * POST /api/cases/generate   { lang?: "ar"|"en" }
 * POST /api/auth/register    { name }
 * Env: PORT, OPENAI_API_KEY, ANTHROPIC_API_KEY
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data.json');

function load() {
  try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); }
  catch { return { users: [], cases: [], sessions: [] }; }
}
function save(db) { fs.writeFileSync(DATA, JSON.stringify(db, null, 2)); }

const SEED = [
  { id: 'hallway', title_ar: 'الظل في الممر', title_en: 'Shadow Hallway' },
  { id: 'ferry', title_ar: 'آخر رحلة العبّارة', title_en: 'Last Ferry' },
  { id: 'gallery', title_ar: 'ليلة المعرض', title_en: 'Gallery Night' },
];

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function json(res, code, body) {
  cors(res);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = '';
    req.on('data', c => { d += c; if (d.length > 1e6) reject(new Error('too large')); });
    req.on('end', () => {
      try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); }
    });
  });
}

async function callOpenAI(prompt) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.9,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You generate short mystery game cases as JSON only.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!r.ok) throw new Error('openai ' + r.status);
  const j = await r.json();
  return j.choices?.[0]?.message?.content || null;
}

async function callClaude(prompt) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 2048,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!r.ok) throw new Error('claude ' + r.status);
  const j = await r.json();
  const text = j.content?.map(c => c.text || '').join('') || '';
  const m = text.match(/\{[\s\S]*\}/);
  return m ? m[0] : null;
}

function localCase(lang) {
  const places = lang === 'en'
    ? ['old hotel', 'train station', 'research lab', 'mountain villa']
    : ['فندق قديم', 'محطة قطار', 'مختبر', 'فيلا جبلية'];
  const motives = lang === 'en' ? ['debt', 'theft', 'jealousy'] : ['دين', 'سرقة', 'غيرة'];
  const place = places[Math.floor(Math.random() * places.length)];
  const motive = motives[Math.floor(Math.random() * motives.length)];
  const roles = lang === 'en'
    ? [
        { key: 'r0', name: 'Detective', priv: 'Timeline does not match.' },
        { key: 'r1', name: 'Partner', priv: 'You hid ' + motive + '.' },
        { key: 'r2', name: 'Rival', priv: 'You lied about your alibi.' },
        { key: 'r3', name: 'Witness', priv: 'You saw the partner after midnight.' },
      ]
    : [
        { key: 'r0', name: 'المحقق', priv: 'الجدول الزمني لا يتطابق.' },
        { key: 'r1', name: 'الشريك', priv: 'أخفيت أمر ' + motive + '.' },
        { key: 'r2', name: 'المنافس', priv: 'كذبت بشأن غيابك.' },
        { key: 'r3', name: 'الشاهد', priv: 'رأيت الشريك بعد منتصف الليل.' },
      ];
  return {
    id: 'ai_' + crypto.randomBytes(4).toString('hex'),
    lang,
    title: (lang === 'en' ? 'Case: ' : 'قضية: ') + place,
    blurb: motive,
    intro: lang === 'en'
      ? 'A body is found at the ' + place + '.'
      : 'يُعثر على جثة في ' + place + '.',
    roles,
    evidence: lang === 'en'
      ? [
          { ico: '🎬', t: 'Scene', d: 'Disturbed traces.' },
          { ico: '📝', t: 'Note', d: 'Mentions ' + motive + '.' },
          { ico: '⏱️', t: 'Time', d: 'Conflicting statements.' },
          { ico: '🔍', t: 'Tool', d: 'Foreign object.' },
        ]
      : [
          { ico: '🎬', t: 'المسرح', d: 'آثار مضطربة.' },
          { ico: '📝', t: 'رسالة', d: 'تشير إلى ' + motive + '.' },
          { ico: '⏱️', t: 'وقت', d: 'شهادات متضاربة.' },
          { ico: '🔍', t: 'أداة', d: 'شيء غريب.' },
        ],
    votes: roles.map(r => ({ id: r.key, l: r.name })),
    correct: 'r1',
    finale: lang === 'en' ? 'The partner is guilty.' : 'الشريك هو الجاني.',
    source: 'local-fallback',
  };
}

async function generateCase(lang) {
  const schema = 'Return ONLY JSON with keys: id, title, blurb, intro, roles (array of {key,name,priv}), evidence (array of {ico,t,d}), votes (array of {id,l}), correct (role key of culprit), finale. Language: ' + (lang === 'en' ? 'English' : 'Arabic') + '. 4 roles, 4 evidence items. Short strings.';
  let raw = null;
  let source = 'local-fallback';
  try {
    raw = await callOpenAI(schema);
    if (raw) source = 'openai';
  } catch (e) { console.warn('openai fail', e.message); }
  if (!raw) {
    try {
      raw = await callClaude(schema);
      if (raw) source = 'claude';
    } catch (e) { console.warn('claude fail', e.message); }
  }
  if (!raw) return localCase(lang);
  try {
    const c = JSON.parse(raw);
    c.id = c.id || ('ai_' + crypto.randomBytes(4).toString('hex'));
    c.lang = lang;
    c.source = source;
    if (!c.roles || !c.evidence || !c.votes || !c.correct) return localCase(lang);
    return c;
  } catch {
    return localCase(lang);
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  try {
    if (req.method === 'GET' && p === '/health') {
      return json(res, 200, {
        ok: true,
        service: 'veil-backend',
        openai: !!process.env.OPENAI_API_KEY,
        claude: !!process.env.ANTHROPIC_API_KEY,
        perplexity: !!process.env.PERPLEXITY_API_KEY,
        kimi: !!process.env.KIMI_API_KEY,
      });
    }

    if (req.method === 'GET' && p === '/api/cases') {
      return json(res, 200, { cases: SEED });
    }

    if (req.method === 'POST' && p === '/api/cases/generate') {
      const body = await readBody(req);
      const lang = body.lang === 'en' ? 'en' : 'ar';
      const c = await generateCase(lang);
      const db = load();
      db.cases = db.cases || [];
      db.cases.push({ ...c, createdAt: new Date().toISOString() });
      db.cases = db.cases.slice(-100);
      save(db);
      return json(res, 200, { case: c });
    }

    if (req.method === 'POST' && p === '/api/auth/register') {
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (name.length < 2) return json(res, 400, { error: 'name required' });
      const db = load();
      const user = { id: crypto.randomBytes(8).toString('hex'), name, level: 1, xp: 0, pts: 0 };
      db.users.push(user);
      save(db);
      return json(res, 200, { user, token: user.id });
    }

    if (req.method === 'GET' && p === '/admin/dashboard') {
      const db = load();
      return json(res, 200, {
        users: (db.users || []).length,
        cases: (db.cases || []).length,
        seed: SEED.length,
      });
    }

    json(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    json(res, 500, { error: e.message || 'server error' });
  }
});

server.listen(PORT, () => {
  console.log('Veil backend on :' + PORT);
  console.log('OpenAI:', !!process.env.OPENAI_API_KEY, 'Claude:', !!process.env.ANTHROPIC_API_KEY);
});
