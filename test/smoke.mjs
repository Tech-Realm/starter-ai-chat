// Smoke test: starts the server with NO key on a random port, streams a mock reply,
// checks it was saved, restarts and checks it is still there, then resets.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-chat-smoke-'));
const port = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), CHAT_DATA_DIR: dataDir };
delete env.OPENAI_API_KEY;
delete env.OPENAI_BASE_URL;

async function start() {
  const p = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base + '/api/health')).ok) return p; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  p.kill();
  throw new Error('server did not start');
}
const stop = (p) => new Promise((r) => { p.once('exit', r); p.kill(); });

let p = await start();
try {
  const health = await (await fetch(base + '/api/health')).json();
  assert.equal(health.mode, 'mock');
  const seeded = (await (await fetch(base + '/api/chats')).json()).chats;
  assert.ok(seeded.length >= 1, 'demo chats are seeded');

  const res = await fetch(base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Show a code example of a sum function' }) });
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const text = await res.text();
  const deltas = [...text.matchAll(/^event: delta\ndata: (.*)$/gm)].map((m) => JSON.parse(m[1]).t);
  assert.ok(deltas.length > 10, 'streams many deltas');
  assert.ok(deltas.join('').includes('```js'), 'code request gets a code block');
  const chatId = JSON.parse(text.match(/^event: meta\ndata: (.*)$/m)[1]).chatId;
  assert.ok(/event: done/.test(text));

  await stop(p);
  p = await start();
  const chat = await (await fetch(base + '/api/chats/' + chatId)).json();
  assert.equal(chat.messages.length, 2, 'chat survived a restart');
  assert.equal(chat.messages[1].content, deltas.join(''));

  const reset = await (await fetch(base + '/api/reset', { method: 'POST' })).json();
  assert.ok(reset.ok);
  assert.equal((await fetch(base + '/api/chats/' + chatId)).status, 404, 'reset restores the demo');
  console.log('smoke ok: mock stream, persistence across restart, reset');
} finally {
  await stop(p);
  fs.rmSync(dataDir, { recursive: true, force: true });
}
