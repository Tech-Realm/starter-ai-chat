import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { loadKey, saveKey } from '../engines/server.js';
import { Icon, Modal, Notice, appUrl, useCopied } from './ui.jsx';

// ---------------------------------------------------------------- instructions (system prompt)

export function InstructionsDialog({ value, presets, onSave, onClose }) {
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api('/prompts').then((data) => setSaved(data.prompts)).catch(() => {});
  }, []);

  async function keep() {
    setError('');
    try {
      const { prompt } = await api('/prompts', { method: 'POST', body: { name, body: text } });
      setSaved([...saved, prompt]);
      setName('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function forget(prompt) {
    await api(`/prompts/${prompt.id}`, { method: 'DELETE' }).catch(() => {});
    setSaved(saved.filter((p) => p.id !== prompt.id));
  }

  return (
    <Modal title="Instructions" onClose={onClose}>
      <p className="modal-lead">A system prompt for this conversation: how the engine should behave. The demo assistant only reports it; real engines follow it.</p>
      <div className="preset-row" role="group" aria-label="Presets">
        {presets.map((preset) => (
          <button key={preset.id} type="button" className={`pill${text === preset.body ? ' is-active' : ''}`} onClick={() => setText(preset.body)}>
            {preset.name}
          </button>
        ))}
        {saved.map((prompt) => (
          <span key={prompt.id} className={`pill pill-split${text === prompt.body ? ' is-active' : ''}`}>
            <button type="button" onClick={() => setText(prompt.body)}>
              {prompt.name}
            </button>
            <button type="button" aria-label={`Delete saved prompt ${prompt.name}`} onClick={() => forget(prompt)}>
              <Icon name="close" size={13} />
            </button>
          </span>
        ))}
      </div>
      <label className="field">
        <span>Instructions</span>
        <textarea rows={6} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} placeholder="For example: answer in short paragraphs and always show a code sample." />
        <small className="quiet">{text.length.toLocaleString()} / 2,000</small>
      </label>
      {text.trim() && !presets.some((p) => p.body === text) && !saved.some((p) => p.body === text) ? (
        <div className="inline-form">
          <label className="field">
            <span>Save as a preset</span>
            <input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Preset name" />
          </label>
          <button type="button" className="btn" disabled={!name.trim()} onClick={keep}>
            Save preset
          </button>
        </div>
      ) : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            onSave(text.trim());
            onClose();
          }}
        >
          Use for this conversation
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- share

export function ShareDialog({ conversation, demo, onChanged, onClose }) {
  const [shareId, setShareId] = useState(conversation.share_id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, copy] = useCopied();
  const link = shareId ? appUrl(`#/s/${shareId}`) : '';

  async function act(method) {
    setBusy(true);
    setError('');
    try {
      const data = await api(`/conversations/${conversation.id}/share`, { method });
      setShareId(method === 'POST' ? data.share_id : null);
      onChanged(method === 'POST' ? data.share_id : null);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <Modal title="Share this conversation" onClose={onClose}>
      <p className="modal-lead">A share link shows a read-only snapshot of the conversation as it is right now. Later messages are not added to it.</p>
      {demo ? <Notice kind="warn">Public share links are off in the demo. The link below opens only for you, so nothing a visitor types is ever shown to someone else. In your own deployment it is a public page.</Notice> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      {shareId ? (
        <>
          <label className="field">
            <span>{demo ? 'Your private preview link' : 'Public link'}</span>
            <span className="copy-row">
              <input type="text" readOnly value={link} onFocus={(e) => e.target.select()} />
              <button type="button" className="btn" onClick={() => copy(link)}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </span>
          </label>
          <div className="modal-actions modal-actions-split">
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => act('DELETE')}>
              Revoke link
            </button>
            <span>
              <button type="button" className="btn" disabled={busy} onClick={() => act('POST')}>
                Update snapshot
              </button>{' '}
              <a className="btn btn-primary" href={`#/s/${shareId}`}>
                Open page
              </a>
            </span>
          </div>
        </>
      ) : (
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            Not now
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act('POST')}>
            Create link
          </button>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- confirm

export function ConfirmDialog({ title, body, action, onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose} sheet={false}>
      <p className="modal-lead">{body}</p>
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-danger" onClick={onConfirm}>
          {action}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- shortcuts

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl';
const SHORTCUTS = [
  [['Enter'], 'Send the message'],
  [['Shift', 'Enter'], 'New line'],
  [['Esc'], 'Stop the reply, or close a panel'],
  [['Up'], 'Edit your last message (empty composer)'],
  [[MOD, 'K'], 'Search conversations'],
  [['Alt', 'N'], 'New conversation'],
  [[MOD, 'Shift', 'E'], 'Choose an engine'],
  [[MOD, '/'], 'Show this list'],
];

export function ShortcutsDialog({ onClose }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <dl className="shortcuts">
        {SHORTCUTS.map(([keys, label]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

// ---------------------------------------------------------------- settings

export function SettingsDialog({ session, config, engines, theme, setTheme, onSession, onSignOut, onDeleted, onClose, onShortcuts }) {
  const prefs = session.user.settings;
  const [name, setName] = useState(session.user.name);
  const [engine, setEngine] = useState(prefs.default_engine || 'mock');
  const [prompt, setPrompt] = useState(prefs.default_system_prompt || '');
  const [key, setKey] = useState(loadKey);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const byok = engines.find((e) => e.id === 'byok');

  async function save(event) {
    event.preventDefault();
    setError('');
    setStatus('');
    try {
      const next = await api('/me', { method: 'PATCH', body: { name, settings: { theme, default_engine: engine, default_system_prompt: prompt } } });
      onSession(next);
      if (byok?.browser_keys) saveKey(key);
      setStatus('Saved.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(event) {
    event.preventDefault();
    setDeleteError('');
    try {
      await api('/me', { method: 'DELETE', body: { password } });
      saveKey(null);
      onDeleted();
    } catch (err) {
      setDeleteError(err.message);
    }
  }

  return (
    <Modal title="Settings" onClose={onClose} wide>
      <form className="settings" onSubmit={save}>
        <section>
          <h3>Appearance</h3>
          <div className="segmented" role="radiogroup" aria-label="Theme">
            {['light', 'dark', 'system'].map((option) => (
              <button key={option} type="button" role="radio" aria-checked={theme === option} className={theme === option ? 'is-active' : ''} onClick={() => setTheme(option)}>
                {option[0].toUpperCase() + option.slice(1)}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3>New conversations</h3>
          <label className="field">
            <span>Default engine</span>
            <select value={engine} onChange={(e) => setEngine(e.target.value)}>
              {engines.map((option) => (
                <option key={option.id} value={option.id} disabled={option.available === false}>
                  {option.name} ({option.tag}){option.available === false ? ', off in the demo' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Default instructions</span>
            <textarea rows={3} value={prompt} maxLength={2000} onChange={(e) => setPrompt(e.target.value)} placeholder="Leave empty for none" />
          </label>
        </section>

        <section>
          <h3>Your own key</h3>
          {config.demo ? (
            <p className="quiet">Off in the demo. Bring-your-own-key works when you run it yourself: the public demo never proxies keys.</p>
          ) : byok?.browser_keys ? (
            <>
              <p className="quiet">
                Any OpenAI-compatible endpoint. The key is kept in this browser only and sent with each message to your own backend, which never stores it.
                {byok.server_key ? ' A key is also set in the server environment and is used when this is empty.' : ''}
              </p>
              <label className="field">
                <span>Base URL</span>
                <input type="url" value={key.base_url} onChange={(e) => setKey({ ...key, base_url: e.target.value })} placeholder="https://api.openai.com/v1" autoComplete="off" />
              </label>
              <label className="field">
                <span>API key</span>
                <input type="password" value={key.api_key} onChange={(e) => setKey({ ...key, api_key: e.target.value })} autoComplete="off" placeholder="Stays in this browser" />
              </label>
              <label className="field">
                <span>Model name</span>
                <input type="text" value={key.model} onChange={(e) => setKey({ ...key, model: e.target.value })} placeholder="The model your endpoint serves" autoComplete="off" />
              </label>
            </>
          ) : (
            <p className="quiet">This server uses the key from its environment; keys entered in the browser are turned off.</p>
          )}
        </section>

        <section>
          <h3>Account</h3>
          <label className="field">
            <span>Name</span>
            <input type="text" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
          </label>
          <p className="quiet">Signed in as {session.user.email}.</p>
        </section>

        {error ? <Notice kind="error">{error}</Notice> : null}
        <div className="modal-actions modal-actions-split">
          <span className="settings-links">
            <button type="button" className="link" onClick={onShortcuts}>
              Keyboard shortcuts
            </button>
            {config.demo || session.user.is_admin ? (
              <a className="link" href="#/admin">
                {config.demo ? 'Demo admin view' : 'Admin'}
              </a>
            ) : null}
          </span>
          <span>
            <span className="saved" role="status">
              {status}
            </span>{' '}
            <button type="submit" className="btn btn-primary">
              Save settings
            </button>
          </span>
        </div>
      </form>

      <section className="settings danger-zone">
        <h3>Sign out or leave</h3>
        <p>
          <button type="button" className="btn" onClick={() => onSignOut()}>
            <Icon name="logout" size={16} /> Log out
          </button>
        </p>
        <form className="inline-form" onSubmit={remove}>
          <label className="field">
            <span>Delete account: confirm with your password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          <button type="submit" className="btn btn-danger" disabled={!password}>
            Delete account
          </button>
        </form>
        <p className="quiet">Deleting removes your conversations, saved prompts and share links for good.</p>
        {deleteError ? <Notice kind="error">{deleteError}</Notice> : null}
      </section>
    </Modal>
  );
}
