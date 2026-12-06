// Small shared pieces: icons, the modal, the hash router and a few formatters.
import { useEffect, useRef, useState } from 'react';

const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  plus: 'M12 5v14M5 12h14',
  send: 'M12 19V5M6 11l6-6 6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM20 20l-4.6-4.6',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
  refresh: 'M20 11a8 8 0 1 0-2.3 6.2M20 4v7h-7',
  clip: 'M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4L15 7',
  settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  download: 'M12 4v11M8 11l4 4 4-4M5 19h14',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  chip: 'M8 7h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  key: 'M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM11 12l8-8M15.500 7.500l3 3',
  script: 'M7 4h8l3 3v13H7zM10 11h5M10 15h5',
  lines: 'M4 6h16M4 12h11M4 18h7',
  logout: 'M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4M14 8l4 4-4 4M18 12H9',
  chevron: 'M6 9l6 6 6-6',
  copy: 'M10 9h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM5 15V5a1 1 0 0 1 1-1h9',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  keyboard: 'M4 7h16a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM7 10.500h.01M11 10.500h.01M15 10.500h.01M8 14h8',
};

export function Icon({ name, size = 18 }) {
  if (name === 'stop') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 2.6 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconButton({ icon, label, className = '', ...props }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...props}>
      <Icon name={icon} />
    </button>
  );
}

// Native <dialog>: focus is trapped and Escape closes it without extra code.
export function Modal({ title, onClose, children, wide = false, sheet = true }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    if (node && !node.open) node.showModal();
    return () => node?.open && node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal${wide ? ' modal-wide' : ''}${sheet ? ' modal-sheet' : ''}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="modal-body">
        <header className="modal-head">
          <h2>{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Notice({ kind = 'info', children, action }) {
  return (
    <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <div>{children}</div>
      {action}
    </div>
  );
}

// ---------------------------------------------------------------- routing (hash based, so the build works from any sub-path)

export function parseRoute(hash) {
  const [name = '', arg = ''] = hash.replace(/^#\/?/, '').split('/');
  if (name === 'c' && arg) return { name: 'chat', id: arg };
  if (name === 's' && arg) return { name: 'share', id: arg };
  if (name === 'reset' && arg) return { name: 'reset', token: arg };
  if (['login', 'signup', 'forgot', 'admin'].includes(name)) return { name };
  return { name: 'chat', id: null };
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export function navigate(hash, { replace = false } = {}) {
  if (replace) {
    window.history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = hash;
  }
}

export function appUrl(hash) {
  return `${window.location.origin}${window.location.pathname}${hash}`;
}

// ---------------------------------------------------------------- theme

const THEME_KEY = 'margin.theme';

export function storedTheme() {
  const value = localStorage.getItem(THEME_KEY);
  return ['light', 'dark', 'system'].includes(value) ? value : 'system';
}

export function applyTheme(theme) {
  localStorage.setItem(THEME_KEY, theme);
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

// ---------------------------------------------------------------- formatters

export function untilText(epochSeconds) {
  const minutes = Math.max(0, Math.round((epochSeconds * 1000 - Date.now()) / 60000));
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

export function dayGroup(epochSeconds) {
  const days = Math.floor((new Date().setHours(24, 0, 0, 0) - epochSeconds * 1000) / 86400000);
  if (days <= 0) return 'Today';
  if (days < 7) return 'This week';
  return 'Earlier';
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function useCopied() {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    copied,
    async (text) => {
      if (await copyText(text)) {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1600);
      }
    },
  ];
}
