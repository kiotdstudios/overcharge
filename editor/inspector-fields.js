// Pure, DOM-free field-spec builders for the generic Inspector panel renderer
// in main.js. Pulled out so Order AKI_26 (and future orders) can unit-test
// "what fields does this object kind expose, with what labels/keys" without
// a browser or DOM shim. main.js owns rendering; this module owns the specs.
//
// Field shape: { label, key, text?, num?, min?, bool?, sel?, opts?, ro? }
// — identical contract the renderer in main.js already consumes.

import { isMiorEditorType } from './mior-geometry.js';

// AKI_26 item 1.1: "Uncharged" checkbox on every charged source.
// Default unticked (ref.uncharged undefined/false) = charged as today —
// the `charge` KEY is unchanged (shared data contract with Codex), only the
// on-screen LABEL changes to "Capacity" so Chief reads it as a capacity, not
// a starting charge.
// Enemy inspector. Every enemy type gets the same patrol fields; the Enforcer
// also gets `facing` (spec enforcer-unit Req 11.4). It is a number field so the
// JSON value stays numeric; the runtime reads any negative number as west,
// anything else as east.
export function enemyFields(ref) {
  const fields = [
    { label: 'type',        key: 'type',        ro: true },
    { label: 'x',           key: 'x',           num: true },
    { label: 'y',           key: 'y',           num: true },
    { label: 'patrolLeft',  key: 'patrolLeft',  num: true },
    { label: 'patrolRight', key: 'patrolRight', num: true },
    { label: 'speed',       key: 'speed',       num: true, min: 1 },
  ];
  if (['enforcer', 'elite-operative'].includes(ref?.type || 'patrol') || isMiorEditorType(ref?.type)) fields.push({ label: 'facing (-1 W, 1 E)', key: 'facing', num: true });
  return fields;
}

export function sourceFields(ref) {
  return [
    { label: 'label',     key: 'label',     text: true },
    { label: 'Capacity',  key: 'charge',    num: true, min: 1 },
    { label: 'Uncharged', key: 'uncharged', bool: true },
    { label: 'x', key: 'x', num: true },
    { label: 'y', key: 'y', num: true },
  ];
}
