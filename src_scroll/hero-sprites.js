export const HERO_STATES = {
 idle:[6,true],duck:[16,true],walk:[10,true],run:[14,true],jump:[10,false],
 'ledge-climb':[10,false],death:[9,false],hurt:[16,false],stunned:[8,true],
 'energy-strike':[18,false],'projectile-cast':[20,false],'wall-slide':[8,true],grapple:[10,false],
 'ladder-up':[10,true],'ladder-down':[8,true],absorb:[10,true],discharge:[10,true],
 // Added with hero-v6, which has dedicated airborne-descent and touchdown clips.
 fall:[8,true],land:[14,false],
 // Art only: the clip exists (hero-v6/double-jump) but NO double-jump ability is implied or wired;
 // nothing in the game triggers it yet. 16 frames: electric push-off burst, one tight somersault, open out to the
 // arms-out airborne pose. Plays through status.traversal or setState('double-jump').
 'double-jump':[12,false],
 // combat-movement-v2. Packs without these clips alias them (see standIn below).
 'run-start':[14,false],skid:[12,true],turn:[16,false],
 jab:[20,false],cross:[20,false],uppercut:[18,false],'air-strike':[16,false],
 dash:[20,true],block:[8,true],'block-hit':[16,false]
};

// Clips that, once started, keep playing until done (priority 8 in pickHeroState).
export const ATTACK_CLIPS=['energy-strike','projectile-cast','jab','cross','uppercut','air-strike'];
const MOVE_CLIPS=['jab','cross','uppercut','air-strike'];

// pickHeroState(status, prev) -> canonical HERO_STATES name. Pure: no images, no timers.
// prev = { state, done } of the clip shown last frame. Every status field is optional;
// a missing field counts as false / 0, so a caller that only passes today's flags gets
// today's choice (the one exception: airborne with vy >= 0 now returns 'fall', which
// hero-v3 aliases to its jump folder and draws with the same velocity-picked frame).
//   dead, hurt, stunned          bool
//   traversal                    'ladder-up' | 'ladder-down' | 'ledge-climb' | 'grapple' | null
//   dashing                      bool
//   blockHitT                    s left on the block-hit flash; block-hit while > 0
//   blocking                     bool
//   attackStart                  bool: a move fired THIS frame
//   move                         'jab' | 'cross' | 'uppercut' | 'air-strike' (the move that fired)
//   projectile                   bool: the attack was the L bolt (picks 'projectile-cast')
//   absorbing, discharging       bool
//   airborne, vy                 bool, px/s (vy < 0 = rising)
//   skidding                     bool. Ranks ABOVE land (since 2026-12-24): when a landing and
//                                a skid start together, the skid shows and land is skipped.
//   landSkid                     bool: the landing frame of a landing that starts a skid on the
//                                next frame (sprint speed, direction released or reversed); shows 'skid'.
//   justLanded, landFall         bool: grounded THIS frame after being airborne; fall speed px/s.
//                                'land' starts when justLanded && landFall > 220, then plays to done.
//   turnT                        s left on the turn clip; turn while > 0
//   runStart                     bool: started running from standing still THIS frame.
//                                'run-start' then plays to done while moving.
//   ducking, moving, running     bool
// opts.skip (Set or array, optional): states never chosen; their rule is passed over and the
// next rule decides. PlayerSprites passes the pack's stand-in TRANSITION_STATES, so a pack
// without real run-start / turn clips shows run / walk / idle there, as before combat-movement-v2.
export function pickHeroState(status={},prev={},opts={}){
 const s=status,p=prev||{},skip=opts&&opts.skip;
 const off=st=>!!skip&&(typeof skip.has==='function'?skip.has(st):skip.includes(st));
 if(s.dead)return 'death';
 if(s.hurt)return 'hurt';
 if(s.stunned)return 'stunned';
 if(s.traversal&&HERO_STATES[s.traversal])return s.traversal;
 if(s.dashing)return 'dash';
 if(s.blockHitT>0)return 'block-hit';
 if(s.blocking)return 'block';
 if(s.attackStart)return s.projectile?'projectile-cast':MOVE_CLIPS.includes(s.move)?s.move:'energy-strike';
 // Charging a bolt (hold L) on the ground, standing: the two-handed channel pose, which cuts the
 // cast clip short once the charge starts. Walking or airborne keeps the normal gait / air pose.
 if(s.boltCharging&&!s.airborne&&!s.moving&&!off('discharge'))return 'discharge';
 if(ATTACK_CLIPS.includes(p.state)&&!p.done)return p.state;
 if(s.absorbing)return 'absorb';
 if(s.discharging)return 'discharge';
 if(s.airborne)return s.vy<0?'jump':'fall';
 // skid outranks land (Chief review 2026-12-24, fix 3): a landing at sprint speed with the
 // direction released brakes at once, and the land pose used to hide that skid, then pop to
 // skid for one frame at the end. landSkid covers the landing frame itself, where the skid
 // only starts on the next frame's movement step.
 if(s.skidding||s.landSkid)return 'skid';
 if((s.justLanded&&s.landFall>220)||(p.state==='land'&&!p.done))return 'land';
 if(s.turnT>0&&!off('turn'))return 'turn';
 if(s.moving&&!off('run-start')&&(s.runStart||(p.state==='run-start'&&!p.done)))return 'run-start';
 if(s.ducking)return 'duck';
 return s.moving?(s.running?'run':'walk'):'idle';
}

