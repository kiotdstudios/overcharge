// Boot the real main.js against the existing QA fixture. Feed the animation
// loop deterministic frame times and Web Gamepad API snapshots, not fake DOM
// keyboard presses. Canvas records text only; a real browser/hardware smoke
// test is still required to validate presentation and physical devices.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const listeners = {};
const texts = [];
const ctx = new Proxy({}, { get: (_, k) => {
  if (k === 'fillText' || k === 'strokeText') return s => texts.push(String(s));
  if (k === 'measureText') return s => ({ width: String(s).length * 6 });
  if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
  return () => {};
}, set:()=>true });
const element = () => ({ style:{}, getContext:()=>ctx, appendChild(){}, remove(){}, addEventListener(){} });
const canvas = element();
const loc = { hostname:'example.test', search:'?fixture=hero-mechanics&audio=off' };
globalThis.location = loc;
globalThis.window = { location:loc, innerWidth:1280, innerHeight:720,
  addEventListener(n,f){ (listeners[n]??=[]).push(f); }, removeEventListener(){} };
globalThis.document = { hidden:false, hasFocus:()=>true, addEventListener(){}, createElement:element,
  getElementById(id){return id==='game'?canvas:null;}, body:element(), head:element() };
globalThis.Image=class { constructor(){this.complete=true;this.naturalWidth=128;this.naturalHeight=128;} addEventListener(){} };
globalThis.fetch=async path => {
  try { const text=await fs.readFile(path,'utf8'); return {ok:true,json:async()=>JSON.parse(text)}; }
  catch {return {ok:false,status:404};}
};
const pad={index:0,id:'DualSense',mapping:'standard',connected:true,axes:[0,0,0,0],
  buttons:Array.from({length:18},()=>({pressed:false,value:0}))};
Object.defineProperty(globalThis.navigator,'getGamepads',{configurable:true,value:()=>[pad]});
const queue=[];
globalThis.requestAnimationFrame=cb=>{queue.push(cb);return queue.length;};
const {mechanicsSnapshot}=await import('../src_scroll/main.js');
for(let i=0;i<100 && !queue.length;i++) await new Promise(r=>setTimeout(r,10));
assert.ok(queue.length,'real main.js completed its async boot');
let time=0, checks=1;
const frame=(n=1)=>{for(let i=0;i<n;i++){const cb=queue.shift();assert.ok(cb);time+=1000/60;cb(time);}};
const button=(i,pressed)=>{pad.buttons[i].pressed=pressed;pad.buttons[i].value=pressed?1:0;};
const check=(condition,label)=>{assert.ok(condition,label);checks++;console.log('  ✓ '+label);};
frame(30);
check(mechanicsSnapshot()?.grounded,'real fixture boots and lands the player');
const x=mechanicsSnapshot().x;
pad.axes[0]=1; frame(16);
check(mechanicsSnapshot().x>x,'main loop polls the pad before player update');
button(9,true);frame();
const paused=mechanicsSnapshot();
texts.length=0;frame(40);
check(texts.includes('PAUSED') && texts.includes('[OPTIONS] RESUME'),'real main loop renders pause overlay');
check(mechanicsSnapshot().x===paused.x && mechanicsSnapshot().y===paused.y,'pause freezes actual player simulation');
check(mechanicsSnapshot().charge===paused.charge,'charge stays unchanged while paused');
button(9,false);frame();button(9,true);frame();button(9,false);frame(12);
check(mechanicsSnapshot().x>paused.x,'Options resumes game loop');
pad.axes[0]=0;frame(20);
for(const f of listeners.keydown||[])f({code:'ArrowLeft',preventDefault(){}});
const before=mechanicsSnapshot().x;frame(14);
for(const f of listeners.keyup||[])f({code:'ArrowLeft',preventDefault(){}});
check(mechanicsSnapshot().x<before,'keyboard still moves player through the same main loop');
button(9,true);frame();button(9,false);frame();
button(0,true);frame();button(0,false);frame();
texts.length=0;frame();
check(!texts.includes('PAUSED'),'Cross can also resume from pause');
console.log(`RESULTS: ${checks} passed, 0 failed`);
