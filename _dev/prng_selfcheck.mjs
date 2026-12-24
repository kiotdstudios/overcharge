// Self-check for _dev/support/prng.mjs: determinism, bounds, and forAll failure reporting.
import assert from 'node:assert/strict';
import { mulberry32, int, float, pick, forAll, resolveSeed, DEFAULT_SEED } from './support/prng.mjs';

let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
const seq = (seed, n) => { const r = mulberry32(seed); return Array.from({ length: n }, () => r()); };

// Same seed, same sequence; different seed, different sequence.
for (const seed of [0, 1, 42, DEFAULT_SEED, 0xffffffff]) {
  check(seq(seed, 50).join() === seq(seed, 50).join(), `seed ${seed} repeats its sequence`);
}
check(seq(1, 50).join() !== seq(2, 50).join(), 'different seeds give different sequences');
check(seq(7, 1000).every(v => v >= 0 && v < 1), 'mulberry32 values lie in [0, 1)');

// int stays inside its bounds and reaches both ends.
{
  const r = mulberry32(99);
  for (const [a, b] of [[0, 9], [-5, 5], [3, 3], [10, 2], [-200, -190]]) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const seen = new Set();
    let ok = true;
    for (let i = 0; i < 2000; i++) {
      const v = int(r, a, b);
      if (!Number.isInteger(v) || v < lo || v > hi) ok = false;
      seen.add(v);
    }
    check(ok, `int(${a}, ${b}) stays within [${lo}, ${hi}]`);
    check(seen.has(lo) && seen.has(hi) && seen.size === hi - lo + 1, `int(${a}, ${b}) reaches every value`);
  }
  check((() => { try { int(r, 0.2, 0.8); return false; } catch { return true; } })(), 'int with no integer in range throws');
}

// float and pick.
{
  const r = mulberry32(5);
  check(Array.from({ length: 1000 }, () => float(r, -2.5, 4)).every(v => v >= -2.5 && v < 4), 'float stays within [a, b)');
  const arr = ['a', 'b', 'c'];
  const got = new Set(Array.from({ length: 300 }, () => pick(r, arr)));
  check(got.size === 3 && [...got].every(v => arr.includes(v)), 'pick returns every element and nothing else');
  check((() => { try { pick(r, []); return false; } catch { return true; } })(), 'pick on an empty array throws');
}

// forAll: default runs, determinism, explicit seed, failure details.
{
  const seed = resolveSeed(undefined);
  check(seed === (process.env.SEED ? Number(process.env.SEED) >>> 0 : DEFAULT_SEED), 'forAll seed defaults to the fixed seed unless SEED is set');
  let calls = 0;
  const res = forAll('counts', undefined, (rng, i) => ({ i, v: int(rng, 0, 9) }), () => { calls++; });
  check(res.runs === 200 && calls === 200, 'forAll defaults to 200 runs');

  const cases = [[], []];
  for (const k of [0, 1]) forAll('repeat', 30, rng => int(rng, 0, 1e6), c => { cases[k].push(c); }, { seed: 123 });
  check(cases[0].join() === cases[1].join(), 'forAll with the same seed generates the same cases');

  let err = null;
  try {
    forAll('fails at 7', 50, (rng, i) => ({ i, v: int(rng, 0, 3) }), c => assert.ok(c.i !== 7, 'boom'), { seed: 321 });
  } catch (e) { err = e; }
  const used = resolveSeed(321);
  check(err !== null, 'forAll throws when a check fails');
  check(err.index === 7 && err.case.i === 7 && err.seed === used, 'error carries the case index, case and seed');
  check(err.message.includes(`seed ${used}`) && err.message.includes('case 7') && err.message.includes('i: 7') && err.message.includes('boom'),
    'error message names the seed, index, case and cause');
}

console.log(`RESULTS: ${count} passed, 0 failed`);
