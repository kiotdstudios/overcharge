import { drawPanel, text as hudText } from './hud-kit.js';
// Small, non-blocking achievement ledger. Gameplay remains authoritative even
// when persistence is unavailable or the display is disabled for tests.
export const ACHIEVEMENTS = Object.freeze([
  // egg: true = an Easter egg. It is shown as the objective-style card for `seconds` (6 to 9), not as the small toast.
  { id: 'good_neighbor', title: 'GOOD NEIGHBOR', text: 'Restore power for the tenant.', egg: true, seconds: 8, icon: 'assets/ui/achievements/good_neighbor.png' },
]);

export const ACHIEVEMENT_STORAGE_KEY = 'overcharge.achievements.v1';

export function createAchievements({ storage, search = globalThis.location?.search || '', catalogue = ACHIEVEMENTS, resetOnLoad = false } = {}) {
  if (storage === undefined) {
    try { storage = globalThis.localStorage; } catch { storage = null; }
  }
  const mode = new URLSearchParams(search).get('achievements');
  const disabled = mode === 'off';
  // ?achievements=reset forgets what was earned, so an Easter egg can be
  // tested again. resetOnLoad does the same thing unconditionally, on every
  // single construction (i.e. every page load) rather than needing the query
  // param — see main.js's _TESTING_RESET_ACHIEVEMENTS: Chief wants testers to
  // see the unlock every time they replay during the pre-release testing
  // phase, instead of it getting stuck earned after their first visit.
  if (mode === 'reset' || resetOnLoad) { try { storage?.removeItem(ACHIEVEMENT_STORAGE_KEY); } catch { /* blocked storage */ } }
  const byId = new Map(catalogue.map(a => [a.id, a]));
  let saved = [];
  if (!disabled) {
    try {
      const data = JSON.parse(storage?.getItem(ACHIEVEMENT_STORAGE_KEY) || '[]');
      if (Array.isArray(data)) saved = data.filter(id => byId.has(id));
    } catch { /* Private mode or blocked storage: memory-only. */ }
  }
  const earned = new Set(saved);
  const queue = [];
  let current = null;
  let remaining = 0;

  function unlock(id) {
    if (disabled || !byId.has(id) || earned.has(id)) return false;
    earned.add(id);
    queue.push(byId.get(id));
    try { storage?.setItem(ACHIEVEMENT_STORAGE_KEY, JSON.stringify([...earned])); }
    catch { /* A blocked write never blocks the unlock. */ }
    return true;
  }

  function update(dt) {
    if (disabled) return;
    remaining -= dt;
    if ((!current || remaining <= 0) && queue.length) {
      current = queue.shift();
      remaining = current.seconds || 3;
      return current;
    }
    if (remaining <= 0) current = null;
    return null;
  }

  function draw(ctx, width) {
    if (!current || disabled || current.egg) return;   // Easter eggs draw as the top-right card (ui.js)
    const w = Math.min(300, width - 20), x = Math.round((width - w) / 2), y = 12;
    ctx.save();
    // same panel and pixel face as the rest of the HUD (hud-kit.js, UI overhaul 2026-12-25)
    drawPanel(ctx, x, y, w, 40, { fill: 'rgba(8,10,26,0.94)', accent: '#ffc651', glow: 4 });
    ctx.fillStyle = '#ffc651';
    ctx.fillRect(x + 10, y + 10, 14, 20);
    ctx.fillStyle = '#111827';
    ctx.fillRect(x + 15, y + 14, 4, 12);
    hudText(ctx, 'ACHIEVEMENT', x + w - 10, y + 14, { color: '#8a6326', align: 'right' });
    hudText(ctx, current.title, x + 34, y + 18, { bold: true, color: '#f5efff' });
    hudText(ctx, current.text, x + 34, y + 32, { color: '#a9c9db' });
    ctx.restore();
  }

  return {
    unlock, update, draw,
    has: id => earned.has(id),
    get list() { return catalogue.map(a => ({ ...a, earned: earned.has(a.id) })); },
    get current() { return current; },
    get queued() { return queue.length; },
    get disabled() { return disabled; },
  };
}
