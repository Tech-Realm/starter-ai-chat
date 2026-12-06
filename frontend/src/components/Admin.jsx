import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { engineLabel } from '../engines/index.js';
import { Notice } from './ui.jsx';

const STAT_LABELS = { users: 'Accounts', conversations: 'Conversations', messages: 'Messages stored', messages_today: 'Messages today', share_links: 'Share links' };

export default function Admin({ session, onAuthLost }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api('/admin/overview')
      .then(setData)
      .catch((err) => (err.status === 401 ? onAuthLost() : setError(err.message)));
  }, [onAuthLost]);

  useEffect(load, [load]);

  async function remove(user) {
    setError('');
    try {
      await api(`/admin/users/${user.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="admin">
      <header className="share-head">
        <a className="brand" href="#/">
          <span className="brand-rule" />
          Margin
        </a>
        <a className="btn" href="#/">
          Back to chat
        </a>
      </header>
      <h1>{data?.read_only ? 'Demo admin' : 'Admin'}</h1>
      {data?.read_only ? <Notice kind="warn">Read-only view for the demo: emails are masked and nothing can be changed. In your own deployment the admin can remove accounts here.</Notice> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}
      {!data && !error ? <p className="quiet" role="status">Loading</p> : null}
      {data ? (
        <>
          <dl className="stats">
            {Object.entries(STAT_LABELS).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{data.stats[key].toLocaleString()}</dd>
              </div>
            ))}
          </dl>
          <h2>Replies by engine</h2>
          {Object.keys(data.by_engine).length ? (
            <ul className="plain-list">
              {Object.entries(data.by_engine).map(([engine, count]) => (
                <li key={engine}>
                  <span>{engineLabel(engine)}</span>
                  <span className="num">{count.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="quiet">No replies yet.</p>
          )}
          <h2>Latest accounts</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Email</th>
                  <th scope="col">Joined</th>
                  <th scope="col" className="align-right">Conversations</th>
                  {!data.read_only ? <th scope="col"><span className="sr-only">Actions</span></th> : null}
                </tr>
              </thead>
              <tbody>
                {data.users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.email}</td>
                    <td>{new Date(user.created_at * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td className="align-right num">{user.conversations}</td>
                    {!data.read_only ? (
                      <td className="align-right">
                        {user.id !== session.user.id ? (
                          <button type="button" className="btn btn-small btn-danger" onClick={() => remove(user)}>
                            Remove
                          </button>
                        ) : (
                          <span className="quiet">you</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </main>
  );
}
