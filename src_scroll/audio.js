// audio.js - the audio bus: one AudioContext, a master gain, an effects bus and procedural sounds.
//
// v1 (GDD section 9) asked for "tactile sound design: hums, crackles, capacitor whines, power-down
// thumps, relay clicks, and escalating audio feedback as the player approaches maximum charge."
// Until now the only sound was a footstep (footsteps.js, which keeps its own context).
//
// Everything is synthesised, so there are no audio files to ship, and nothing here touches
// gameplay: it listens to juice.js events (createJuice().on(audio.handle)).
//
// The context is injected so tests can run without a browser. Browsers refuse to start audio before
// a user gesture, so unlock() is called from the first key press; until then every call is a no-op.

export function createAudio(opts = {}) {
  const makeContext = opts.contextFactory || (() => {
    const C = globalThis.AudioContext || globalThis.webkitAudioContext;
    return C ? new C() : null;
  });
  const state = { ctx: null, master: null, sfx: null, noise: null, enabled: opts.enabled !== false,
                  volume: opts.volume ?? 0.55, loops: new Map(), played: 0 };

  function unlock() {
    if (!state.enabled) return false;
    if (!state.ctx) {
      const ctx = makeContext();
      if (!ctx) return false;
      state.ctx = ctx;
      state.master = ctx.createGain();
      state.master.gain.value = state.volume;
      state.master.connect(ctx.destination);
      state.sfx = ctx.createGain();
      state.sfx.gain.value = 1;
      state.sfx.connect(state.master);
      // one second of white noise, reused by every noise-based sound
      const len = ctx.sampleRate || 44100;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100);
      const data = buf.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < len; i++) { seed = (seed * 16807) % 2147483647; data[i] = (seed / 2147483647) * 2 - 1; }
      state.noise = buf;
    }
    if (state.ctx.state === 'suspended') state.ctx.resume?.();
    return true;
  }

  const ready = () => state.enabled && state.ctx && state.ctx.state !== 'closed';
  const now = () => state.ctx.currentTime;

  // ---- building blocks ----------------------------------------------------------------
  // A tone that sweeps f0 -> f1 over dur, with a fast attack and an exponential release.
  function tone({ type = 'sine', f0, f1 = f0, dur = 0.15, vol = 0.1, at = 0, attack = 0.005, dest }) {
    const ctx = state.ctx, t = now() + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || state.sfx);
    o.start(t); o.stop(t + dur + 0.02);
  }
  // Filtered noise: crackle, thud body, sparkle.
  function noise({ filter = 'lowpass', f0 = 800, f1 = f0, dur = 0.1, vol = 0.1, at = 0, q = 1, dest }) {
    const ctx = state.ctx, t = now() + at;
    const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = state.noise;
    fl.type = filter; fl.Q.value = q;
    fl.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) fl.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(dest || state.sfx);
    s.start(t); s.stop(t + dur + 0.02);
  }

  // ---- the sounds (name -> recipe). Volumes are deliberately low; the master scales them. ----
  const SOUNDS = {
    jump: () => tone({ type: 'sine', f0: 300, f1: 520, dur: 0.09, vol: 0.06 }),
    land: ({ fallSpeed = 300 } = {}) => {
      const k = Math.min(1, Math.max(0.15, (fallSpeed - 120) / 600));        // soft hop .. heavy drop
      tone({ type: 'sine', f0: 110, f1: 45, dur: 0.16, vol: 0.18 * k });
      noise({ filter: 'lowpass', f0: 900, f1: 150, dur: 0.12, vol: 0.12 * k });
    },
    'gate-open': () => {
      tone({ type: 'sine', f0: 160, f1: 760, dur: 0.55, vol: 0.12 });
      tone({ type: 'triangle', f0: 80, f1: 50, dur: 0.35, vol: 0.2 });
      noise({ filter: 'highpass', f0: 2500, f1: 6000, dur: 0.4, vol: 0.05, at: 0.08 });
      tone({ type: 'sine', f0: 880, f1: 1320, dur: 0.3, vol: 0.05, at: 0.3 });
    },
    checkpoint: () => { tone({ type: 'triangle', f0: 660, dur: 0.12, vol: 0.08 }); tone({ type: 'triangle', f0: 880, dur: 0.2, vol: 0.08, at: 0.09 }); },
    'chest-open': () => [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 0.18, vol: 0.07, at: i * 0.07 })),
    // the power-down thump: a drained lamp
    'source-dry': () => { tone({ type: 'sine', f0: 240, f1: 55, dur: 0.38, vol: 0.14 }); noise({ filter: 'bandpass', f0: 1800, f1: 300, dur: 0.25, vol: 0.06, q: 4 }); },
    hurt: () => { tone({ type: 'sawtooth', f0: 220, f1: 70, dur: 0.22, vol: 0.12 }); noise({ filter: 'bandpass', f0: 2200, f1: 500, dur: 0.18, vol: 0.1, q: 2 }); },
    'relay-click': () => noise({ filter: 'highpass', f0: 3000, dur: 0.025, vol: 0.08 }),
    // Projectiles (projectile-fx.js events). `pitch` is a small per-shot jitter so repeats never sound identical.
    'bolt-fire': ({ pitch = 1 } = {}) => {
      tone({ type: 'square', f0: 900 * pitch, f1: 1700 * pitch, dur: 0.07, vol: 0.035 });
      noise({ filter: 'highpass', f0: 4200, f1: 2400, dur: 0.06, vol: 0.04 });
    },
    'bolt-wall': ({ pitch = 1 } = {}) => {
      noise({ filter: 'bandpass', f0: 2800 * pitch, f1: 600, dur: 0.13, vol: 0.07, q: 3 });
      tone({ type: 'triangle', f0: 320 * pitch, f1: 110, dur: 0.09, vol: 0.05 });
    },
    'bolt-hit': ({ pitch = 1 } = {}) => {
      tone({ type: 'sawtooth', f0: 560 * pitch, f1: 170, dur: 0.12, vol: 0.07 });
      noise({ filter: 'highpass', f0: 3000, dur: 0.08, vol: 0.06 });
    },
    'bolt-kill': ({ pitch = 1 } = {}) => {
      tone({ type: 'sine', f0: 170 * pitch, f1: 45, dur: 0.32, vol: 0.13 });
      noise({ filter: 'lowpass', f0: 1900, f1: 180, dur: 0.26, vol: 0.1 });
      tone({ type: 'triangle', f0: 1250 * pitch, f1: 620, dur: 0.16, vol: 0.05, at: 0.03 });
    },
    'bolt-fizzle': ({ pitch = 1 } = {}) => noise({ filter: 'highpass', f0: 5200 * pitch, f1: 2600, dur: 0.11, vol: 0.03 }),
    // Charged bolt (hold L): a rising whine while it fills, a bright chime when the bar is full, a deep
    // crack on release and a heavy boom where the shot detonates.
    'bolt-charge-start': () => tone({ type: 'sawtooth', f0: 140, f1: 420, dur: 0.18, vol: 0.04 }),
    'bolt-charge-tick': ({ pitch = 1, full = false } = {}) => {
      tone({ type: full ? 'square' : 'sawtooth', f0: 260 * pitch, f1: 300 * pitch, dur: 0.09, vol: full ? 0.025 : 0.03 });
      noise({ filter: 'bandpass', f0: 3200 * pitch, dur: 0.05, vol: 0.015, q: 6 });
    },
    'bolt-charge-full': () => {
      tone({ type: 'triangle', f0: 1320, dur: 0.12, vol: 0.06 });
      tone({ type: 'triangle', f0: 1980, dur: 0.18, vol: 0.05, at: 0.06 });
      noise({ filter: 'highpass', f0: 5000, dur: 0.1, vol: 0.04 });
    },
    'bolt-charged-fire': ({ pitch = 1 } = {}) => {
      tone({ type: 'sawtooth', f0: 520 * pitch, f1: 90, dur: 0.3, vol: 0.1 });
      tone({ type: 'square', f0: 1500 * pitch, f1: 2600 * pitch, dur: 0.1, vol: 0.04 });
      noise({ filter: 'lowpass', f0: 3200, f1: 300, dur: 0.28, vol: 0.1 });
    },
    'bolt-charged-burst': ({ pitch = 1 } = {}) => {
      tone({ type: 'sine', f0: 140 * pitch, f1: 35, dur: 0.5, vol: 0.16 });
      noise({ filter: 'lowpass', f0: 2400, f1: 120, dur: 0.45, vol: 0.13 });
      tone({ type: 'triangle', f0: 1100 * pitch, f1: 400, dur: 0.22, vol: 0.05, at: 0.02 });
    },
    'blast-wall': ({ pitch = 1 } = {}) => {
      noise({ filter: 'lowpass', f0: 1500 * pitch, f1: 200, dur: 0.15, vol: 0.07 });
      tone({ type: 'sine', f0: 150 * pitch, f1: 60, dur: 0.12, vol: 0.06 });
    },
    // The Enforcer (enforcer.js events, emitted by juice.observe): wind-up rise, shield clang,
    // wall thud at the end of a rush, and the bash that knocks the hero back.
    'enforcer-windup': () => tone({ type: 'sawtooth', f0: 70, f1: 240, dur: 0.6, vol: 0.05, attack: 0.08 }),
    'enforcer-block': () => {
      tone({ type: 'square', f0: 1200, f1: 900, dur: 0.06, vol: 0.06 });
      noise({ filter: 'highpass', f0: 3500, dur: 0.05, vol: 0.07 });
    },
    'enforcer-impact': () => {
      tone({ type: 'sine', f0: 90, f1: 45, dur: 0.25, vol: 0.12 });
      noise({ filter: 'lowpass', f0: 700, f1: 120, dur: 0.2, vol: 0.1 });
    },
    'enforcer-bash': () => {
      tone({ type: 'triangle', f0: 160, f1: 80, dur: 0.15, vol: 0.1 });
      noise({ filter: 'bandpass', f0: 1200, f1: 400, dur: 0.12, vol: 0.07, q: 2 });
    },
    'elite-telegraph': () => tone({ type: 'sawtooth', f0: 220, f1: 420, dur: 0.4, vol: 0.035 }),
    'elite-dash': () => noise({ filter: 'bandpass', f0: 2200, f1: 400, dur: 0.16, vol: 0.055 }),
    'elite-slash': () => {
      noise({ filter: 'highpass', f0: 2600, dur: 0.14, vol: 0.065 });
      tone({ type: 'triangle', f0: 650, f1: 180, dur: 0.14, vol: 0.045 });
    },
    'elite-hit': () => noise({ filter: 'bandpass', f0: 1100, dur: 0.07, vol: 0.05 }),
    'elite-contact': () => tone({ type: 'square', f0: 180, f1: 75, dur: 0.13, vol: 0.065 }),
    'elite-defeat': () => tone({ type: 'sawtooth', f0: 210, f1: 40, dur: 0.3, vol: 0.055 }),
    // MIOR roster (mior-enemies.js). Tells rise so the player hears the wind-up before the shot.
    'mior-telegraph': ({ kind } = {}) => {
      if (kind === 'sight' || kind === 'laser') tone({ type: 'sine', f0: 900, f1: 1400, dur: 0.5, vol: 0.03 });
      else if (kind === 'lock') tone({ type: 'square', f0: 1800, dur: 0.05, vol: 0.035 });
      else if (kind === 'rockets') [0, 1, 2].forEach(i => tone({ type: 'square', f0: 520 + i * 260, dur: 0.06, vol: 0.035, at: i * 0.08 }));
      else if (kind === 'slam' || kind === 'boss') tone({ type: 'sawtooth', f0: 55, f1: 180, dur: 0.7, vol: 0.06, attack: 0.1 });
      else if (kind === 'spot') { tone({ type: 'square', f0: 880, dur: 0.07, vol: 0.04 }); tone({ type: 'square', f0: 1320, dur: 0.07, vol: 0.04, at: 0.1 }); }
      else if (kind === 'rush' || kind === 'pulse') tone({ type: 'sawtooth', f0: 300, f1: 900, dur: 0.4, vol: 0.03 });
      else tone({ type: 'triangle', f0: 420, f1: 640, dur: 0.18, vol: 0.03 });
    },
    'mior-fire': ({ kind } = {}) => {
      if (kind === 'slug') { noise({ filter: 'highpass', f0: 3000, f1: 900, dur: 0.18, vol: 0.08 }); tone({ type: 'square', f0: 220, f1: 60, dur: 0.16, vol: 0.06 }); }
      else if (kind === 'rocket') { noise({ filter: 'bandpass', f0: 500, f1: 2600, dur: 0.4, vol: 0.06, q: 1.5 }); tone({ type: 'sawtooth', f0: 110, f1: 60, dur: 0.18, vol: 0.05 }); }
      else if (kind === 'missile') noise({ filter: 'bandpass', f0: 600, f1: 2400, dur: 0.35, vol: 0.05 });
      else if (kind === 'plasma' || kind === 'orb') tone({ type: 'sawtooth', f0: 520, f1: 160, dur: 0.12, vol: 0.035 });
      else if (kind === 'mine') tone({ type: 'square', f0: 640, dur: 0.05, vol: 0.03 });
      else if (kind === 'bullet') noise({ filter: 'bandpass', f0: 1800, f1: 700, dur: 0.06, vol: 0.045, q: 2 });
      else noise({ filter: 'bandpass', f0: 1500, f1: 600, dur: 0.07, vol: 0.04, q: 2 });
    },
    'mior-hit': () => noise({ filter: 'bandpass', f0: 1300, dur: 0.07, vol: 0.05 }),
    // Sniper camo: a falling crackle as it shimmers in, a rising hiss as it vanishes.
    'mior-decloak': () => { tone({ type: 'square', f0: 1800, f1: 420, dur: 0.14, vol: 0.035 }); noise({ filter: 'highpass', f0: 5200, f1: 2400, dur: 0.12, vol: 0.04 }); },
    'mior-cloak': () => { tone({ type: 'sine', f0: 380, f1: 1900, dur: 0.32, vol: 0.03, attack: 0.05 }); noise({ filter: 'bandpass', f0: 1500, f1: 6000, dur: 0.3, vol: 0.03, q: 3 }); },
    'mior-block': () => { tone({ type: 'square', f0: 1300, f1: 1000, dur: 0.05, vol: 0.05 }); noise({ filter: 'highpass', f0: 3800, dur: 0.04, vol: 0.06 }); },
    'mior-contact': () => tone({ type: 'square', f0: 170, f1: 70, dur: 0.13, vol: 0.06 }),
    'mior-death': ({ big } = {}) => { tone({ type: 'sawtooth', f0: big ? 160 : 240, f1: 35, dur: big ? 0.6 : 0.3, vol: 0.06 }); noise({ filter: 'lowpass', f0: 900, f1: 120, dur: big ? 0.5 : 0.22, vol: 0.07 }); },
    'mior-slam': ({ heavy } = {}) => { tone({ type: 'sine', f0: heavy ? 70 : 80, f1: heavy ? 30 : 38, dur: heavy ? 0.45 : 0.35, vol: 0.13 }); noise({ filter: 'lowpass', f0: heavy ? 900 : 600, f1: 90, dur: heavy ? 0.4 : 0.3, vol: 0.1 });
      if (heavy) noise({ filter: 'bandpass', f0: 2600, f1: 500, dur: 0.22, vol: 0.06, q: 1.5, at: 0.02 }); },
    'mior-bash': () => noise({ filter: 'bandpass', f0: 900, f1: 300, dur: 0.14, vol: 0.07, q: 2 }),
    'mior-impact': () => tone({ type: 'triangle', f0: 150, f1: 70, dur: 0.14, vol: 0.09 }),
    'mior-explode': ({ big } = {}) => { noise({ filter: 'lowpass', f0: big ? 2400 : 1800, f1: big ? 90 : 150, dur: big ? 0.55 : 0.3, vol: big ? 0.11 : 0.09 }); tone({ type: 'sine', f0: big ? 95 : 120, f1: 35, dur: big ? 0.45 : 0.25, vol: big ? 0.1 : 0.08 }); },
    'mior-rocket-lock': () => tone({ type: 'square', f0: 1600, dur: 0.04, vol: 0.025 }),
    'mior-boss-step': () => tone({ type: 'sine', f0: 75, f1: 38, dur: 0.14, vol: 0.07 }),
    'mior-boss-rev': () => { tone({ type: 'sawtooth', f0: 50, f1: 150, dur: 0.6, vol: 0.06, attack: 0.05 }); noise({ filter: 'lowpass', f0: 300, f1: 900, dur: 0.6, vol: 0.05 }); },
    'mior-boss-charge': () => { tone({ type: 'sawtooth', f0: 160, f1: 60, dur: 0.5, vol: 0.07 }); noise({ filter: 'bandpass', f0: 800, f1: 300, dur: 0.45, vol: 0.06 }); },
    'mior-boss-stomp': () => { tone({ type: 'sine', f0: 65, f1: 30, dur: 0.4, vol: 0.12 }); noise({ filter: 'lowpass', f0: 700, f1: 80, dur: 0.35, vol: 0.1 }); },
    'mior-boss-recoil': () => tone({ type: 'square', f0: 140, f1: 55, dur: 0.12, vol: 0.05 }),
    'mior-zap': () => { noise({ filter: 'highpass', f0: 4200, f1: 1800, dur: 0.16, vol: 0.06 }); tone({ type: 'square', f0: 90, f1: 140, dur: 0.12, vol: 0.04 }); },
    'mior-pulse': () => tone({ type: 'sine', f0: 260, f1: 1200, dur: 0.4, vol: 0.05 }),
    'mior-beam': () => tone({ type: 'sawtooth', f0: 140, f1: 120, dur: 0.7, vol: 0.05 }),
    'mior-alert': () => [990, 740, 990].forEach((f, i) => tone({ type: 'square', f0: f, dur: 0.06, vol: 0.035, at: i * 0.09 })),
    'mior-boss-wake': () => tone({ type: 'sawtooth', f0: 50, f1: 110, dur: 1.0, vol: 0.07, attack: 0.2 }),
    'mior-boss-phase': () => { tone({ type: 'sawtooth', f0: 60, f1: 240, dur: 0.9, vol: 0.08, attack: 0.1 }); noise({ filter: 'lowpass', f0: 500, f1: 2000, dur: 0.8, vol: 0.06 }); },
    // Enforcer hunt attacks (combat-movement-v2, Req 11.12): one wind-up per bash shove, the slam's
    // rising charge, and the slam itself (heavy thud plus a floor crackle).
    'enforcer-bash-windup': () => tone({ type: 'sawtooth', f0: 95, f1: 70, dur: 0.16, vol: 0.05, attack: 0.02 }),
    'enforcer-slam-windup': () => tone({ type: 'sawtooth', f0: 60, f1: 300, dur: 0.5, vol: 0.05, attack: 0.06 }),
    'enforcer-slam': () => {
      tone({ type: 'sine', f0: 80, f1: 32, dur: 0.35, vol: 0.18 });
      noise({ filter: 'lowpass', f0: 600, f1: 90, dur: 0.3, vol: 0.12 });
      noise({ filter: 'highpass', f0: 2800, f1: 5200, dur: 0.22, vol: 0.05, at: 0.03 });
    },
    // The Hero (combat-movement-v2, Req 2.6, 3.5, 4.11, 6.5). juice.observe() rate-limits
    // hero-skid to one every 0.09 s, so the scrape is a short soft grain, not a buzz.
    'hero-dash': () => {
      tone({ type: 'sawtooth', f0: 300, f1: 1400, dur: 0.12, vol: 0.05 });
      noise({ filter: 'bandpass', f0: 2500, f1: 6000, dur: 0.14, vol: 0.05, q: 3 });
    },
    // Dash jump: the dash zip pitched up with a springy lift under it.
    'hero-dash-jump': () => {
      tone({ type: 'sawtooth', f0: 500, f1: 1900, dur: 0.14, vol: 0.05 });
      tone({ type: 'triangle', f0: 220, f1: 660, dur: 0.16, vol: 0.06 });
      noise({ filter: 'bandpass', f0: 3000, f1: 7000, dur: 0.12, vol: 0.04, q: 3 });
    },
    'hero-block': () => {
      tone({ type: 'square', f0: 1500, f1: 1100, dur: 0.04, vol: 0.05 });
      tone({ type: 'sine', f0: 120, f1: 60, dur: 0.12, vol: 0.12 });
    },
    'hero-perfect-block': () => {
      tone({ type: 'triangle', f0: 1760, dur: 0.35, vol: 0.08 });
      tone({ type: 'triangle', f0: 2637, dur: 0.25, vol: 0.05, at: 0.02 });
      noise({ filter: 'highpass', f0: 4000, dur: 0.12, vol: 0.06 });
      tone({ type: 'sine', f0: 140, f1: 70, dur: 0.15, vol: 0.12 });
    },
    // The combo finisher shock: a bright zap with a low thump under it.
    'hero-shock': () => {
      noise({ filter: 'bandpass', f0: 5200, f1: 1400, dur: 0.16, vol: 0.07, q: 2 });
      tone({ type: 'sawtooth', f0: 1300, f1: 220, dur: 0.14, vol: 0.05 });
      tone({ type: 'sine', f0: 130, f1: 55, dur: 0.18, vol: 0.12 });
    },
    'hero-skid': () => noise({ filter: 'bandpass', f0: 1800, f1: 900, dur: 0.07, vol: 0.035, q: 1.5 }),
    'egg-complete': () => {
      [392, 523, 659, 784, 1047].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 0.3, vol: 0.08, at: i * 0.12 }));
      [523, 659, 784].forEach(f => tone({ type: 'sine', f0: f, dur: 1.6, vol: 0.05, at: 0.7 }));
      noise({ filter: 'highpass', f0: 4000, dur: 0.5, vol: 0.05 });
    },
    achievement: () => [523, 659, 880].forEach((f, i) =>
      tone({ type: 'triangle', f0: f, dur: 0.24, vol: 0.075, at: i * 0.11 })),
    // The level's own fanfare: bigger and longer than the objective/achievement chime, timed
    // to the completion card's center-strike impact. A rising power surge resolves into a
    // bright ascending triad with a sub thump for weight and a sparkle tail.
    'level-complete': () => {
      tone({ type: 'sawtooth', f0: 60, f1: 220, dur: 0.3, vol: 0.16 });
      tone({ type: 'sine', f0: 90, f1: 40, dur: 0.4, vol: 0.12 });
      noise({ filter: 'bandpass', f0: 400, f1: 2200, dur: 0.28, vol: 0.08, q: 3 });
      [523, 659, 784, 1047].forEach((f, i) =>
        tone({ type: 'triangle', f0: f, dur: 0.5, vol: 0.11, at: 0.26 + i * 0.045 }));
      tone({ type: 'sine', f0: 1047, dur: 1.0, vol: 0.07, at: 0.3 });
      noise({ filter: 'highpass', f0: 5000, dur: 0.6, vol: 0.045, at: 0.3 });
    },
  };

  function play(name, data) {
    if (!ready() || !SOUNDS[name]) return false;
    SOUNDS[name](data || {});
    state.played++;
    return true;
  }

  // ---- loops: one voice per name; pitch follows the rate so the speed-up is audible ----------
  // absorb: a rising, crackling hum (the lamp giving). charge: a lower, steadier tone (the hero giving).
  const LOOPS = {
    absorb: { type: 'sawtooth', base: 92, lfo: 13, vol: 0.05, cutoff: 700 },
    charge: { type: 'triangle', base: 150, lfo: 8, vol: 0.06, cutoff: 1100 },
    ac_hum: { type: 'sine', base: 82, lfo: 2, vol: 0.018, cutoff: 260 },
  };
  function setLoop(name, active, rate = 1, gain = 1) {
    const spec = LOOPS[name];
    if (!ready() || !spec) return;
    let voice = state.loops.get(name);
    const t = now();
    const pitch = spec.base * (0.8 + 0.45 * Math.min(2, rate));           // rate 1 -> x1.25, rate 2 -> x1.7
    const vol = spec.vol * Math.max(0, Math.min(1, gain));                // gain: proximity falloff (e.g. AC hum fading with distance)
    if (active) {
      if (!voice) {
        const o = state.ctx.createOscillator(), lfo = state.ctx.createOscillator(), lg = state.ctx.createGain(),
              g = state.ctx.createGain(), fl = state.ctx.createBiquadFilter();
        o.type = spec.type; fl.type = 'lowpass'; fl.frequency.value = spec.cutoff;
        lfo.frequency.value = spec.lfo; lg.gain.value = vol * 0.6;
        lfo.connect(lg); lg.connect(g.gain);                                  // tremolo: the crackle
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.06);
        o.connect(fl); fl.connect(g); g.connect(state.sfx);
        o.frequency.setValueAtTime(pitch, t);
        o.start(t); lfo.start(t);
        voice = { o, lfo, g, lg };
        state.loops.set(name, voice);
      } else {
        // already looping: glide volume toward the new gain, slower than the pitch
        // snap below, so walking away reads as a fade, not a cut.
        voice.g.gain.setTargetAtTime(vol, t, 0.15);
        voice.lg.gain.setTargetAtTime(vol * 0.6, t, 0.15);
      }
      voice.o.frequency.setTargetAtTime(pitch, t, 0.05);
    } else if (voice) {
      voice.g.gain.cancelScheduledValues?.(t);
      voice.g.gain.setTargetAtTime(0.0001, t, 0.05);
      voice.o.stop(t + 0.3); voice.lfo.stop(t + 0.3);
      state.loops.delete(name);
    }
  }

  // Wire this to juice.on(): it translates feedback events into sounds.
  function handle(name, data = {}) {
    if (name === 'absorb') return setLoop('absorb', !!data.active, data.rate);
    if (name === 'charge') return setLoop('charge', !!data.active, data.rate);
    return play(name, data);
  }

  return {
    unlock, play, setLoop, handle,
    // Stop the loops BEFORE flipping the flag: setLoop() refuses to act once audio is disabled.
    setEnabled(v) { if (!v) for (const n of [...state.loops.keys()]) setLoop(n, false); state.enabled = !!v; },
    setVolume(v) { state.volume = Math.max(0, Math.min(1, v)); if (state.master) state.master.gain.value = state.volume; },
    get unlocked() { return !!state.ctx; },
    get activeLoops() { return [...state.loops.keys()]; },
    get soundsPlayed() { return state.played; },
    get volume() { return state.volume; },
    get enabled() { return state.enabled; },
    soundNames: Object.keys(SOUNDS),
  };
}
