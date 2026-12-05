// starter-ai-chat: a zero-dependency AI chat server.
// No OPENAI_API_KEY -> a built-in mock streams replies. A key -> OpenAI (or any OpenAI-compatible
// endpoint set in OPENAI_BASE_URL) streams them. Chats are kept in data/chats.json.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = process.env.CHAT_DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'chats.json');
const DEMO_FILE = path.join(ROOT, '.logicpacks', 'demo', 'openai.json');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const SYSTEM_PROMPT = 'You are a helpful, concise assistant. Use short paragraphs and fenced code blocks for code.';

// mock = built-in mock in this file, lpmock = LogicPacks local mock (a marked mock key), live = a real provider.
export function mode() {
  if (!OPENAI_API_KEY) return 'mock';
  return OPENAI_API_KEY.includes('lpmock') ? 'lpmock' : 'live';
}

// ---------- storage ----------
function seed() {
  try {
    const demo = JSON.parse(fs.readFileSync(DEMO_FILE, 'utf8'));
    return { chats: Array.isArray(demo.chats) ? demo.chats : [] };
  } catch {
    return { chats: [] };
  }
}
function load() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    const db = seed();
    save(db);
    return db;
  }
}
function save(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
let db = load();

const summary = (c) => ({ id: c.id, title: c.title, updated: c.updated, count: c.messages.length });

// ---------- the built-in mock ----------
const MOCK_REPLIES = [
  (q) => `Here is a short take on "${q}".\n\nStart with the smallest version that works end to end, then improve one piece at a time. Keep each step easy to undo.\n\nThis reply comes from the built-in mock. Add an \`OPENAI_API_KEY\` to get real answers.`,
  (q) => `Good question. Three things matter most for "${q}":\n\n1. Be clear about the goal.\n2. Measure before you change anything.\n3. Write down what you learned.\n\nYou are in mock mode, so this answer is canned but streamed like the real thing.`,
  (q) => `A small example helps with "${q}":\n\n\`\`\`js\nfunction greet(name) {\n  return \`Hello, \${name}!\`;\n}\n\nconsole.log(greet('world'));\n\`\`\`\n\nThe function takes a name and returns a greeting. Mock mode: set \`OPENAI_API_KEY\` for live replies.`,
];
export function mockReply(text) {
  const q = text.trim().replace(/\s+/g, ' ').slice(0, 80);
  const wantsCode = /\b(code|function|example|script|snippet|js|python)\b/i.test(text);
  const h = crypto.createHash('sha256').update(text).digest()[0];
  const pick = wantsCode ? 2 : h % 2;
  return MOCK_REPLIES[pick](q);
}
function tokens(s) {
  return s.match(/\s*\S+|\s+/g) || [];
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function* mockStream(text, signal) {
  const reply = mockReply(text);
  let i = 0;
  for (const t of tokens(reply)) {
    if (signal.aborted) return;
    await sleep(30 + ((i++ * 7) % 31)); // 30-60 ms per token, deterministic
    yield t;
  }
}

// ---------- the real (or LogicPacks mock) provider ----------
async function* openaiStream(messages, signal) {
  const res = await fetch(OPENAI_BASE_URL + '/chat/completions', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + OPENAI_API_KEY },
    body: JSON.stringify({ model: OPENAI_MODEL, stream: true, messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages] }),
  });
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw new Error(`Provider answered ${res.status}: ${body.slice(0, 200)}`);
  }
  const ctype = res.headers.get('content-type') || '';
  if (ctype.includes('application/json')) { // a provider (or mock) that ignores stream: true
    const j = await res.json();
    const c = j.choices?.[0]?.message?.content || '';
    if (c) yield c;
    return;
  }
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const d = JSON.parse(data).choices?.[0]?.delta?.content;
        if (d) yield d;
      } catch { /* ignore keep-alives and partial lines */ }
    }
  }
}

// ---------- HTTP ----------
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  let s = '';
  for await (const c of req) {
    s += c;
    if (s.length > 64 * 1024) throw new Error('body too large');
  }
  return s ? JSON.parse(s) : {};
}

// POST /api/chat {chatId?, message} -> text/event-stream of
//   event: meta  {chatId, mode}
//   event: delta {t}
//   event: error {error}
//   event: done  {chatId}
async function handleChat(req, res) {
  let body;
  try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad JSON' }); }
  const text = String(body.message || '').trim();
  if (!text) return json(res, 400, { error: 'message is required' });
  let chat = db.chats.find((c) => c.id === body.chatId);
  if (!chat) {
    chat = { id: 'c_' + crypto.randomBytes(5).toString('hex'), title: text.slice(0, 60), updated: Date.now(), messages: [] };
    db.chats.unshift(chat);
  }
  chat.messages.push({ role: 'user', content: text });
  chat.updated = Date.now();
  save(db);

  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send('meta', { chatId: chat.id, mode: mode() });

  const ac = new AbortController();
  res.on('close', () => ac.abort());
  let out = '';
  try {
    const history = chat.messages.map(({ role, content }) => ({ role, content }));
    const stream = mode() === 'mock' ? mockStream(text, ac.signal) : openaiStream(history, ac.signal);
    for await (const t of stream) {
      out += t;
      send('delta', { t });
    }
  } catch (e) {
    if (!ac.signal.aborted) send('error', { error: String(e.message || e) });
  }
  if (out) chat.messages.push({ role: 'assistant', content: out });
  chat.updated = Date.now();
  save(db);
  if (!res.writableEnded) {
    send('done', { chatId: chat.id });
    res.end();
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json' };
function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return json(res, 403, { error: 'forbidden' });
  fs.readFile(file, (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(buf);
  });
}

export const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname === '/api/health') return json(res, 200, { ok: true, mode: mode() });
    if (pathname === '/api/config') return json(res, 200, { mode: mode(), model: mode() === 'mock' ? 'built-in mock' : OPENAI_MODEL });
    if (pathname === '/api/chats' && req.method === 'GET')
      return json(res, 200, { chats: [...db.chats].sort((a, b) => b.updated - a.updated).map(summary) });
    if (pathname === '/api/chat' && req.method === 'POST') return handleChat(req, res);
    if (pathname === '/api/reset' && req.method === 'POST') {
      db = seed();
      save(db);
      return json(res, 200, { ok: true, chats: db.chats.map(summary) });
    }
    const m = pathname.match(/^\/api\/chats\/([\w-]+)$/);
    if (m) {
      const i = db.chats.findIndex((c) => c.id === m[1]);
      if (i < 0) return json(res, 404, { error: 'no such chat' });
      if (req.method === 'GET') return json(res, 200, db.chats[i]);
      if (req.method === 'DELETE') {
        db.chats.splice(i, 1);
        save(db);
        return json(res, 200, { ok: true });
      }
    }
    if (pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method not allowed' });
    return serveStatic(req, res, pathname);
  } catch (e) {
    return json(res, 500, { error: String(e.message || e) });
  }
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(PORT, HOST, () => {
    const label = { mock: 'mock mode (built-in mock, no key)', lpmock: 'LogicPacks mock (' + OPENAI_BASE_URL + ')', live: 'live (' + OPENAI_BASE_URL + ')' }[mode()];
    console.log(`starter-ai-chat on http://${HOST}:${PORT}  [${label}]`);
  });
}
