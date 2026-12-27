// Integration contract: curated palette -> JSON -> runtime, dimensions and rewind.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Level, flat } from './support/headless.mjs';
import { SkySentry, WheelDrone } from '../src_scroll/city-drones.js';
import { Enforcer, ENFORCER_ANIMS, enforcerFramePath } from '../src_scroll/enforcer.js';
import { EliteOperative, eliteFramePath } from '../src_scroll/elite-operative.js';
import { MiorEnemy, MIOR_SPRITES, MIOR_SPECS, MIOR_TYPES, miorFramePath } from '../src_scroll/mior-enemies.js';
globalThis.sessionStorage = { getItem:()=>null, setItem(){} };
const S = await import('../editor/state.js');
const Selection = await import('../editor/selection.js');
const Tools = await import('../editor/tools.js');
const History = await import('../editor/history.js');
const Actions = await import('../editor/actions.js');
let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
globalThis.fetch = async url => {
  const file = String(url).split('?')[0];
  return { ok:fs.existsSync(file), json:async()=>JSON.parse(fs.readFileSync(file,'utf8')) };
};
// Per placeable kind: runtime class, frame files to audit, authored def, and
// whether the drag re-anchor grounds it (feet on the tile top at y=448) or leaves it floating.
const droneFrames = type => Array.from({length:8}, (_,i) => `assets/sprites/city-drones/${type}/frame_${String(i).padStart(3,'0')}.png`);
const enforcerFrames = () => Object.entries(ENFORCER_ANIMS).flatMap(([anim,a]) => Array.from({length:a.frames}, (_,i) => enforcerFramePath(anim,i)));
const ELITE_CLIPS = { idle:4, walk:6, attack:6, dash:4, death:6 };
const eliteFrames = () => Object.entries(ELITE_CLIPS).flatMap(([clip,n]) => Array.from({length:n}, (_,i) => eliteFramePath(clip,i)));
const KINDS = {
  'sky-sentry':  { cls:SkySentry,  frames:droneFrames('sky-sentry'),  def:{ x:192, y:320, patrolLeft:128, patrolRight:384, speed:55 }, grounded:false },
  'wheel-drone': { cls:WheelDrone, frames:droneFrames('wheel-drone'), def:{ x:192, y:320, patrolLeft:128, patrolRight:384, speed:55 }, grounded:true },
  'enforcer':    { cls:Enforcer,   frames:enforcerFrames(),           def:{ x:192, y:320, patrolLeft:128, patrolRight:414, speed:45, facing:1 }, grounded:true },
  'elite-operative': { cls:EliteOperative, frames:eliteFrames(),     def:{ x:192, y:320, patrolLeft:96, patrolRight:312, speed:68, facing:1 }, grounded:true },
};
// MIOR roster (12-27): every clip frame is audited at the art canvas size. Drones hover,
// ground units and the static turrets stand on the floor.
const miorFrames = type => Object.entries(MIOR_SPRITES[type].clips).flatMap(([clip,c]) => Array.from({length:c[0]}, (_,i) => miorFramePath(type,clip,i)));
for (const type of MIOR_TYPES) KINDS[type] = { cls:MiorEnemy, frames:miorFrames(type),
  def:{ x:192, y:320, patrolLeft:96, patrolRight:288+MIOR_SPECS[type].w, facing:1 }, grounded:!MIOR_SPECS[type].fly };
