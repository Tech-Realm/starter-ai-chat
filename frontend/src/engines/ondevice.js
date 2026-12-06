// On-device engine: a small open model running in this browser through WebLLM (WebGPU).
// The library and the weights are fetched only after the person opts in. Finished turns are
// posted to the backend so history looks the same as with any other engine.
import { api } from '../api.js';

export const ONDEVICE_ENABLED = import.meta.env.VITE_ONDEVICE !== '0';
// Watched loading and answering in Chromium 149 with WebGPU (Apple Metal). Set to false to label the engine
// "experimental" in the UI, for example after swapping the model for one you have not tried yet.
export const ONDEVICE_VERIFIED = true;

export const MODEL = {
  id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', // from WebLLM's prebuilt list
  name: 'Qwen2.5 0.5B Instruct',
  downloadMB: 300, // 290 MB of weights + a 6 MB WebGPU library, cached by the browser after the first run
};

const CACHED_KEY = 'margin.ondevice.cached'; // remembers that the weights are already in this browser's cache
const state = { status: 'idle', progress: 0, detail: '', reason: '', cached: localStorage.getItem(CACHED_KEY) === MODEL.id };
const listeners = new Set();
let snapshot = { ...state };
let engine = null;
let loading = null;
let runId = 0;

function set(patch) {
  Object.assign(state, patch);
  snapshot = { ...state };
  listeners.forEach((fn) => fn());
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState() {
  return snapshot;
}

// Can this browser run it? `soft` problems (phone, low memory) can be overridden by the person; hard ones cannot.
export async function checkSupport() {
  if (!('gpu' in navigator)) return { ok: false, soft: false, reason: 'This browser has no WebGPU. Try a current Chrome or Edge on a laptop or desktop.' };
  try {
    if (!(await navigator.gpu.requestAdapter())) return { ok: false, soft: false, reason: 'WebGPU is here, but no usable graphics adapter was found on this device.' };
  } catch {
    return { ok: false, soft: false, reason: 'WebGPU could not start on this device.' };
  }
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return { ok: false, soft: true, reason: 'Phones and tablets usually run out of memory loading this model.' };
  if (navigator.deviceMemory && navigator.deviceMemory < 4) return { ok: false, soft: true, reason: 'This device reports less than 4 GB of memory, which is usually not enough.' };
  return { ok: true };
}

export async function load({ force = false } = {}) {
  if (state.status === 'ready' || loading) return loading;
  const support = await checkSupport();
  if (!support.ok && !(support.soft && force)) {
    set({ status: 'unsupported', reason: support.reason, soft: !!support.soft });
    return null;
  }
  set({ status: 'downloading', progress: 0, detail: 'Starting', reason: '' });
  const run = (runId += 1); // a cancelled load must not report "ready" when its promise settles later
  loading = (async () => {
    let mine = null;
    try {
      const webllm = await import('@mlc-ai/web-llm');
      if (run !== runId) return;
      mine = new webllm.MLCEngine({
        initProgressCallback: (report) => run === runId && set({ progress: report.progress || 0, detail: tidy(report.text) }),
      });
      engine = mine;
      await mine.reload(MODEL.id);
      if (run !== runId) return;
      localStorage.setItem(CACHED_KEY, MODEL.id);
      set({ status: 'ready', progress: 1, detail: '', cached: true });
    } catch (err) {
      if (run !== runId) return;
      engine = null;
      set({ status: 'error', reason: friendly(err) });
    } finally {
      if (run === runId) loading = null;
    }
  })();
  return loading;
}

export async function cancelLoad() {
  if (state.status !== 'downloading') return;
  runId += 1;
  loading = null;
  const stale = engine;
  engine = null;
  set({ status: 'idle', progress: 0, detail: '' });
  try {
    await stale?.unload(); // aborts the in-flight downloads; what was already fetched stays cached for next time
  } catch {
    /* already gone */
  }
}

function tidy(text = '') {
  const fetched = /(\d+)MB fetched/.exec(text);
  if (fetched) return `${fetched[1]} MB of about ${MODEL.downloadMB} MB downloaded`;
  if (/from cache/i.test(text)) return "Loading from this browser's cache";
  if (/shader|GPU/i.test(text)) return 'Preparing the model on your GPU';
  return 'Fetching the model files';
}

function friendly(err) {
  const text = String(err?.message || err);
  if (/quota|storage/i.test(text)) return 'The browser refused to store the model (not enough free space).';
  if (/fetch|network|Failed to/i.test(text)) return 'The download was interrupted. Check your connection and try again.';
  if (/memory|device.*lost|OOM/i.test(text)) return 'This device ran out of graphics memory loading the model.';
  return 'The model could not be started on this device.';
}

// Small models have small context windows: send the instructions and only the most recent turns.
function buildPrompt(history, systemPrompt) {
  const messages = [];
  if (systemPrompt.trim()) messages.push({ role: 'system', content: systemPrompt.trim().slice(0, 1500) });
  for (const m of history.slice(-8)) messages.push({ role: m.role, content: m.content.slice(0, 3000) });
  return messages;
}

export async function runOnDeviceTurn({ conversation, mode, content, attachments, history, signal, onDelta, onMeta }) {
  if (state.status !== 'ready' || !engine) {
    const error = new Error('The on-device model is not loaded yet.');
    error.code = 'ondevice_not_ready';
    throw error;
  }
  const inlined = (attachments || []).reduce((text, a) => `${text}\n\n[Attached file: ${a.name}]\n${a.text}`, content || '');
  const turns = mode === 'regenerate' ? history : [...history, { role: 'user', content: inlined }];
  let reply = '';
  let stopped = false;
  const onAbort = () => {
    stopped = true;
    engine.interruptGenerate();
  };
  signal?.addEventListener('abort', onAbort);
  try {
    const chunks = await engine.chat.completions.create({ messages: buildPrompt(turns, conversation.system_prompt || ''), stream: true, temperature: 0.6, max_tokens: 600 });
    for await (const chunk of chunks) {
      const text = chunk.choices[0]?.delta?.content || '';
      if (text) {
        reply += text;
        onDelta(text);
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  // Keep the server copy of the conversation in step, whichever engine wrote the reply.
  const saved = await api(`/conversations/${conversation.id}/turns`, { method: 'POST', body: { mode, content, attachments, reply, stopped } });
  onMeta(saved);
}
