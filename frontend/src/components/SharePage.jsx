import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Message } from './Thread.jsx';
import { Notice } from './ui.jsx';

// The read-only snapshot behind a share link.
export default function SharePage({ id, signedIn }) {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    // Shared pages should never be indexed.
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  useEffect(() => {
    let live = true;
    setState({ loading: true });
    api(`/share/${encodeURIComponent(id)}`)
      .then((data) => live && setState({ data }))
      .catch((error) => live && setState({ error }));
    return () => {
      live = false;
    };
  }, [id]);

  return (
    <main className="share">
      <header className="share-head">
        <a className="brand" href="#/">
          <span className="brand-rule" />
          Margin
        </a>
        <span className="tag">Read-only snapshot</span>
      </header>
      {state.loading ? (
        <p className="quiet" role="status">Loading the conversation</p>
      ) : state.error ? (
        <div className="share-empty">
          <h1>{state.error.code === 'share_owner_only' ? 'Public share links are off in the demo' : 'This link is not available'}</h1>
          <p>
            {state.error.code === 'share_owner_only'
              ? 'In the demo, a shared page can only be opened by the person who made it, so nothing a visitor types is shown to anyone else.'
              : state.error.message}
          </p>
          <a className="btn btn-primary" href={signedIn ? '#/' : '#/login'}>
            {signedIn ? 'Back to your conversations' : 'Sign in'}
          </a>
        </div>
      ) : (
        <article className="share-thread">
          {state.data.owner_only ? <Notice kind="warn">Public share links are off in the demo. Only you can see this page; when you run Margin yourself, this is a public link you can revoke.</Notice> : null}
          <h1>{state.data.title}</h1>
          <p className="quiet">Shared on {new Date(state.data.created_at * 1000).toLocaleDateString(undefined, { dateStyle: 'long' })}. Later messages are not included.</p>
          <div className="thread-list">
            {state.data.messages.map((message, index) => (
              <Message key={index} message={message} />
            ))}
          </div>
          <p className="share-foot">
            <a className="btn" href="#/">
              {signedIn ? 'Back to your conversations' : 'Start your own conversation'}
            </a>
          </p>
        </article>
      )}
    </main>
  );
}
