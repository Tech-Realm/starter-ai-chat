import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Icon, IconButton, untilText } from './ui.jsx';

const TEXT_TYPES = /\.(txt|md|markdown|json|csv|tsv|js|jsx|mjs|ts|tsx|py|rb|go|rs|java|c|h|cpp|cs|php|html|css|scss|xml|yaml|yml|toml|ini|sh|sql|log)$/i;
const ACCEPT = '.txt,.md,.markdown,.json,.csv,.tsv,.js,.jsx,.mjs,.ts,.tsx,.py,.rb,.go,.rs,.java,.c,.h,.cpp,.cs,.php,.html,.css,.scss,.xml,.yaml,.yml,.toml,.ini,.sh,.sql,.log,text/*';

const Composer = forwardRef(function Composer(
  { text, setText, onSend, onStop, streaming, engine, engineReady, onOpenEngine, onOpenInstructions, hasInstructions, limits, usage, editing, onCancelEdit, onEditLast },
  ref,
) {
  const area = useRef(null);
  const picker = useRef(null);
  const [files, setFiles] = useState([]);
  const [fileNote, setFileNote] = useState('');

  useImperativeHandle(ref, () => ({ focus: () => area.current?.focus() }));

  useEffect(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 200)}px`;
  }, [text]);

  const capped = usage && usage.used >= usage.limit;
  const over = text.length > limits.message_chars;
  const canSend = !streaming && !capped && !over && engineReady && text.trim().length > 0;

  function submit() {
    if (!canSend) return;
    onSend(text.trim(), files);
    setFiles([]);
    setFileNote('');
  }

  function onKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    } else if (event.key === 'ArrowUp' && !text && !editing) {
      onEditLast();
    } else if (event.key === 'Escape' && editing) {
      onCancelEdit();
    }
  }

  async function addFiles(event) {
    const picked = [...event.target.files];
    event.target.value = '';
    const next = [...files];
    let note = '';
    for (const file of picked) {
      if (next.length >= limits.attachments) {
        note = `You can attach up to ${limits.attachments} files per message.`;
        break;
      }
      if (file.type.startsWith('image/')) {
        note = 'Images are not supported: none of the engines here can read them. Attach text, markdown or code.';
        continue;
      }
      if (!file.type.startsWith('text/') && !TEXT_TYPES.test(file.name)) {
        note = `${file.name} does not look like a text file.`;
        continue;
      }
      const content = await file.text();
      if (content.includes(String.fromCharCode(0))) {
        note = `${file.name} is not plain text.`;
      } else if (content.length > limits.attachment_chars) {
        note = `${file.name} is too long (${content.length.toLocaleString()} characters; the cap is ${limits.attachment_chars.toLocaleString()}).`;
      } else {
        next.push({ name: file.name, text: content });
      }
    }
    setFiles(next);
    setFileNote(note);
  }

  if (capped) {
    return (
      <div className="composer-wrap">
        <div className="limit-card" role="status">
          <p className="limit-title">That is today's {usage.limit} messages</p>
          <p>
            The counter resets in {untilText(usage.resets_at)}. Your conversations stay here: you can still read, search, share and export them.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="composer-wrap">
      {!engineReady ? (
        <div className="composer-hint" role="status">
          <span>The on-device model is not loaded yet.</span>
          <button type="button" className="link" onClick={onOpenEngine}>
            Set it up
          </button>
        </div>
      ) : null}
      {editing ? (
        <div className="composer-hint">
          <span>Editing your last message. Sending replaces it and the reply after it.</span>
          <button type="button" className="link" onClick={onCancelEdit}>
            Cancel
          </button>
        </div>
      ) : null}
      {fileNote ? (
        <div className="composer-hint composer-hint-warn" role="alert">
          <span>{fileNote}</span>
          <button type="button" className="link" onClick={() => setFileNote('')}>
            Dismiss
          </button>
        </div>
      ) : null}
      <form
        className={`composer${over ? ' is-over' : ''}`}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {files.length ? (
          <ul className="chips composer-files">
            {files.map((file, index) => (
              <li key={index} className="chip">
                <Icon name="clip" size={14} />
                {file.name}
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((_, i) => i !== index))}>
                  <Icon name="close" size={13} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <label className="sr-only" htmlFor="composer-text">
          Message
        </label>
        <textarea
          id="composer-text"
          ref={area}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={engine?.id === 'mock' ? 'Ask the demo assistant' : 'Write a message'}
          enterKeyHint="send"
        />
        <div className="composer-bar">
          <input ref={picker} type="file" className="sr-only" tabIndex={-1} multiple accept={ACCEPT} onChange={addFiles} aria-label="Attach text files" />
          <IconButton icon="clip" label="Attach text, markdown or code files" onClick={() => picker.current?.click()} disabled={!!editing} />
          <button type="button" className="pill" onClick={onOpenEngine} aria-haspopup="dialog">
            <Icon name={engine?.id === 'ondevice' ? 'chip' : engine?.id === 'byok' ? 'key' : 'script'} size={15} />
            <span className="pill-main">{engine?.name}</span>
            <span className="pill-tag">{engine?.tag}</span>
          </button>
          <button type="button" className={`pill pill-quiet${hasInstructions ? ' is-on' : ''}`} onClick={onOpenInstructions} aria-haspopup="dialog">
            <Icon name="lines" size={15} />
            <span className="pill-main">Instructions</span>
            {hasInstructions ? <span className="pill-dot" aria-label="set" /> : null}
          </button>
          <span className="composer-space" />
          {text.length > limits.message_chars * 0.8 ? (
            <span className={`count${over ? ' is-over' : ''}`} aria-live="polite">
              {text.length.toLocaleString()} / {limits.message_chars.toLocaleString()}
            </span>
          ) : null}
          {streaming ? (
            <button type="button" className="send is-stop" onClick={onStop} aria-label="Stop writing">
              <Icon name="stop" size={20} />
            </button>
          ) : (
            <button type="submit" className="send" disabled={!canSend} aria-label={editing ? 'Resend edited message' : 'Send message'}>
              <Icon name="send" size={20} />
            </button>
          )}
        </div>
      </form>
      <p className="composer-foot">
        {engine?.id === 'mock' ? 'Demo assistant: scripted replies, not a real model.' : engine?.id === 'ondevice' ? 'On-device model: small and private. Check anything important.' : 'Replies come from your own endpoint.'}
      </p>
    </div>
  );
});

export default Composer;