// Two hero packs exist and they are NOT interchangeable: different canvas size,
// different frame counts, different foot anchors and different state names.
// Everything that varies lives here so callers never hardcode a pack's geometry.
//
//   hero-v3  512px canvas, 8 frames, built-in imagegen, foot anchor 496/512
//   hero-v6  128px canvas, 16 frames, hero-v3 restyled tactical via PixelLab,
//            foot anchor 126/128. 128 is hero-v3's TRUE resolution — v3 is the
//            same art upscaled 4x — so v6 loses nothing by being smaller.
//
// `alias` maps the animator's canonical state names onto a pack's own folders.
// `standIn` lists canonical states the pack does NOT really have: their alias
// points at a different motion so nothing 404s, but a tester must be told the
// frames on screen are a substitute. v6's melee/cast are true renames, not
// stand-ins. v3 predates fall/land; v6 has no grapple or ladder-down.
// `counts` (optional) gives a per-folder frame count; folders not listed use `frames`.
//
// combat-movement-v2 stand-ins (neither v3 nor v6 has these clips): run-start and
// dash play run, skid/turn/block/block-hit play idle, and the four combo moves play
// the pack's melee folder. On v3 with a gait root, a state aliased to run or walk
// loads the gait root's run/walk frames, i.e. exactly the frames run/walk show today.
// The two TRANSITION_STATES are never shown as stand-ins: a pack that lists them in
// standIn skips them in pickHeroState (PlayerSprites.skipStates), because the stand-in
// only gets in the way. run-start-as-run would play run frames as a fixed-fps one-shot
// for ~0.5 s (legs off ground speed, no footfall, so no footsteps), and turn-as-idle would
// slide him in the idle pose for 0.25 s. The combat stand-ins (moves -> melee, dash -> run,
// block/block-hit/skid -> idle) are kept: they still show that the move happened.
// dash on a stand-in pack draws run frames at the dash fps but reports no footfall
// (footfall is walk/run only), so a dash is silent, as on every pack.
export const TRANSITION_STATES=['run-start','turn'];
const CMV2_STAND_INS=['run-start','skid','turn','jab','cross','uppercut','air-strike','dash','block','block-hit'];
const cmv2Alias=melee=>({'run-start':'run',skid:'idle',turn:'idle',
 jab:melee,cross:melee,uppercut:melee,'air-strike':melee,dash:'run',block:'idle','block-hit':'idle'});
