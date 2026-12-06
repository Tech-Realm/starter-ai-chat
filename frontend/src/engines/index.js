// The engine registry. Every engine answers a turn through the same `run` contract, so the
// thread, the composer and the history do not care which one is selected.
//
//   run({ conversation, mode, content, attachments, history, signal, onDelta, onMeta })
//     -> resolves when the turn is stored on the server; rejects with ApiError / AbortError.
import { runServerTurn } from './server.js';
import { ONDEVICE_ENABLED, ONDEVICE_VERIFIED, MODEL, runOnDeviceTurn } from './ondevice.js';

export const ENGINES = {
  mock: {
    id: 'mock',
    name: 'Demo assistant',
    tag: 'scripted',
    summary: 'A scripted mock. It streams canned text from the server, so it always works and costs nothing. It does not think.',
    images: false,
    run: runServerTurn,
  },
  ondevice: {
    id: 'ondevice',
    name: 'On-device model',
    tag: ONDEVICE_VERIFIED ? 'in your browser' : 'experimental',
    summary: `Runs on your device. Downloads about ${MODEL.downloadMB} MB once, nothing is sent to a server.`,
    images: false,
    run: runOnDeviceTurn,
  },
  byok: {
    id: 'byok',
    name: 'Your own key',
    tag: 'local only',
    summary: 'Any OpenAI-compatible endpoint: base URL, key and model name. For when you run the app yourself.',
    images: false,
    run: runServerTurn,
  },
};

// Merge what the backend allows (GET /api/config) with what this build ships.
export function listEngines(config) {
  const server = Object.fromEntries((config?.engines || []).map((e) => [e.id, e]));
  return Object.values(ENGINES)
    .filter((engine) => engine.id !== 'ondevice' || ONDEVICE_ENABLED)
    .map((engine) => ({ ...engine, ...(server[engine.id] || { available: engine.id !== 'byok' }) }));
}

export function engineLabel(id) {
  const engine = ENGINES[id];
  return engine ? `${engine.name} (${engine.tag})` : 'Unknown engine';
}

export function runTurn(turn) {
  return (ENGINES[turn.conversation.engine] || ENGINES.mock).run(turn);
}
