// Thin client for the backend: JSON calls, the session token and the SSE reader.
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'margin.token';

let token = localStorage.getItem(TOKEN_KEY) || '';

export function getToken() {
  return token;
}

export function setToken(value) {
  token = value || '';
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

async function toError(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    /* not JSON */
  }
  const { code = 'http_error', message = `The server answered ${response.status}.`, ...extra } = body?.error || {};
  return new ApiError(response.status, code, message, extra);
}

function request(path, { method = 'GET', body, signal } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${BASE}/api${path}`, { method, headers, signal, body: body === undefined ? undefined : JSON.stringify(body) }).catch((err) => {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'offline', 'Could not reach the server. Check your connection and try again.');
  });
}

export async function api(path, options) {
  const response = await request(path, options);
  if (!response.ok) throw await toError(response);
  return options?.text ? response.text() : response.json();
}

// POST and read a text/event-stream reply. Calls onEvent(name, data) for each event; comment lines (heartbeats) are skipped.
export async function stream(path, body, { signal, onEvent }) {
  const response = await request(path, { method: 'POST', body, signal });
  if (!response.ok) throw await toError(response);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let name = '';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) name = line.slice(7);
        else if (line.startsWith('data: ')) data += line.slice(6);
      }
      if (name) onEvent(name, data ? JSON.parse(data) : null);
    }
  }
}