const MIOR_NAMES = ['Assault Drone','Combat Drone','Laser Turret','MIOR Boss','Power Suit','Pulse Unit','Riot Guard','Scout Drone','Security Grunt','Shock Unit','Sniper','Tech Specialist','Turret'];
await S.loadManifest();
S.setFilterCategory('enemy');
const entries = S.filteredManifestItems();
check(entries.length === 4 + MIOR_TYPES.length, `enemy category has exactly the ${4 + MIOR_TYPES.length} placeable entries (${entries.length})`);
check(entries.map(e=>e.name).sort().join('|') === ['Elite Operative','Enforcer','Sky Sentry','Wheel Drone',...MIOR_NAMES].sort().join('|'), 'readable enemy names');
// The pack filter matches on a /purple_city/ path; none of the placeable enemies live there.
S.setPurpleCityOnly(true);
check(S.filteredManifestItems().length === 0, 'pack filter excludes unrelated enemy sprites');
S.setPurpleCityOnly(false);
for (const item of entries) {
  const type = item.raw.spawnsKind;
  const kind = KINDS[type];
  check(kind !== undefined, `${type} enters entity spawn mode`);
  const fw = item.raw.frame_width, fh = item.raw.frame_height;
  check(Number.isInteger(fw) && Number.isInteger(fh), `${type} manifest declares frame size`);
  check(kind.frames.includes(item.raw.path), `${type} palette path is one of its audited frames`);
  kind.frames.forEach((file, i) => {
    const png = fs.readFileSync(file);
    check(png.readUInt32BE(16)===fw && png.readUInt32BE(20)===fh, `${type} frame ${i} (${file}) exists at declared ${fw}x${fh}`);
  });
  const def = { type, ...kind.def };
  const level = flat();
  S.state.level = {cols:level.cols,tiles:level.tiles,enemies:[],decorations:[]};
  History.clearAll();
  History.apply(Actions.addToArray(S.state.level.enemies, def, 'add_enemy'));
  check(S.state.level.enemies.length===1 && S.state.dirty, `${type} placement is tracked`);
  History.undo(); check(S.state.level.enemies.length===0, `${type} undo removes entity`);
  History.redo(); check(S.state.level.enemies.length===1, `${type} redo restores entity`);
  const saved = JSON.parse(JSON.stringify(S.state.level));
  const runtime = new Level(saved).enemies[0];
  check(runtime instanceof kind.cls, `${type} JSON constructs correct runtime enemy`);
  check(runtime.w===item.raw.boundingRect.w && runtime.h===item.raw.boundingRect.h, `${type} runtime collider equals manifest boundingRect`);
  const box = Selection.boundingRect('enemy',def);
  check(box.w===runtime.w && box.h===runtime.h, `${type} selection matches runtime collider (${box.w}x${box.h} vs ${runtime.w}x${runtime.h})`);
  Tools.__testReanchor(new Map([[def,{x:def.x,y:def.y}]]));
  check(kind.grounded ? def.y+runtime.h===448 : def.y===320, `${type} drag anchor floats or grounds correctly (y=${def.y})`);
}
const legacy = new Level({cols:40,tiles:flat().tiles,enemies:[{type:'drone',x:192,y:320,patrolLeft:128,patrolRight:384}]}).enemies[0];
check(legacy instanceof SkySentry, 'legacy authored drone is replaced by Sky Sentry');
const level=flat(),wheel=new WheelDrone({x:192,y:414,patrolLeft:128,patrolRight:384});
level.enemies=[wheel];wheel._plasma=[{x:250,y:400,vx:200,vy:0,life:1}];
const snap=level.snapshot();
wheel._plasma[0].x=999;
level.restore(snap);check(wheel._plasma[0].x===250, 'plasma snapshot detached from simulation');
wheel._plasma[0].x=555;
level.restore(snap);check(wheel._plasma[0].x===250, 'repeated plasma restore reuses pristine snapshot');
// Enforcer rewind: combat state comes back from the checkpoint and queued events are dropped.
const eLevel=flat(),enf=new Enforcer({x:192,y:402,patrolLeft:128,patrolRight:414,facing:-1});
eLevel.enemies=[enf];
const eSnap=eLevel.snapshot();
enf.hp=1;enf.facing=1;enf.mode='stagger';enf.events.push({name:'enforcer-impact'});
eLevel.restore(eSnap);
check(enf.hp===4 && enf.facing===-1 && enf.mode==='patrol', 'Enforcer checkpoint restores hp, facing and mode');
check(enf.events.length===0, 'Enforcer restore drops queued events');
console.log(`RESULTS: ${count} passed, 0 failed`);
