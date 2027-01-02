// Exercise the actual input adapter, Player, Level and Canvas text paths.
// Standard Web Gamepad API snapshots are injected; no physical gamepad required.
import { Player, Level, Input, held, step, flat } from './support/headless.mjs';
import { CLIMBABLE_LADDER_SRC } from '../src_scroll/level.js';
import { drawHUD, drawWorldPrompts, drawPause } from '../src_scroll/ui.js';

let pass=0, fail=0;
const ok = (c, text) => {
  if (c) { pass++; console.log('  ✓ ' + text); }
  else { fail++; console.error('  ✗ ' + text); }
};
const pad = { index:0, id:'DualSense Wireless Controller (Vendor: 054c)', mapping:'standard',
  connected:true, axes:[0,0,0,0], buttons:Array.from({length:18},()=>({pressed:false,value:0})) };
let pads = [pad], focus = true;
let vibrations = [];
pad.vibrationActuator = { playEffect: (name,data) => { vibrations.push({name,data}); return Promise.resolve('complete'); } };
Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable:true, value:()=>pads });
document.hasFocus = () => focus;
const neutral = () => { pad.axes.fill(0); for (const b of pad.buttons) { b.pressed=false; b.value=0; } };
const btn = (i, value=1) => { pad.buttons[i].value=value; pad.buttons[i].pressed=value===1; };
const poll = () => Input.pollGamepad();
const next = () => { poll(); Input.update(); };
const run = (p,l,n=1) => { for (let i=0;i<n;i++) { poll(); step(p,l); } };
const release = () => { neutral(); next(); };
const close = (a,b) => Math.abs(a-b)<1e-5;

poll();
ok(Input.inputDevice()==='keyboard', 'idle connected controller does not replace keyboard prompts');
pad.axes[0]=0.17; poll();
ok(!Input.held('ArrowRight'), 'stick drift below dead zone is ignored');
pad.axes[0]=0.9; poll();
ok(Input.held('ArrowRight') && Input.pressed('ArrowRight'), 'left stick movement has first-frame edge');
ok(Input.inputDevice()==='playstation', 'DualSense identified as PlayStation');
Input.update(); poll();
ok(Input.held('ArrowRight') && !Input.pressed('ArrowRight'), 'held button is not re-pressed each frame');
held(['ArrowRight']); neutral(); poll();
ok(Input.held('ArrowRight') && !Input.released('ArrowRight'), 'pad release cannot clear a real held keyboard key');
held([]); poll();
ok(Input.released('ArrowRight'), 'combined release occurs once both devices release');
Input.update();
ok(Input.inputDevice()==='keyboard', 'last keyboard input restores keyboard prompts');

for (const [i,key] of [[0,'PadJump'],[1,'ArrowDown'],[2,'KeyK'],[3,'KeyQ'],[4,'KeyJ'],[5,'KeyL'],
 [6,'KeyE'],[7,'PadTransfer'],[8,'KeyH'],[9,'Escape'],[10,'ShiftLeft'],[11,'KeyI'],[12,'KeyG'],
 [13,'ArrowDown'],[14,'ArrowLeft'],[15,'ArrowRight'],[17,'KeyH']]) {
  release(); btn(i); poll(); ok(Input.pressed(key), 'button '+i+' maps to '+key); Input.update();
}
release(); btn(6,0.2); poll(); ok(!Input.held('KeyE'),'partial trigger below threshold is ignored');
btn(6,0.55); poll(); ok(Input.pressed('KeyE'),'analog trigger crosses threshold without requiring click');
release(); btn(7); poll(); ok(!Input.held('Space'),'transfer trigger cannot start or exit menus via Space');
release(); btn(0); poll(); ok(Input.pressed('PadConfirm'),'Cross confirms menus independently'); release();

const level=flat(), p=new Player(64,418);
run(p,level,20);
const startX=p.x;
pad.axes[0]=1; run(p,level,24);
ok(p.x>startX+10, 'left stick moves the actual Player');
release(); run(p,level,35);
pad.axes[1]=-1; run(p,level,10);
ok(p.grounded, 'left stick up alone does not make Player jump outside a ladder');
release(); btn(0); run(p,level);
ok(!p.grounded && p.vy<0, 'Cross jumps through actual movement code');
release(); run(p,level,100);
btn(1); run(p,level,3); ok(p.ducking,'Circle ducks the Player'); release(); run(p,level,10);
btn(4); run(p,level); ok(p.dashing,'L1 uses the existing dash'); release(); run(p,level,100);
btn(11); run(p,level,3); ok(p.blocking,'R3 holds the existing block'); release(); run(p,level,15);
p.giveEnergy(10); pad.axes[0]=1; btn(10); run(p,level,15);
ok(p.chargeSprinting,'L3 uses existing charge sprint'); release(); run(p,level,40);

const ladder = {src:CLIMBABLE_LADDER_SRC,x:192,y:256,w:32,h:192};
const climbLevel=new Level({cols:20,tiles:Array(360).fill(0),decorations:[ladder]});
const climber=new Player(198,386);
pad.axes[1]=-1; run(climber,climbLevel,10);
ok(climber._ladder && climber.y<386,'left stick up climbs real ladder'); release();
const grappleLevel=flat(); grappleLevel.grappleAnchors=[{x:180,y:280}];
const grappler=new Player(64,418); btn(12); run(grappler,grappleLevel,25);
ok(grappler._grapple && grappler.y<380,'D-pad up grapples through existing mechanic'); release(); run(grappler,grappleLevel);

