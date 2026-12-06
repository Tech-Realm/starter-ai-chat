import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Notice, appUrl } from './ui.jsx';

const COPY = {
  login: { title: 'Welcome back', lead: 'Sign in to pick up your conversations.', action: 'Sign in' },
  signup: { title: 'Create your account', lead: 'One account keeps your conversations, prompts and settings together.', action: 'Create account' },
  forgot: { title: 'Reset your password', lead: 'Enter your email and we will prepare a reset link.', action: 'Get reset link' },
  reset: { title: 'Choose a new password', lead: 'Pick something you do not use elsewhere.', action: 'Save new password' },
};

export default function Auth({ route, demo, onSignedIn }) {
  const mode = route.name;
  const copy = COPY[mode];
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    setError('');
    setResult(null);
    setPassword('');
  }, [mode]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'login') onSignedIn(await api('/auth/login', { method: 'POST', body: { email, password } }));
      else if (mode === 'signup') onSignedIn(await api('/auth/signup', { method: 'POST', body: { email, password, name } }));
      else if (mode === 'forgot') setResult(await api('/auth/reset/request', { method: 'POST', body: { email } }));
      else {
        await api('/auth/reset/confirm', { method: 'POST', body: { token: route.token, password } });
        setResult({ done: true });
      }
    } catch (err) {
      setError(err.status === 429 && err.extra.retry_after ? `${err.message} (about ${Math.ceil(err.extra.retry_after / 60)} min)` : err.message);
    }
    setBusy(false);
  }

  return (
    <main className="auth">
      <section className="auth-side" aria-hidden="true">
        <p className="brand brand-large">
          <span className="brand-rule" />
          Margin
        </p>
        <p className="auth-quote">A quiet place to think out loud with a model.</p>
        <ul className="auth-points">
          <li>Streaming replies with stop, regenerate and edit</li>
          <li>Three engines: scripted demo, on-device, your own key</li>
          <li>History, search, share links and exports</li>
        </ul>
      </section>
      <section className="auth-main">
        <form className="auth-form" onSubmit={submit} noValidate>
          <p className="brand brand-small">
            <span className="brand-rule" />
            Margin
          </p>
          <h1>{copy.title}</h1>
          <p className="lead">{copy.lead}</p>
          {demo?.demo && mode === 'signup' ? <Notice kind="warn">Demo: data resets every 24 hours. Do not enter real personal data. A made-up email works.</Notice> : null}
          {error ? <Notice kind="error">{error}</Notice> : null}

          {result?.done ? (
            <Notice kind="ok" action={<a className="btn btn-primary" href="#/login">Sign in</a>}>
              Your password is changed. Every device was signed out.
            </Notice>
          ) : result ? (
            <div className="reset-result">
              <Notice kind="ok">{result.message}</Notice>
              {result.demo_notice ? (
                <div className="mailbox">
                  <p className="mailbox-note">{result.demo_notice}</p>
                  {result.reset_token ? (
                    <>
                      <p className="mailbox-line">Subject: Reset your Margin password</p>
                      <a className="mailbox-link" href={`#/reset/${result.reset_token}`}>
                        {appUrl(`#/reset/${result.reset_token}`)}
                      </a>
                    </>
                  ) : (
                    <p className="mailbox-line">No account uses that address, so no email would be sent.</p>
                  )}
                </div>
              ) : null}
            </div>
          ) : (
            <>
              {mode === 'signup' ? (
                <label className="field">
                  <span>Name</span>
                  <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} placeholder="What should we call you?" />
                </label>
              ) : null}
              {mode !== 'reset' ? (
                <label className="field">
                  <span>Email</span>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required maxLength={254} placeholder="you@example.com" />
                </label>
              ) : null}
              {mode !== 'forgot' ? (
                <label className="field">
                  <span>{mode === 'reset' ? 'New password' : 'Password'}</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    required
                    minLength={8}
                    maxLength={200}
                    placeholder={mode === 'login' ? '' : 'At least 8 characters'}
                  />
                </label>
              ) : null}
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'One moment' : copy.action}
              </button>
            </>
          )}

          <p className="auth-links">
            {mode === 'login' ? (
              <>
                <a href="#/signup">Create an account</a>
                <a href="#/forgot">Forgot password?</a>
              </>
            ) : (
              <a href="#/login">Back to sign in</a>
            )}
          </p>
        </form>
      </section>
    </main>
  );
}
