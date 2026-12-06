import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Hosts the on-device engine downloads from, and nothing else:
// model weights (huggingface.co, which redirects to its *.hf.co CDN) and the WebGPU model library (raw.githubusercontent.com).
const ONDEVICE_HOSTS = ['https://huggingface.co', 'https://*.hf.co', 'https://raw.githubusercontent.com'];

function buildCsp(env) {
  const ondevice = env.VITE_ONDEVICE !== '0';
  const connect = ["'self'"];
  if (env.VITE_API_URL) connect.push(new URL(env.VITE_API_URL).origin);
  if (ondevice) connect.push(...ONDEVICE_HOSTS);
  return [
    "default-src 'self'",
    `script-src 'self'${ondevice ? " 'wasm-unsafe-eval'" : ''}`,
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

// Writes the Content-Security-Policy into index.html (meta) and dist/_headers (Cloudflare Pages), from one source.
function cspPlugin(env) {
  const csp = buildCsp(env);
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: [
          '/*',
          `  Content-Security-Policy: ${csp}; frame-ancestors 'none'`,
          '  X-Content-Type-Options: nosniff',
          '  Referrer-Policy: strict-origin-when-cross-origin',
          '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
          '  X-Frame-Options: DENY',
          '',
          '/assets/*',
          '  Cache-Control: public, max-age=31536000, immutable',
          '',
        ].join('\n'),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('VITE_'))) };
  const api = `http://127.0.0.1:${process.env.API_PORT || 8340}`;
  return {
    base: './',
    plugins: [react(), cspPlugin(env)],
    server: { host: '127.0.0.1', port: Number(process.env.PORT) || 5340, strictPort: true, proxy: { '/api': api } },
    build: { target: 'es2022', chunkSizeWarningLimit: 6500 },
  };
});
