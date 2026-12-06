import { useCallback, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import { applyTheme, navigate, storedTheme, untilText, useRoute } from './components/ui.jsx';
import Auth from './components/Auth.jsx';
import ChatApp from './components/ChatApp.jsx';
import SharePage from './components/SharePage.jsx';
import Admin from './components/Admin.jsx';

function DemoBanner({ demo }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  if (!demo?.demo) return null;
  return (
    <div className="demo-banner" role="note">
      <strong>Demo:</strong> data resets every 24 hours. Do not enter real personal data.
      {demo.next_reset_at ? <span className="demo-banner-time"> Next reset in {untilText(demo.next_reset_at)}.</span> : null}
    </div>
  );
}

export default function App() {
  const route = useRoute();
  const [config, setConfig] = useState(null);
  const [demo, setDemo] = useState(null);
  const [session, setSession] = useState(null); // { user, usage }
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState('');
  const [theme, setThemeState] = useState(storedTheme);

  const setTheme = useCallback((value) => {
    setThemeState(value);
    applyTheme(value);
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme(storedTheme());
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const boot = useCallback(async () => {
    setBooting(true);
    setBootError('');
    try {
      const [cfg, demoInfo] = await Promise.all([api('/config'), api('/demo')]);
      setConfig(cfg);
      setDemo(demoInfo);
      if (getToken()) {
        try {
          const me = await api('/me');
          setSession(me);
          if (me.user.settings.theme) setTheme(me.user.settings.theme);
        } catch (err) {
          if (err.status === 401) setToken('');
          else throw err;
        }
      }
    } catch (err) {
      setBootError(err.message || 'Could not start.');
    }
    setBooting(false);
  }, [setTheme]);

  useEffect(() => {
    boot();
  }, [boot]);

  const signIn = useCallback(
    (payload) => {
      setToken(payload.token);
      setSession({ user: payload.user, usage: payload.usage });
      if (payload.user.settings.theme) setTheme(payload.user.settings.theme);
      navigate('#/');
    },
    [setTheme],
  );

  const signOut = useCallback(async ({ remote = true } = {}) => {
    if (remote) await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setToken('');
    setSession(null);
    navigate('#/login');
  }, []);

  // A 401 anywhere (expired session, demo reset) drops back to the sign-in screen.
  const onAuthLost = useCallback(() => signOut({ remote: false }), [signOut]);

  const authRoute = ['login', 'signup', 'forgot', 'reset'].includes(route.name);
  useEffect(() => {
    if (booting || bootError) return;
    if (!session && !authRoute && route.name !== 'share') navigate('#/login', { replace: true });
    if (session && authRoute) navigate('#/', { replace: true });
  }, [booting, bootError, session, authRoute, route.name]);

  let view = null;
  if (booting) {
    view = (
      <div className="boot" role="status">
        <span className="boot-mark" aria-hidden="true" />
        Opening Margin
      </div>
    );
  } else if (bootError) {
    view = (
      <div className="boot" role="alert">
        <p>{bootError}</p>
        <button type="button" className="btn" onClick={boot}>
          Try again
        </button>
      </div>
    );
  } else if (route.name === 'share') {
    view = <SharePage id={route.id} signedIn={!!session} />;
  } else if (!session) {
    view = authRoute ? <Auth route={route} demo={demo} onSignedIn={signIn} /> : null;
  } else if (route.name === 'admin') {
    view = <Admin session={session} onAuthLost={onAuthLost} />;
  } else if (!authRoute) {
    view = <ChatApp route={route} config={config} session={session} setSession={setSession} theme={theme} setTheme={setTheme} onSignOut={signOut} onAuthLost={onAuthLost} />;
  }

  return (
    <div className="app">
      <DemoBanner demo={demo} />
      {view}
    </div>
  );
}