export const HERO_PACKS = {
 'hero-v3':{
  root:'assets/sprites/hero-v3', frames:8, cell:512, footAnchor:496,
  alias:{fall:'jump',land:'jump','double-jump':'jump',...cmv2Alias('energy-strike')},
  standIn:['fall','land','double-jump',...CMV2_STAND_INS],
 },
 'hero-v6':{
  // rev is appended to every frame URL. Bump it whenever frames are replaced in
  // place, or browsers keep serving the old PNGs under the same filename.
  // rev 2: run regenerated as a seamless loop. rev 3: double-jump clip added.
  root:'assets/sprites/hero-v6', frames:16, cell:128, footAnchor:126, rev:3,
  alias:{
   'energy-strike':'melee','projectile-cast':'cast',
   grapple:'jump','ladder-down':'ladder-up',duck:'idle',
   ...cmv2Alias('melee'),
  },
  standIn:['grapple','ladder-down','duck',...CMV2_STAND_INS],
 },
 // hero-v7 (combat-movement-v2, Req 14): the Current hero look regenerated by PixelLab
 // as one set, 128px canvas, feet at x 64 / row 124 (= v3's 496/512, so it draws at
 // exactly v3's spot), its own frame count per clip. Every field below must equal
 // assets/sprites/hero-v7/pack.json, written by _dev/tools/export_hero_v7.mjs.
 //   counts     frames per folder (Req 14.5)
 //   fps        on-screen fps per folder, used as is (no frames/8 scaling). walk and
 //              run follow ground speed instead: (speed/11 | speed/14) * counts/gaitCycle,
 //              because both clips are one cycle of hero-gait-v5, which the game plays
 //              today as 7 frames at speed/11 | speed/14. Same pixels per stride.
 //              A pack with an fps table also plays jump as a timed clip (no
 //              velocity-picked pose): v7 jump is crouch -> rising, then fall.
 //   loopFrom   duck plays its drop once, then holds its last frame.
 //   turn       a pivot from the old facing to the folder's facing: it must be shown
 //              in the NEW facing's folder (setState picks the folder from facingRight).
 // alias: cast is the projectile-cast folder; energy-strike (the old single K hit) is
 // the jab, a rename as v6's melee is; double-jump (art only, never triggered) has no
 // v7 clip and stands in with jump. Every Req 14.3 clip is v7's own art.
 'hero-v7':{
  root:'assets/sprites/hero-v7', frames:8, cell:128, footAnchor:124, rev:1,
  counts:{absorb:6,'air-strike':5,block:4,'block-hit':5,cast:7,cross:7,dash:4,death:9,discharge:6,
   duck:7,fall:4,grapple:9,hurt:9,idle:8,jab:6,jump:7,'ladder-down':6,'ladder-up':6,land:7,
   'ledge-climb':9,run:9,'run-start':4,skid:6,stunned:6,turn:5,uppercut:8,walk:9,'wall-slide':4},
  // turn 40 fps (was 20): the 5-frame pivot finishes in 0.125 s = SKID.TURN_TIME. The frame
  // after a reversal skid stops, the run is already at ~91 px/s, so a 0.25 s pivot glided
  // ~27 px in a standing pose (Chief review 2026-12-24, fix 2). Physics is unchanged (Req 7.7).
  fps:{absorb:8,'air-strike':16,block:6,'block-hit':16,cast:18,cross:24,dash:20,death:10,discharge:10,
   duck:16,fall:8,grapple:11,hurt:18,idle:6,jab:24,jump:14,'ladder-down':7,'ladder-up':8,land:18,
   'ledge-climb':11,run:14,'run-start':16,skid:12,stunned:6,turn:40,uppercut:18,walk:10,'wall-slide':8},
  loopFrom:{duck:6},
  gaitCycle:7,
  alias:{'projectile-cast':'cast','energy-strike':'jab','double-jump':'jump'},
  standIn:['double-jump'],
  // moveArt: a game-side override (NOT part of pack.json): the state plays another folder at
  // its own fps. The combo finisher is a lightning shock since the 2026-12-27 playtest, so
  // 'uppercut' shows the two-handed discharge pose, 6 frames at 16 fps = 0.375 s, inside its
  // 0.45 s recovery.
  moveArt:{uppercut:{folder:'discharge',fps:16}},
 },
};
// The folder a state's frames come from: moveArt, then alias, then the state's own name.
export function folderOf(spec,state){return spec?.moveArt?.[state]?.folder||spec?.alias?.[state]||state;}
export function isStandIn(pack,state){return (HERO_PACKS[pack]?.standIn||[]).includes(state);}
// One-line switch (Req 14.8). Pack-specific code below tests the pack NAME
// ('hero-v3'), never DEFAULT_PACK, so switching this does not move v3's duck
// clip or gait override onto another pack.
// Chief approved hero-v7 on 2026-12-24 (task 10.7). REVERT: set this back to 'hero-v3'.
// ?hero=hero-v3 in the game URL still draws v3 for comparison (player.js).
export const DEFAULT_PACK='hero-v7';

