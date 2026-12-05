// Chat UI: conversation list, streaming thread, composer. No framework.
import { mountDotField } from './dotfield.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const state = { chatId: null, streaming: null, chats: [] };
const ui = {
  app: $('#app'), list: $('#chat-list'), msgs: $('#msgs'), thread: $('#thread'), empty: $('#empty'),
  title: $('#chat-title'), input: $('#input'), send: $('#send'), stop: $('#stop'), badge: $('#mode-badge'),
  model: $('#model-name'), scrim: $('#scrim'),
};

let stopField = null;
function showEmpty(on) {
  ui.empty.hidden = !on;
  if (on && !stopField) stopField = mountDotField($('#field'), { calm: { x: 0.5, y: 0.5 } });
  if (!on && stopField) { stopField(); stopField = null; }
}

// ---------- safe rendering: text nodes only, never innerHTML of model text ----------
function inline(parent, text) {
  text.split(/(`[^`\n]+`)/g).forEach((part) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) parent.append(el('code', null, part.slice(1, -1)));
    else if (part) parent.append(document.createTextNode(part));
  });
}
export function renderMarkdown(target, text, streaming = false) {
  target.replaceChildren();
  const parts = text.split(/```/);
  parts.forEach((chunk, i) => {
    if (i % 2 === 1) { // fenced code; first line may be a language tag
      const nl = chunk.indexOf('\n');
      const code = nl >= 0 && /^[\w+-]*$/.test(chunk.slice(0, nl).trim()) ? chunk.slice(nl + 1) : chunk;
      const pre = el('pre');
      pre.append(el('code', null, code.replace(/\n$/, '')));
      target.append(pre);
    } else {
      chunk.split(/\n{2,}/).map((p) => p.replace(/^\n+|\n+$/g, '')).filter(Boolean).forEach((p) => {
        const para = el('p');
        inline(para, p);
        target.append(para);
      });
    }
  });
  if (streaming) {
    const last = target.lastElementChild && target.lastElementChild.tagName === 'P' ? target.lastElementChild : target.appendChild(el('p'));
    last.append(el('span', 'caret'));
  }
}

function addMessage(role, content, streaming = false) {
  const m = el('article', 'msg ' + role);
  m.append(el('span', 'who', role === 'user' ? 'You' : 'Assistant'));
  const body = el('div', 'body');
  renderMarkdown(body, content, streaming);
  m.append(body);
  ui.msgs.append(m);
  return body;
}
const scrollDown = () => { ui.thread.scrollTop = ui.thread.scrollHeight; };

// ---------- data ----------
async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}
async function loadConfig() {
  const c = await api('/api/config');
  const labels = { mock: ['mock mode', 'mock'], lpmock: ['LogicPacks mock', 'mock'], live: ['live', 'live'] };
  const [text, cls] = labels[c.mode] || labels.mock;
  ui.badge.textContent = text;
  ui.badge.className = 'badge ' + cls;
  ui.badge.title = c.mode === 'mock' ? 'No OPENAI_API_KEY: replies come from the built-in mock' : 'Model: ' + c.model;
  ui.model.textContent = c.model;
}
async function loadList() {
  state.chats = (await api('/api/chats')).chats;
  ui.list.replaceChildren(...state.chats.map((c) => {
    const a = el('a', null, c.title || 'Untitled');
    a.href = '#chat=' + c.id;
    a.setAttribute('aria-current', String(c.id === state.chatId));
    return a;
  }));
}
async function openChat(id) {
  state.chatId = id || null;
  ui.msgs.replaceChildren();
  if (!id) {
    ui.title.textContent = 'New chat';
    showEmpty(true);
  } else {
    try {
      const chat = await api('/api/chats/' + id);
      ui.title.textContent = chat.title || 'Chat';
      chat.messages.forEach((m) => addMessage(m.role, m.content));
      showEmpty(chat.messages.length === 0);
      scrollDown();
    } catch {
      location.hash = '';
      return;
    }
  }
  [...ui.list.children].forEach((a) => a.setAttribute('aria-current', String(a.hash === '#chat=' + id)));
  closeSide();
}
const route = () => openChat((location.hash.match(/chat=([\w-]+)/) || [])[1]);

// ---------- streaming ----------
async function send(text) {
  text = text.trim();
  if (!text || state.streaming) return;
  showEmpty(false);
  if (!state.chatId) ui.title.textContent = text.slice(0, 60);
  addMessage('user', text);
  ui.input.value = '';
  autosize();
  let reply = '';
  const body = addMessage('assistant', '', true);
  scrollDown();
  const ac = new AbortController();
  state.streaming = ac;
  setBusy(true);
  try {
    const res = await fetch('/api/chat', {
      method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: state.chatId, message: text }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const ev = (block.match(/^event: (.*)$/m) || [])[1];
        const data = JSON.parse((block.match(/^data: (.*)$/m) || [])[1] || '{}');
        if (ev === 'meta' && !state.chatId) {
          state.chatId = data.chatId;
          history.replaceState(null, '', '#chat=' + data.chatId);
        } else if (ev === 'delta') {
          reply += data.t;
          const nearBottom = ui.thread.scrollHeight - ui.thread.scrollTop - ui.thread.clientHeight < 80;
          renderMarkdown(body, reply, true);
          if (nearBottom) scrollDown();
        } else if (ev === 'error') {
          throw new Error(data.error);
        }
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') {
      body.parentElement.classList.add('error');
      reply += (reply ? '\n\n' : '') + 'Error: ' + e.message;
    }
  }
  renderMarkdown(body, reply || '(stopped)');
  state.streaming = null;
  setBusy(false);
  loadList();
}
function setBusy(on) {
  ui.send.hidden = on;
  ui.stop.hidden = !on;
}

// ---------- composer ----------
function autosize() {
  ui.input.style.height = 'auto';
  ui.input.style.height = Math.min(ui.input.scrollHeight, 200) + 'px';
}
ui.input.addEventListener('input', autosize);
ui.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send(ui.input.value);
  }
});
$('#composer').addEventListener('submit', (e) => { e.preventDefault(); send(ui.input.value); });
ui.stop.addEventListener('click', () => state.streaming && state.streaming.abort());
document.querySelectorAll('.prompt').forEach((b) => b.addEventListener('click', () => send(b.textContent)));

// ---------- sidebar ----------
function closeSide() { ui.app.classList.remove('open'); ui.scrim.hidden = true; }
$('#open-side').addEventListener('click', () => { ui.app.classList.add('open'); ui.scrim.hidden = false; });
$('#close-side').addEventListener('click', closeSide);
ui.scrim.addEventListener('click', closeSide);
$('#new-chat').addEventListener('click', () => { location.hash = ''; openChat(null); ui.input.focus(); });
$('#reset').addEventListener('click', async () => {
  if (!confirm('Restore the demo conversations? Your chats will be removed.')) return;
  await api('/api/reset', { method: 'POST' });
  location.hash = '';
  await loadList();
  openChat(null);
});
window.addEventListener('hashchange', route);

loadConfig().catch(() => {});
loadList().then(route);
