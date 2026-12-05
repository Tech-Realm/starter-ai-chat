// Dot-matrix field with slow wave lines running through it (canvas 2D, no video).
// ~30 fps cap, DPR capped at 1.5, paused off-screen and in hidden tabs.
// Under prefers-reduced-motion one still frame is drawn and nothing animates.

const WAVES = [
  { amp: 0.11, k: 1.6, speed: 0.16, phase: 0.0, y: 0.34 },
  { amp: 0.08, k: 2.3, speed: -0.11, phase: 1.7, y: 0.58 },
  { amp: 0.14, k: 1.1, speed: 0.07, phase: 3.1, y: 0.8 },
];

export function mountDotField(canvas, opts = {}) {
  const ctx = canvas && canvas.getContext('2d');
  if (!ctx) return () => {};
  const calmCenter = opts.calm ?? { x: 0.5, y: 0.46 };
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let w = 0, h = 0, gap = 18, raf = 0, last = 0, running = false, onScreen = true;
  const t0 = performance.now();

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    gap = w < 640 ? 22 : 18;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const draw = (now) => {
    const t = (now - t0) / 1000;
    ctx.clearRect(0, 0, w, h);
    const cx = w * calmCenter.x, cy = h * calmCenter.y, rx = w * 0.42, ry = h * 0.34;
    for (let y = gap / 2; y < h; y += gap) {
      for (let x = gap / 2; x < w; x += gap) {
        const u = x / w;
        let glow = 0;
        for (const wv of WAVES) {
          const ly = (wv.y + wv.amp * Math.sin(u * Math.PI * 2 * wv.k + t * wv.speed * 6 + wv.phase)) * h;
          const d = Math.abs(y - ly) / (gap * 1.6);
          glow = Math.max(glow, Math.exp(-d * d));
        }
        // Quieter behind the copy, so the headline always reads.
        const ex = (x - cx) / rx, ey = (y - cy) / ry;
        const calm = Math.min(1, 0.25 + 0.75 * Math.min(1, Math.sqrt(ex * ex + ey * ey)));
        const a = (0.06 + 0.5 * glow) * calm;
        ctx.fillStyle = `rgba(236,236,234,${a.toFixed(3)})`;
        const r = 0.7 + 0.9 * glow;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
  };

  const loop = (now) => {
    if (!running) return;
    if (now - last > 33) { last = now; draw(now); }
    raf = requestAnimationFrame(loop);
  };
  const update = () => {
    const on = onScreen && !document.hidden && !(reduce && reduce.matches);
    if (on && !running) { running = true; raf = requestAnimationFrame(loop); }
    else if (!on && running) { running = false; cancelAnimationFrame(raf); }
  };

  resize();
  draw(t0);
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => { resize(); draw(performance.now()); }) : null;
  if (ro) ro.observe(canvas);
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; update(); }) : null;
  if (io) io.observe(canvas);
  document.addEventListener('visibilitychange', update);
  if (reduce && reduce.addEventListener) reduce.addEventListener('change', update);
  update();
  return () => {
    running = false;
    cancelAnimationFrame(raf);
    if (ro) ro.disconnect();
    if (io) io.disconnect();
    document.removeEventListener('visibilitychange', update);
    if (reduce && reduce.removeEventListener) reduce.removeEventListener('change', update);
  };
}