// hero-v3 duck (PixelLab animate_image from the v3 idle + crouch, snapped to the
// v3 palette, feet at 496): frames 0-2 drop from standing into the crouch and
// play once at the HERO_STATES fps, then 3-10 loop a breathing hold at holdFps.
// rev busts the browser cache if the frames are regenerated in place.
export const V3_DUCK={frames:11,loopFrom:3,holdFps:7,rev:1};
const cache=new Map();
function framesFor(state,dir,gaitRoot,pack){
 const spec=HERO_PACKS[pack]||HERO_PACKS[DEFAULT_PACK];
 if(state==='duck'&&pack==='hero-v3'){
  const key=`${spec.root}/duck/${dir}/${V3_DUCK.frames}`;
  if(!cache.has(key))cache.set(key,Array.from({length:V3_DUCK.frames},(_,i)=>{
   const img=new Image();img.src=`${spec.root}/duck/${dir}/frame_${String(i).padStart(3,'0')}.png?r=${V3_DUCK.rev}`;return img;
  }));
  return cache.get(key);
 }
 // The gait-v4 override only ever replaced v3's walk/run and does not apply to v6 or v7.
 // It follows the resolved folder, so a stand-in aliased to run (run-start, dash)
 // shares run's gait frames (same cache key, same Image objects).
 const folder=folderOf(spec,state);
 const revised=gaitRoot&&pack==='hero-v3'&&(folder==='walk'||folder==='run');
 const root=revised?gaitRoot:spec.root;
 const count=revised?((folder==='walk'||gaitRoot.endsWith('hero-gait-v5'))?7:8):(spec.counts?.[folder]??spec.frames);
 const key=`${root}/${folder}/${dir}/${count}`;
 if(!cache.has(key))cache.set(key,Array.from({length:count},(_,i)=>{
  const rev=!revised&&spec.rev?`?r=${spec.rev}`:'';
  const img=new Image();img.src=`${root}/${folder}/${dir}/frame_${String(i).padStart(3,'0')}.png${rev}`;return img;
 }));return cache.get(key);
}
export class Animator{
 // loopFrom: a looping clip wraps to this frame instead of 0, so frames before
 // it play once as an intro. holdFps (optional) is the rate once inside the loop.
 constructor(frames,fps=8,loop=true,loopFrom=0,holdFps=0){this.frames=frames;this.fps=fps;this.loop=loop;this.loopFrom=loopFrom;this.holdFps=holdFps;this.reset();}
 reset(){this._frame=0;this._t=0;this.done=false;}
 get rate(){return this.holdFps&&this._frame>=this.loopFrom?this.holdFps:this.fps;}
 update(dt){
  if(this.done&&!this.loop)return;
  this._t+=Math.max(0,dt);
  while(this._t>=1/this.rate){
   const step=1/this.rate,next=this._frame+1;
   if(next>=this.frames.length&&!this.loop){this.done=true;this._t=0;return;}
   const index=next>=this.frames.length?this.loopFrom:next;
   if(!this.frames[index].complete||!this.frames[index].naturalWidth){this._t=Math.min(this._t,step);return;}
   this._t-=step;this._frame=index;if(next>=this.frames.length)this.done=true;
  }
 }
 get image(){return this.frames[this._frame];}
}
export class PlayerSprites{
 constructor({gaitRoot=null,pack=DEFAULT_PACK}={}){
  this.gaitRoot=gaitRoot;
  this.pack=HERO_PACKS[pack]?pack:DEFAULT_PACK;
  this.packSpec=HERO_PACKS[this.pack];
  // HERO_STATES fps values were tuned for 8-frame clips. A 16-frame pack played at
  // the same fps takes twice as long: the climb drags to 1.6s, and walk/run, whose
  // fps follows ground speed, cycle the legs at half the rate the body moves, so
  // the feet slide. Scaling fps by frames/8 keeps every clip's DURATION identical.
  // Packs with per-clip counts (hero-v7) bypass it: see restFps and gaitFps.
  this.fpsScale=this.packSpec.frames/8;
  // Transition clips this pack only has as stand-ins: pickHeroState skips them (v3, v6: run-start and turn).
  this.skipStates=new Set(TRANSITION_STATES.filter(s=>(this.packSpec.standIn||[]).includes(s)));
  this.anims={};this.state='idle';this.dir='east';this._current=this.get('idle','east');this._attackHeld=false;
  // Preload movement and attack frames before their first transition.
  // Stand-in states resolve to already-cached frame arrays, so they cost no extra loads.
  for(const state of ['idle','walk','run','jump','fall','projectile-cast','energy-strike',
   'run-start','skid','jab','cross','uppercut','air-strike','dash','block'])
   for(const dir of ['east','west'])this.get(state,dir);
 }
 // Rest fps of a state. A pack with an `fps` table (hero-v7) gives each folder its own
 // on-screen rate; other packs scale the HERO_STATES rate by frames/8 (v3 and v6 unchanged).
 restFps(state){
  const spec=this.packSpec,folder=folderOf(spec,state);
  if(spec.moveArt?.[state]?.fps!==undefined)return spec.moveArt[state].fps;
  if(spec.fps?.[folder]!==undefined)return spec.fps[folder];
  // Packs without a duck clip alias it to idle, so play it at idle speed.
  return (state==='duck'&&this.pack!=='hero-v3'?HERO_STATES.idle[0]:HERO_STATES[state][0])*this.fpsScale;
 }
 // walk/run fps at a ground speed. The legs advance with distance: speed/11 and speed/14
 // were tuned per `gaitCycle` frames (v7: 7, the hero-gait-v5 cycle), so a clip of n
 // frames plays n/gaitCycle times faster and covers the same pixels per stride.
 // Packs without gaitCycle keep the pack-wide frames/8 scale.
 gaitFps(state,speed){
  const k=this.packSpec.gaitCycle?this.get(state,this.dir).frames.length/this.packSpec.gaitCycle:this.fpsScale;
  return Math.max(1,speed/(state==='walk'?11:14))*k;
 }
 get(state,dir){
  const key=`${state}/${dir}`;
  if(!this.anims[key]){
   const loop=HERO_STATES[state][1];
   const v3duck=state==='duck'&&this.pack==='hero-v3';
   const folder=folderOf(this.packSpec,state);
   this.anims[key]=new Animator(framesFor(state,dir,this.gaitRoot,this.pack),this.restFps(state),loop,
    v3duck?V3_DUCK.loopFrom:(this.packSpec.loopFrom?.[folder]??0),v3duck?V3_DUCK.holdFps:0);
  }
  return this.anims[key];
 }
 setState(state,facingRight=true){
  if(!HERO_STATES[state])throw new Error(`Unknown hero state: ${state}`);
  const dir=facingRight?'east':'west',next=this.get(state,dir);
  if(next!==this._current){
   const gait=state==='walk'||state==='run',wasGait=this.state==='walk'||this.state==='run';
   // jump <-> fall on a pack where both draw the same frames (v3) is one clip: keep the pose.
   const air=s=>s==='jump'||s==='fall',al=this.packSpec.alias;
   const sameAir=air(state)&&air(this.state)&&(al.fall||'fall')===(al.jump||'jump');
   if(state===this.state||(gait&&wasGait)||sameAir){
    next._frame=Math.floor(this._current._frame/this._current.frames.length*next.frames.length);
    next._t=this._current._t*this._current.fps/next.fps;
    next.done=state===this.state||sameAir?this._current.done:false;
   }
   else next.reset();
   this._current=next;this.state=state;this.dir=dir;
  }
 }
 update(dt,moving,right,absorbing,running,airborne,discharging,speed=0,vy=0,wallBlocked=false,status={}){
  this._footfall=false;
  // A move starts on the rising edge of status.attacking, when status.move changes
  // while attacking (combo hits chained back to back), or when the caller says so.
  const attackStart=status.attackStart!==undefined?!!status.attackStart:
   !!status.attacking&&(!this._attackHeld||(!!status.move&&status.move!==this._attackMove));
  this._attackHeld=!!status.attacking;this._attackMove=status.attacking?status.move:undefined;
  const state=pickHeroState({...status,attackStart,moving,absorbing,running,airborne,discharging,vy},
   {state:this.state,done:this._current.done},{skip:this.skipStates});
  this.setState(state,right);
  if (status.traversalPaused) return;
  if(attackStart&&ATTACK_CLIPS.includes(state))this._current.reset();
  // Velocity-picked airborne pose: always for jump, and for fall when the pack has
  // no fall clip of its own (hero-v3 aliases fall to jump), so v3 looks as before.
  // A pack with its own jump fps (hero-v7) plays jump as a timed clip instead.
  if((state==='jump'&&this.packSpec.fps?.jump===undefined)||(state==='fall'&&(this.packSpec.alias.fall||'fall')==='jump')){
   // Velocity picks the airborne pose rather than a timer. The index is
   // expressed against the original 8-frame pack and scaled to whatever the
   // active pack has, so a 16-frame pack uses the whole arc instead of its
   // first third. Crouch/landing frames stay available to future transitions.
   const slot=vy < -220?1:vy < -50?2:vy<50?4:5;
   const n=this._current.frames.length;
   this._current._frame=Math.min(n-1,Math.round(slot*n/8));
   return;
  }
  // Both gaits advance with traveled distance; sprint acceleration stays in sync.
  this._current.fps=state==='walk'||state==='run'?this.gaitFps(state,speed):this.restFps(state);
  const before=this._current._frame;
  this._current.update(dt);
  if((state==='walk'||state==='run')&&speed>20){
   const half=Math.floor(this._current.frames.length/2);
   const after=this._current._frame;
   this._footfall=after!==before&&(after===0||after===half);
  }
 }
 get currentFrame(){
  const img=this._current.image;if(img.complete&&img.naturalWidth)return img;
  return this.get('idle',this.dir).frames.find(f=>f.complete&&f.naturalWidth)||img;
 }
  // A foot lands at the start and midpoint of each locomotion loop. Read this
  // after update(), so audio follows the displayed frame even as speed ramps.
  get footfall(){return this._footfall || false;}
}
