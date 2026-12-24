// _dev/support/prng.mjs — seeded random generator and a tiny property runner for the
// plain-Node test suites (the repo has no npm, so no fast-check).
//
//   import { mulberry32, int, float, pick, forAll } from './support/prng.mjs';
//   forAll('patrol stays in range', 200, (rng, i) => ({ x: int(rng, 0, 99) }), c => { assert...(c) });
//
// Seed: forAll uses a fixed default seed so every run is repeatable. Override it for one run
// with the SEED environment variable (PowerShell: $env:SEED='1234'; node _dev/x.mjs).
// SEED wins over a seed passed in the options, so a failing case can always be replayed.
import { inspect } from 'node:util';

export const DEFAULT_SEED = 0x5eed1234;

// mulberry32: small, fast 32-bit generator. Returns () => float in [0, 1).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer in [a, b], both ends included. Arguments may be given in either order.
export function int(rng, a, b) {
  const lo = Math.ceil(Math.min(a, b)), hi = Math.floor(Math.max(a, b));
  if (hi < lo) throw new RangeError(`int: no integer in [${a}, ${b}]`);
  return lo + Math.floor(rng() * (hi - lo + 1));
}

// Float in [a, b).
export function float(rng, a, b) {
  return a + rng() * (b - a);
}

// One element of a non-empty array.
export function pick(rng, arr) {
  if (!Array.isArray(arr) || arr.length === 0) throw new RangeError('pick: empty array');
  return arr[Math.floor(rng() * arr.length)];
}

// Seed actually used: SEED env, else opts.seed, else DEFAULT_SEED.
export function resolveSeed(optSeed) {
  const env = typeof process !== 'undefined' ? process.env.SEED : undefined;
  const raw = env !== undefined && env !== '' ? env : optSeed;
  if (raw === undefined || raw === null) return DEFAULT_SEED;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new TypeError(`SEED must be a number, got ${inspect(raw)}`);
  return n >>> 0;
}

// Run `check(case)` on `runs` cases made by `gen(rng, i)`. All cases come from one rng
// stream seeded once, so (seed, index) identifies a case exactly.
// On the first failure, throws an Error naming the property, seed, case index and case,
// with the original error as `cause`. Returns { seed, runs } when every case passes.
export function forAll(name, runs = 200, gen, check, { seed } = {}) {
  if (typeof gen !== 'function' || typeof check !== 'function') {
    throw new TypeError(`forAll(${name}): gen and check must be functions`);
  }
  const used = resolveSeed(seed);
  const n = runs ?? 200;
  const rng = mulberry32(used);
  for (let i = 0; i < n; i++) {
    const c = gen(rng, i);
    try {
      check(c);
    } catch (err) {
      const shown = inspect(c, { depth: 6, breakLength: 120 });
      const e = new Error(
        `Property "${name}" failed at case ${i} of ${n} (seed ${used}; replay with SEED=${used})\n` +
        `  case: ${shown}\n` +
        `  error: ${err && err.message ? err.message : String(err)}`,
        { cause: err },
      );
      e.seed = used; e.index = i; e.case = c;
      throw e;
    }
  }
  return { seed: used, runs: n };
}