const sourceLevel=new Level({cols:30, tiles:Array.from({length:30*18},(_,i)=>Math.floor(i/30)>=16?10:0),
  sources:[{id:'source',x:100,y:484,charge:4}],gates:[{id:'gate',x:180,y:448,w:32,h:64,required:2}],
  playerStart:{x:96,y:480}});
const powered=new Player(115,480); run(powered,sourceLevel,20);
btn(6); run(powered,sourceLevel,220);
ok(powered.usableEnergy>3.9 && sourceLevel.sources[0].drained,'L2 drains actual source and gains its charge');
release(); const before=powered.usableEnergy;
powered.x=150; run(powered,sourceLevel,15); btn(7); for (let i=0;i<220 && !sourceLevel.gates[0].open;i++) run(powered,sourceLevel);
ok(sourceLevel.gates[0].open && close(before-powered.usableEnergy,2),'R2 pays actual gate without changing energy economy'); release();
const pipLevel = new Level({cols:30, tiles:Array.from({length:30*18},(_,i)=>Math.floor(i/30)>=16?10:0),
  gates:[{id:'pip',x:180,y:448,w:32,h:64,required:8}],playerStart:{x:150,y:480}});
const pipPlayer = new Player(150,480); run(pipPlayer,pipLevel,20);
pipPlayer.setEnergyState(0,1); const pipBefore=pipPlayer.usableEnergy;
btn(3); run(pipPlayer,pipLevel); ok(pipLevel.gates[0].open && close(pipBefore-pipPlayer.usableEnergy,8),'Triangle spends one banked pip through existing instant gate action'); release();

const boltLevel=flat(), shooter=new Player(100,418);
shooter.giveEnergy(10); run(shooter,boltLevel,20);
pad.axes[3]=-1; btn(5); run(shooter,boltLevel);
ok(shooter._bolts.length>0 && shooter._bolts[0].vy<0 && Math.abs(shooter._bolts[0].vx)<1e-5,'right stick aims actual bolt upward independently');
ok(shooter.grounded && !shooter.ducking,'aiming does not jump or duck');
release(); run(shooter,boltLevel,70);
pad.axes[2]=-1; pad.axes[3]=-1; poll();
const aim=Input.gamepadAim(); ok(aim[0]<0 && aim[1]<0 && close(Math.hypot(...aim),1),'eight-way diagonal aim is normalized'); release();

btn(6); poll(); Input.vibrate(80,0.3,0.2);
ok(vibrations.length===1 && vibrations[0].data.duration===80,'supported rumble actuator is called');
Input.update(); pads=[]; poll();
ok(Input.released('KeyE') && Input.consumeInterruption() && Input.inputDevice()==='keyboard','disconnect clears held input and reports interruption');
Input.update();
pads=[pad]; poll(); ok(!Input.held('KeyE'),'reconnected held trigger must return to neutral');
neutral(); next(); btn(6); poll(); ok(Input.pressed('KeyE'),'controller re-arms after neutral'); release();
pad.id='Xbox Wireless Controller (Vendor: 045e)';
btn(2); poll(); ok(Input.inputDevice()==='xbox' && Input.promptKey('KeyK','K')==='X','Xbox shows X, not Square'); release();
ok(Input.promptKey('KeyE','E')==='LT' && Input.promptKey('Space','SPACE')==='RT','Xbox prompts show LT/RT');
const texts=[];
const ctx=new Proxy({}, {get:(_,k)=> {
  if(k==='fillText'||k==='strokeText')return s=>texts.push(String(s));
  if(k==='measureText')return s=>({width:String(s).length*6});
  if(k==='createLinearGradient'||k==='createRadialGradient')return ()=>({addColorStop(){}});
  return ()=>{};
},set:()=>true});
drawHUD(ctx,shooter,boltLevel,1);
ok(texts.includes('LT') && texts.includes('RT') && texts.includes('MENU'),'actual HUD displays controller bindings');
drawWorldPrompts(ctx,{nearSource:{cx:100,y:100,drained:false}},0,[]);
ok(texts.includes('[LT] ABSORB'),'world prompt changes to active controller');
drawPause(ctx);
ok(texts.includes('PAUSED') && texts.includes('[MENU] RESUME'),'pause overlay displays controller resume button');
held(['KeyE']); poll(); texts.length=0;
drawWorldPrompts(ctx,{nearSource:{cx:100,y:100,drained:false}},0,[]);
ok(texts.includes('[E] ABSORB'),'keyboard prompt returns as soon as keyboard is used');
held([]); release();
btn(7); poll(); Input.update(); focus=false; poll();
ok(!Input.held('PadTransfer') && Input.consumeInterruption(),'focus loss clears held trigger and reports interruption');
focus=true; poll(); ok(!Input.held('PadTransfer'),'held trigger remains suppressed after focus returns');
neutral(); next(); btn(7); poll(); ok(Input.pressed('PadTransfer'),'trigger re-arms after focus returns and stick/buttons neutral'); release();
ok(Input.gamepadFamily('Wireless Controller (Vendor: 054c)')==='playstation' && Input.gamepadFamily('Xbox Wireless Controller')==='xbox','family detection handles common browser device IDs');
console.log(`\nRESULTS: ${pass} passed, ${fail} failed`);
if(fail) process.exit(1);
