import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { listEngines, runTurn } from '../engines/index.js';
import { Icon, IconButton, Notice, dayGroup, navigate, useCopied } from './ui.jsx';
import { EmptyState, Message } from './Thread.jsx';
import Composer from './Composer.jsx';
import EnginePicker, { useOnDevice } from './EnginePicker.jsx';
import { ConfirmDialog, InstructionsDialog, SettingsDialog, ShareDialog, ShortcutsDialog } from './Dialogs.jsx';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function Sidebar({ conversations, activeId, query, setQuery, searchRef, usage, user, loading, onNew, onPick, onSettings, onSignOut }) {
  const groups = useMemo(() => {
    const out = [];
    for (const conversation of conversations) {
      const label = dayGroup(conversation.updated_at);
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push(conversation);
    }
    return out;
  }, [conversations]);
  const share = usage ? Math.min(1, usage.used / usage.limit) : 0;

  return (
    <>
      <div className="side-top">
        <a className="brand" href="#/" onClick={onPick}>
          <span className="brand-rule" />
          Margin
        </a>
        <button type="button" className="btn btn-primary btn-block" onClick={onNew}>
          <Icon name="plus" size={17} /> New conversation
        </button>
        <label className="search">
          <span className="sr-only">Search conversations</span>
          <Icon name="search" size={16} />
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" maxLength={100} />
        </label>
      </div>
      <nav className="side-list" aria-label="Conversations">
        {groups.map((group) => (
          <section key={group.label}>
            <h2>{group.label}</h2>
            <ul>
              {group.items.map((conversation) => (
                <li key={conversation.id}>
                  <a href={`#/c/${conversation.id}`} className={conversation.id === activeId ? 'is-active' : ''} aria-current={conversation.id === activeId ? 'page' : undefined} onClick={onPick}>
                    {conversation.title || 'New conversation'}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!conversations.length && !loading ? (
          <p className="side-empty">{query ? `Nothing matches "${query}".` : 'No conversations yet. Your first one will appear here.'}</p>
        ) : null}
      </nav>
      <div className="side-foot">
        {usage ? (
          <div className="meter">
            <p>
              <span className="num">{usage.used}</span> of <span className="num">{usage.limit}</span> messages today
            </p>
            <progress max="1" value={share} aria-label="Messages used today" className={share >= 1 ? 'is-full' : ''} />
          </div>
        ) : null}
        <div className="side-user">
          <button type="button" className="user-btn" onClick={onSettings}>
            <span className="avatar" aria-hidden="true">
              {(user.name || user.email)[0].toUpperCase()}
            </span>
            <span className="user-name">
              {user.name || user.email}
              <small>Settings</small>
            </span>
          </button>
          <IconButton icon="logout" label="Log out" onClick={() => onSignOut()} />
        </div>
      </div>
    </>
  );
}

function TitleBar({ conversation, onMenu, onRename, onShare, onExport, onDelete, onInstructions }) {
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [value, setValue] = useState('');
  const menuRef = useRef(null);

  useEffect(() => {
    setEditing(false);
    setMenu(false);
  }, [conversation?.id]);

  useEffect(() => {
    if (!menu) return undefined;
    const close = (event) => !menuRef.current?.contains(event.target) && setMenu(false);
    const onKey = (event) => event.key === 'Escape' && setMenu(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  function startRename() {
    setValue(conversation.title);
    setEditing(true);
    setMenu(false);
  }

  function commit(event) {
    event.preventDefault();
    const next = value.trim();
    if (next && next !== conversation.title) onRename(next);
    setEditing(false);
  }

  const pick = (fn) => () => {
    setMenu(false);
    fn();
  };

  return (
    <header className="bar">
      <IconButton icon="menu" label="Open conversations" className="bar-menu" onClick={onMenu} />
      {!conversation ? (
        <p className="bar-title bar-title-quiet">New conversation</p>
      ) : editing ? (
        <form className="bar-rename" onSubmit={commit}>
          <label className="sr-only" htmlFor="rename-input">
            Conversation title
          </label>
          <input id="rename-input" autoFocus value={value} maxLength={80} onChange={(e) => setValue(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} />
        </form>
      ) : (
        <button type="button" className="bar-title" onClick={startRename} title="Rename">
          {conversation.title || 'New conversation'}
        </button>
      )}
      {conversation ? (
        <div className="bar-actions">
          <button type="button" className="btn btn-small bar-share" onClick={onShare}>
            <Icon name="share" size={16} />
            <span>{conversation.share_id ? 'Shared' : 'Share'}</span>
          </button>
          <div className="menu-anchor" ref={menuRef}>
            <IconButton icon="more" label="More actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} />
            {menu ? (
              <ul className="menu" role="menu">
                <li role="none">
                  <button type="button" role="menuitem" onClick={startRename}>
                    <Icon name="edit" size={16} /> Rename
                  </button>
                </li>
                <li role="none">
                  <button type="button" role="menuitem" onClick={pick(onInstructions)}>
                    <Icon name="lines" size={16} /> Instructions
                  </button>
                </li>
                <li role="none">
                  <button type="button" role="menuitem" onClick={pick(onShare)}>
                    <Icon name="share" size={16} /> Share
                  </button>
                </li>
                <li role="none">
                  <button type="button" role="menuitem" onClick={pick(onExport)}>
                    <Icon name="download" size={16} /> Export as markdown
                  </button>
                </li>
                <li role="none">
                  <button type="button" role="menuitem" className="is-danger" onClick={pick(onDelete)}>
                    <Icon name="trash" size={16} /> Delete
                  </button>
                </li>
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  );
}

function TurnActions({ message, isLast, busy, onRegenerate, onEdit }) {
  const [copied, copy] = useCopied();
  if (message.role === 'user') {
    return isLast && !busy ? (
      <div className="turn-actions">
        <button type="button" onClick={onEdit}>
          <Icon name="edit" size={15} /> Edit
        </button>
      </div>
    ) : null;
  }
  return (
    <div className="turn-actions">
      <button type="button" onClick={() => copy(message.content)}>
        <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? 'Copied' : 'Copy'}
      </button>
      {isLast && !busy ? (
        <button type="button" onClick={onRegenerate}>
          <Icon name="refresh" size={15} /> Regenerate
        </button>
      ) : null}
    </div>
  );
}

export default function ChatApp({ route, config, session, setSession, theme, setTheme, onSignOut, onAuthLost }) {
  const prefs = session.user.settings;
  const engines = useMemo(() => listEngines(config), [config]);
  const fallbackEngine = engines.some((e) => e.id === prefs.default_engine && e.available !== false) ? prefs.default_engine : 'mock';

  const [conversations, setConversations] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(null); // { conversation, messages } once it exists on the server
  const [draft, setDraft] = useState({ engine: fallbackEngine, system_prompt: prefs.default_system_prompt || '' });
  const [threadLoading, setThreadLoading] = useState(false);
  const [streaming, setStreaming] = useState(null); // { text, engine } while a reply is being written
  const [notice, setNotice] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);

  const abortRef = useRef(null);
  const activeId = useRef(null);
  const scroller = useRef(null);
  const pinned = useRef(true);
  const composer = useRef(null);
  const searchRef = useRef(null);
  const ondevice = useOnDevice();

  const conversation = active?.conversation || null;
  const messages = active?.messages || [];
  const engineId = conversation ? conversation.engine : draft.engine;
  const engine = engines.find((e) => e.id === engineId) || engines[0];
  const systemPrompt = conversation ? conversation.system_prompt : draft.system_prompt;
  const engineReady = engineId !== 'ondevice' || ondevice.status === 'ready';

  const fail = useCallback(
    (err) => {
      if (err?.status === 401) onAuthLost();
      else setNotice({ kind: 'error', text: err?.message || 'Something went wrong.' });
    },
    [onAuthLost],
  );

  const setUsage = useCallback((usage) => usage && setSession((s) => (s ? { ...s, usage } : s)), [setSession]);

  // ---- conversation list (with search)
  const refreshList = useCallback(
    async (q) => {
      try {
        const data = await api(`/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`);
        setConversations(data.conversations);
      } catch (err) {
        fail(err);
      }
      setListLoading(false);
    },
    [fail],
  );

  useEffect(() => {
    const timer = setTimeout(() => refreshList(query.trim()), query ? 180 : 0);
    return () => clearTimeout(timer);
  }, [query, refreshList]);

  // ---- open the conversation named in the address
  useEffect(() => {
    if (route.id === activeId.current) return;
    abortRef.current?.abort();
    activeId.current = route.id;
    setEditing(false);
    setNotice(null);
    if (!route.id) {
      setActive(null);
      setDraft({ engine: fallbackEngine, system_prompt: prefs.default_system_prompt || '' });
      composer.current?.focus();
      return;
    }
    let live = true;
    setThreadLoading(true);
    api(`/conversations/${route.id}`)
      .then((data) => {
        if (!live) return;
        pinned.current = true;
        setActive(data);
      })
      .catch((err) => {
        if (!live) return;
        if (err.status === 404) navigate('#/', { replace: true });
        else fail(err);
      })
      .finally(() => live && setThreadLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.id]);

  // ---- keep the newest text in view unless the reader scrolled up
  useEffect(() => {
    const node = scroller.current;
    if (node && pinned.current) node.scrollTop = node.scrollHeight;
  }, [messages, streaming]);

  const onScroll = () => {
    const node = scroller.current;
    pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
  };

  // ---- one turn: send, edit the last message, or regenerate
  const turn = useCallback(
    async (mode, content = '', attachments = []) => {
      if (streaming) return;
      setNotice(null);
      setEditing(false);
      let current = active?.conversation;
      let before = active?.messages || [];
      if (!current) {
        try {
          const created = await api('/conversations', { method: 'POST', body: { engine: draft.engine, system_prompt: draft.system_prompt } });
          current = created.conversation;
          before = [];
          activeId.current = current.id;
          navigate(`#/c/${current.id}`);
        } catch (err) {
          setText(content);
          fail(err);
          return;
        }
      }
      let history = before;
      if (mode === 'regenerate' && before[before.length - 1]?.role === 'assistant') history = before.slice(0, -1);
      if (mode === 'edit') history = before.slice(0, before.map((m) => m.role).lastIndexOf('user'));
      const shown = mode === 'regenerate' ? history : [...history, { id: 'pending', role: 'user', content, attachments: attachments.map((a) => ({ name: a.name })), status: 'complete' }];
      pinned.current = true;
      setActive({ conversation: current, messages: shown });
      setStreaming({ text: '', engine: current.engine });
      const controller = new AbortController();
      abortRef.current = controller;
      let failure = null;
      try {
        await runTurn({
          conversation: current,
          mode,
          content,
          attachments,
          history: history.map((m) => ({ role: m.role, content: m.content })),
          signal: controller.signal,
          onDelta: (piece) => setStreaming((s) => (s ? { ...s, text: s.text + piece } : s)),
          onMeta: (data) => {
            if (data?.usage) setUsage(data.usage);
            if (data?.title) setActive((a) => (a && a.conversation.id === current.id ? { ...a, conversation: { ...a.conversation, title: data.title } } : a));
          },
        });
      } catch (err) {
        if (err.name !== 'AbortError') failure = err;
      }
      if (controller.signal.aborted) await sleep(300); // give the server a beat to store the partial reply
      try {
        const fresh = await api(`/conversations/${current.id}`);
        if (activeId.current === current.id) setActive(fresh);
      } catch (err) {
        if (!failure) failure = err;
      }
      if (abortRef.current === controller) abortRef.current = null;
      setStreaming(null);
      if (failure) {
        if (failure.extra?.usage) setUsage(failure.extra.usage);
        if (failure.status && mode !== 'regenerate') setText(content); // refused before it was stored: hand the words back
        if (failure.code !== 'daily_cap') fail(failure);
      }
      refreshList(query.trim());
    },
    [active, draft, streaming, fail, setUsage, refreshList, query],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const startEdit = useCallback(() => {
    const last = [...messages].reverse().find((m) => m.role === 'user');
    if (!last || streaming) return;
    setText(last.content);
    setEditing(true);
    composer.current?.focus();
  }, [messages, streaming]);

  // ---- conversation changes
  const patch = useCallback(
    async (changes) => {
      if (!conversation) {
        setDraft((d) => ({ ...d, ...changes }));
        return;
      }
      try {
        const data = await api(`/conversations/${conversation.id}`, { method: 'PATCH', body: changes });
        setActive((a) => (a ? { ...a, conversation: data.conversation } : a));
        if (changes.title) refreshList(query.trim());
      } catch (err) {
        fail(err);
      }
    },
    [conversation, fail, refreshList, query],
  );

  async function exportMarkdown() {
    try {
      const body = await api(`/conversations/${conversation.id}/export.md`, { text: true });
      const url = URL.createObjectURL(new Blob([body], { type: 'text/markdown' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${(conversation.title || 'conversation').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'conversation'}.md`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({ kind: 'ok', text: `Exported as ${link.download}.` });
    } catch (err) {
      fail(err);
    }
  }

  async function removeConversation() {
    setDialog(null);
    try {
      await api(`/conversations/${conversation.id}`, { method: 'DELETE' });
      navigate('#/');
      refreshList(query.trim());
    } catch (err) {
      fail(err);
    }
  }

  const newConversation = useCallback(() => {
    setDrawer(false);
    setText('');
    navigate('#/');
    composer.current?.focus();
  }, []);

  // ---- keyboard shortcuts
  useEffect(() => {
    function onKey(event) {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setDrawer(true);
        setTimeout(() => searchRef.current?.focus(), 30);
      } else if (event.altKey && event.code === 'KeyN') {
        event.preventDefault();
        newConversation();
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        setDialog('engine');
      } else if (mod && event.key === '/') {
        event.preventDefault();
        setDialog('shortcuts');
      } else if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        if (abortRef.current) stop();
        else setDrawer(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newConversation, stop]);

  const lastIndex = messages.length - 1;
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');

  return (
    <div className={`shell${drawer ? ' drawer-open' : ''}`}>
      <aside className="side" aria-label="Sidebar">
        <Sidebar
          conversations={conversations}
          activeId={conversation?.id}
          query={query}
          setQuery={setQuery}
          searchRef={searchRef}
          usage={session.usage}
          user={session.user}
          loading={listLoading}
          onNew={newConversation}
          onPick={() => setDrawer(false)}
          onSettings={() => {
            setDrawer(false);
            setDialog('settings');
          }}
          onSignOut={onSignOut}
        />
      </aside>
      <button type="button" className="scrim" aria-label="Close conversations" tabIndex={drawer ? 0 : -1} onClick={() => setDrawer(false)} />

      <main className="main">
        <TitleBar
          conversation={conversation}
          onMenu={() => setDrawer(true)}
          onRename={(title) => patch({ title })}
          onShare={() => setDialog('share')}
          onExport={exportMarkdown}
          onDelete={() => setDialog('delete')}
          onInstructions={() => setDialog('instructions')}
        />
        <div className="scroll" ref={scroller} onScroll={onScroll}>
          <div className="column">
            {threadLoading && !messages.length ? (
              <p className="quiet thread-loading" role="status">
                Opening the conversation
              </p>
            ) : !conversation || (!messages.length && !streaming) ? (
              <EmptyState
                name={session.user.name}
                engine={engine}
                onPick={(prompt) => {
                  if (engineReady) turn('send', prompt);
                  else setText(prompt);
                }}
              />
            ) : (
              <div className="thread-list" aria-label="Conversation">
                {messages.map((message, index) => (
                  <Message
                    key={message.id}
                    message={message}
                    actions={
                      <TurnActions
                        message={message}
                        isLast={message.role === 'user' ? index === lastUserIndex : index === lastIndex}
                        busy={!!streaming || session.usage.used >= session.usage.limit}
                        onRegenerate={() => turn('regenerate')}
                        onEdit={startEdit}
                      />
                    }
                  />
                ))}
                {streaming ? <Message message={{ role: 'assistant', content: streaming.text, engine: streaming.engine, status: 'complete' }} streaming /> : null}
              </div>
            )}
            {notice ? (
              <Notice
                kind={notice.kind}
                action={
                  <button type="button" className="link" onClick={() => setNotice(null)}>
                    Dismiss
                  </button>
                }
              >
                {notice.text}
              </Notice>
            ) : null}
          </div>
        </div>
        <Composer
          ref={composer}
          text={text}
          setText={setText}
          streaming={!!streaming}
          engine={engine}
          engineReady={engineReady}
          hasInstructions={!!systemPrompt}
          limits={config.limits}
          usage={session.usage}
          editing={editing}
          onSend={(content, files) => {
            setText('');
            turn(editing ? 'edit' : 'send', content, files);
          }}
          onStop={stop}
          onOpenEngine={() => setDialog('engine')}
          onOpenInstructions={() => setDialog('instructions')}
          onCancelEdit={() => {
            setEditing(false);
            setText('');
          }}
          onEditLast={startEdit}
        />
      </main>

      {dialog === 'engine' ? <EnginePicker engines={engines} value={engineId} onChange={(id) => patch({ engine: id })} onClose={() => setDialog(null)} onOpenSettings={() => setDialog('settings')} /> : null}
      {dialog === 'instructions' ? <InstructionsDialog value={systemPrompt} presets={config.presets} onSave={(value) => patch({ system_prompt: value })} onClose={() => setDialog(null)} /> : null}
      {dialog === 'share' && conversation ? (
        <ShareDialog
          conversation={conversation}
          demo={config.demo}
          onChanged={(shareId) => setActive((a) => (a ? { ...a, conversation: { ...a.conversation, share_id: shareId } } : a))}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'delete' && conversation ? (
        <ConfirmDialog title="Delete this conversation?" body={`"${conversation.title || 'New conversation'}" and its share link will be removed for good.`} action="Delete" onConfirm={removeConversation} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'shortcuts' ? <ShortcutsDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'settings' ? (
        <SettingsDialog
          session={session}
          config={config}
          engines={engines}
          theme={theme}
          setTheme={setTheme}
          onSession={(next) => setSession(next)}
          onSignOut={onSignOut}
          onDeleted={() => onSignOut({ remote: false })}
          onShortcuts={() => setDialog('shortcuts')}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
