// Engines that answer on the backend and stream back over SSE: the scripted demo assistant and "your own key".
import { stream } from '../api.js';

const KEY_STORE = 'margin.byok';

// The key lives in this browser only. It rides along on each request to your own backend, which uses it once and forgets it.
export function loadKey() {
  try {
    return JSON.parse(localStorage.getItem(KEY_STORE)) || { base_url: '', api_key: '', model: '' };
  } catch {
    return { base_url: '', api_key: '', model: '' };
  }
}

export function saveKey(key) {
  if (key && key.api_key) localStorage.setItem(KEY_STORE, JSON.stringify(key));
  else localStorage.removeItem(KEY_STORE);
}

export async function runServerTurn({ conversation, mode, content, attachments, signal, onDelta, onMeta }) {
  const body = { mode, content, attachments };
  if (conversation.engine === 'byok') {
    const key = loadKey();
    if (key.api_key) body.key = key;
  }
  let failure = null;
  await stream(`/conversations/${conversation.id}/chat`, body, {
    signal,
    onEvent(name, data) {
      if (name === 'delta') onDelta(data.t);
      else if (name === 'meta' || name === 'title' || name === 'done') onMeta(data);
      else if (name === 'error') failure = data;
    },
  });
  if (failure) {
    const error = new Error(failure.message);
    error.code = failure.code;
    throw error;
  }
}
