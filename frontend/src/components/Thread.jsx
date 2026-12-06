import { memo, useMemo } from 'react';
import { renderMarkdown, tokens } from '../markdown.js';
import { ENGINES } from '../engines/index.js';
import { Icon, useCopied } from './ui.jsx';

function CodeBlock({ lang, value }) {
  const [copied, copy] = useCopied();
  return (
    <figure className="code">
      <figcaption>
        <span>{lang || 'text'}</span>
        <button type="button" className="code-copy" onClick={() => copy(value)}>
          <Icon name={copied ? 'check' : 'copy'} size={15} />
          {copied ? 'Copied' : 'Copy'}
        </button>
      </figcaption>
      <pre tabIndex={0}>
        <code>{tokens(value, lang)}</code>
      </pre>
    </figure>
  );
}

const MD_OPTIONS = { CodeBlock };

// One turn. Assistant replies are typeset prose hanging off a rule in the margin; your own turns are compact notes.
function MessageView({ message, streaming = false, actions = null }) {
  const body = useMemo(() => (message.role === 'assistant' ? renderMarkdown(message.content, MD_OPTIONS) : null), [message.role, message.content]);
  const engine = ENGINES[message.engine];
  if (message.role === 'user') {
    return (
      <div className="turn turn-user">
        <div className="turn-user-body">
          <p className="sr-only">You said:</p>
          <div className="user-text">{message.content}</div>
          {message.attachments?.length ? (
            <ul className="chips">
              {message.attachments.map((file, index) => (
                <li key={index} className="chip">
                  <Icon name="clip" size={14} />
                  {file.name}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {actions}
      </div>
    );
  }
  return (
    <div className={`turn turn-assistant${streaming ? ' is-streaming' : ''}`}>
      <p className="turn-label">
        <span>{engine ? engine.name : 'Assistant'}</span>
        {engine ? <span className="turn-tag">{engine.tag}</span> : null}
        {message.status === 'stopped' ? <span className="turn-tag turn-tag-warn">stopped</span> : null}
        {message.status === 'error' ? <span className="turn-tag turn-tag-warn">interrupted</span> : null}
      </p>
      <div className="prose" aria-live={streaming ? 'off' : undefined}>
        {body}
        {streaming && !message.content ? <p className="thinking">Writing</p> : null}
        {streaming ? <span className="caret" aria-hidden="true" /> : null}
      </div>
      {actions}
    </div>
  );
}

export const Message = memo(MessageView);

const STARTERS = [
  { title: 'Show me what you can render', note: 'Markdown, a table and code' },
  { title: 'How does this app work?', note: 'A tour of the moving parts' },
  { title: 'Write a debounce function', note: 'Code with a copy button' },
  { title: 'Compare the three engines', note: 'Scripted, on-device, your key' },
];

export function EmptyState({ name, engine, onPick }) {
  return (
    <div className="empty">
      <p className="eyebrow">New conversation</p>
      <h1>
        What are you working through{name ? <>, <span className="empty-name">{name}</span></> : null}?
      </h1>
      <p className="lead">
        {engine?.id === 'mock'
          ? 'You are talking to the demo assistant, a scripted mock. It shows off the app; it does not think. Pick a prompt to see it stream.'
          : `Engine: ${engine?.name}. Ask anything, or start from a prompt.`}
      </p>
      <ul className="starters">
        {STARTERS.map((starter) => (
          <li key={starter.title}>
            <button type="button" onClick={() => onPick(starter.title)}>
              <span className="starter-title">{starter.title}</span>
              <span className="starter-note">{starter.note}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
