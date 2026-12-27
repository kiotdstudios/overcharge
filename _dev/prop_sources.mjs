// PROP SOURCES — absorbable electric props (CHIEF 2026-09-26)
// "the new electric HVAC unit and the other electric props need to be filtered together and
//  are new absorbable assests; i put the lamp on lvl 1 but doesnt let me absorb it"
// The lamp was placed as a DECORATION, which is inert art. These assertions cover the whole
// chain: manifest declares it spawnable, the editor writes a real source, the runtime builds
// it with the right kind and art, and the player can actually walk up and drain it.
const _L={};
globalThis.window={addEventListener:(t,f)=>{(_L[t]=_L[t]||[]).push(f);},removeEventListener(){},innerWidth:1600,innerHeight:900,location:{search:''},dispatchEvent(){}};
globalThis.document={getElementById:()=>null,addEventListener:(t,f)=>{(_L[t]=_L[t]||[]).push(f);},removeEventListener(){},body:{style:{}},hidden:false,createElement:()=>({getContext:()=>null,style:{}})};
globalThis.Event=class{constructor(n){this.type=n;}};
globalThis.Image=class{constructor(){this.complete=true;this.naturalWidth=64;this.naturalHeight=64;this._s='';}set src(v){this._s=v;}get src(){return this._s;}addEventListener(n,f){if(n==='load')f&&f();}};
globalThis.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
globalThis.sessionStorage={getItem:()=>null,setItem(){}};
globalThis.fetch=globalThis.fetch||(async()=>({ok:false,status:404,json:async()=>({}),text:async()=>''}));
import fs from 'node:fs';
const Input=await import('../src_scroll/input.js');
const { Level }=await import('../src_scroll/level.js');
const { Player }=await import('../src_scroll/player.js');
const EL=await import('../src_scroll/electricity.js');
const SV=await import('../src_scroll/source-visuals.js');
const C=await import('../src_scroll/constants.js');

let pass=0, fail=0;
const ok=(c,m,d='')=>{ if(c){pass++;console.log(`  \u2713 ${m}${d?' — '+d:''}`);} else {fail++;console.log(`  \u2717 ${m}${d?' — '+d:''}`);} };
const sec=t=>console.log(`\n[ ${t} ]`);
const fire=(t,c)=>{for(const f of (_L[t]||[]))f({code:c,preventDefault(){}});};
const manifest=JSON.parse(fs.readFileSync('assets/ASSET_MANIFEST.json','utf8').replace(/^\uFEFF/,''));
const PROPS=['prop_ncp_fuse_box','prop_ncp_tire_sign','prop_ncp_plug_sign','prop_ncp_book_sign','prop_ncp_neon_sign','prop_ncp_security_camera','prop_ncp_streetlight','prop_ncp_vending_machine','prop_ncp_atm_machine','prop_mior_power_node','prop_mior_neon_sign_box','prop_mior_street_lamp','prop_mior_ac_unit_big','prop_mior_alarm_beacon','prop_mior_billboard_safer_tomorrow','prop_mior_mior_van'];

sec('Manifest: HVAC and the props filter TOGETHER, and all are placeable');
{
  const el = manifest.assets.filter(a=>(a.tags||[]).includes('electric'));
  ok(el.length === 19 && el.some(a => a.id === 'night_city_charge_platform'),
    'the Electric filter includes the charge platform', 'generator + HVAC source + 16 props (9 night city, 7 MIOR) + platform');
  ok(el.some(a=>a.id==='source_hvac'), 'HVAC is one of them',
    'Chief: "the new electric HVAC unit and the other electric props need to be filtered together"');
  for (const id of PROPS) {
    const a = manifest.assets.find(x=>x.id===id);
    ok(!!a, `${id} is in the assets array`, a ? '' : 'if it is in _runtime_state_sprites the browser cannot see it');
    if (!a) continue;
    ok((a.tags||[]).includes('electric'), `${id} carries the electric tag`);
    ok(a.spawnsKind === 'source-prop', `${id} declares spawnsKind source-prop`,
      'without this the editor places it as inert decoration, which is the reported bug');
    ok(Number.isFinite(a.frame_count) && a.frame_count >= 7,
      `${id} declares >= 7 frames`, 'frame 6 is the drained state per Aki\u2019s notes');
  }
  // Every frame Aki documents must exist on disk, or a drained prop renders as nothing.
  for (const id of PROPS) {
    const a = manifest.assets.find(x=>x.id===id); if(!a) continue;
    const dir = String(a.path).replace(/[^/]*$/,'');
    let missing = 0;
    for (let i=0;i<a.frame_count;i++) if(!fs.existsSync(`${dir}${String(i).padStart(2,'0')}.png`)) missing++;
    ok(missing === 0, `${id}: all ${a.frame_count} frame files exist`, missing?`${missing} missing`:'');
  }
}

sec('Runtime: kind:\'prop\' survives construction and loads its own art');
{
  const a = manifest.assets.find(x=>x.id==='prop_ncp_streetlight');
  const dir = String(a.path).replace(/[^/]*$/,'');
  const s = new EL.ElectricalSource({ id:'t', x:100, y:100, charge:4, kind:'prop',
    sprite:dir, frames:a.frame_count, artW:a.frame_width, artH:a.frame_height });
  ok(s.kind === 'prop', 'kind stays "prop"',
    'it was previously whitelisted to hvac/light only, so a prop silently became a generator');
  ok(s._frames.length === a.frame_count, `loaded ${a.frame_count} frames`);
  ok(s._frames[0].src === `${dir}00.png`, 'first frame is 00.png', s._frames[0].src);
  ok(s._frames[6].src === `${dir}06.png`, 'drained frame is 06.png');
  // geometry: art bottom on the hitbox bottom, centred
  const b = SV.sourceBox(s);
  ok(b.dW === a.frame_width && b.dH === a.frame_height, 'box uses the prop\u2019s own art size',
    `${b.dW}x${b.dH}`);
  ok(Math.abs(b.dY + b.dH - 192 * 11 / 444 - (s.y + s.h)) < 1e-9, 'visible streetlight base sits on the hitbox bottom',
    'so a 192px lamp stands on the floor instead of floating by its own height');
  ok(Math.abs((b.dX + b.dW/2) - s.cx) < 0.01, 'art is horizontally centred on the hitbox');
  // a generator must be untouched by all of this
  const g = new EL.ElectricalSource({ id:'g', x:100, y:100, charge:4 });
  ok(g.kind === 'generator', 'a plain source is still a generator');
  const gb = SV.sourceBox(g);
  ok(gb.dW === 64 && gb.dH === 64, 'generator box is still 64x64', 'prop geometry must not leak');
}

sec('Frame states follow Aki\u2019s notes — OBSERVED THROUGH THE REAL draw() CALL');
{
  // REWRITTEN. My first version computed the frame with a copy of my own formula and
  // asserted that. Deleting the `kind === 'prop'` dispatch from draw() left the suite at a
  // clean 50/0, because nothing here actually invoked the renderer — I was testing my
  // arithmetic, not the game. Same vacuous shape as the camera "0..578" check.
  // Now: a recording ctx captures what draw() really puts on screen, so the assertion fails
  // if the dispatch is removed, if the art is drawn at the wrong size, or if the frame
  // ranges drift from Aki's documented sheet.
  const recCtx = () => { const calls=[]; return { calls,
    save(){}, restore(){}, fillRect(){}, strokeRect(){}, fillText(){},
    set fillStyle(v){}, set strokeStyle(v){}, set font(v){}, set globalAlpha(v){},
    set shadowColor(v){}, set shadowBlur(v){}, set textAlign(v){}, set lineWidth(v){},
    beginPath(){}, moveTo(){}, lineTo(){}, arc(){}, fill(){}, stroke(){}, closePath(){},
    createRadialGradient(){ return { addColorStop(){} }; },
    createLinearGradient(){ return { addColorStop(){} }; },
    translate(){}, rotate(){}, scale(){}, clip(){}, rect(){}, drawImage(img,dx,dy,dw,dh){ calls.push({src:img&&img.src,dx,dy,dw,dh}); } }; };
  const mk = () => new EL.ElectricalSource({ id:'t', x:100, y:100, charge:4, kind:'prop',
    sprite:'assets/objects/night-city-props/streetlight/', frames:8, artW:192, artH:192 });
  // frame index actually DRAWN, parsed back out of the sprite filename
  const drawnFrame = (s) => { const c=recCtx(); s.draw(c);
    const last=c.calls[c.calls.length-1];
    if(!last || !last.src) return null;
    const m=String(last.src).match(/(\d+)\.png$/); return m ? Number(m[1]) : null; };

  const s1 = mk();
  ok(drawnFrame(s1) !== null, 'draw() actually draws a prop sprite',
    'if draw() does not dispatch to the prop path this is null and everything below is moot');
  const c0 = recCtx(); s1.draw(c0);
  ok(c0.calls.length === 1 && c0.calls[0].dw === 192 && c0.calls[0].dh === 192,
    'drawn at the prop\u2019s own 192x192, once', JSON.stringify(c0.calls[0]));
  ok(Math.abs(c0.calls[0].dy + 192 - 192 * 11 / 444 - (s1.y + s1.h)) < 1e-9, 'and with its visible feet on the hitbox bottom');

  const idle=new Set(); for(let i=0;i<60;i++){ s1.update(1/60); idle.add(drawnFrame(s1)); }
  ok([...idle].every(f=>f<=1), 'idle draws only frames 0-1', '['+[...idle].sort().join(',')+']');

  const s2 = mk(); const abs=new Set();
  for(let i=0;i<60;i++){ s2.drain(0.01); s2.update(1/60); abs.add(drawnFrame(s2)); }
  ok([...abs].every(f=>f>=2&&f<=5), 'while draining, draws only frames 2-5', '['+[...abs].sort().join(',')+']');
  ok(abs.size>1, 'and animates rather than freezing on one frame');

  for(let i=0;i<20;i++) s2.update(1/60);
  ok(drawnFrame(s2)<=1, 'shortly after release it stops drawing the absorbing frames',
    'a stuck tell would read as "still absorbing" when nothing is');

  const s3 = mk(); while(!s3.drained) s3.drain(1); s3.update(1/60);
  ok(drawnFrame(s3)===6, 'drained draws frame 6');
  const dead=new Set(); for(let i=0;i<40;i++){ s3.update(1/60); dead.add(drawnFrame(s3)); }
  ok(dead.size===1 && dead.has(6), 'and a dead prop NEVER animates again', '['+[...dead].join(',')+']');

  // A generator must still go down the generator path, not the prop one.
  const g = new EL.ElectricalSource({ id:'g', x:100, y:100, charge:4 });
  const cg = recCtx(); g.draw(cg);
  const gsrc = (cg.calls[0]||{}).src || '';
  ok(/generator/.test(gsrc), 'a generator still draws generator art', gsrc || '(nothing drawn)');
}

sec('Level 1: Chief\u2019s lamp is a real source he can walk to and drain');
{
  const def=JSON.parse(fs.readFileSync('src_scroll/levels/level1.json','utf8'));
  const lamp=(def.sources||[]).find(s=>s.kind==='prop');
  ok(!!lamp, 'level1 has a prop source', 'this is the lamp Chief placed');
  // Night-city-props art is shared by pure decoration (bus stop, pylon, ladder — never
  // absorbable) AND charged objects (lamp, vending machine), which can go both ways. The
  // real invariant isn't "no night-city-props decoration", it's "no object placed twice":
  // once something is a real source, it must not ALSO sit in decorations[] at the same spot.
  const propSources = (def.sources||[]).filter(s=>s.kind==='prop');
  // Position-only matching is too tight: a hand- or editor-placed duplicate rarely lands
  // within a few px. A real duplicate instead shares the SAME sprite sheet (same art
  // directory) AND sits within half the art's footprint of the source, which is the
  // actual "this is the same object drawn twice" signature, not an exact-pixel one.
  const sameSheet = (d, s) => (d.src||'').startsWith((s.sprite||'').replace(/\/$/, ''));
  const duplicated = (def.decorations||[]).filter(d =>
    propSources.some(s => sameSheet(d, s) &&
      Math.abs((d.x??NaN)-s.x) < (s.artW||64)/2 && Math.abs((d.y??NaN)-s.y) < (s.artH||64)/2));
  ok(duplicated.length===0,
    'and no prop source is ALSO duplicated as a decoration (same art, overlapping position)',
    duplicated.length ? JSON.stringify(duplicated.map(d=>d.id||d.src)) : 'none found');
  if (lamp) {
    const lv0=new Level(def); const s=lv0.sources.find(x=>x.kind==='prop');
    const b=SV.sourceBox(s);
    // Chief has re-placed the lamp in the Builder since this was written, so assert the
    // anchoring CONTRACT (art centred on the hitbox, art bottom on the hitbox bottom, minus
    // the streetlight's 11px transparent padding) rather than one historical position.
    const expX = s.x + s.w / 2 - 96, expY = s.y + s.h - 192 + 192 * 11 / 444;
    ok(Math.abs(b.dX - expX) < 1e-9 && Math.abs(b.dY - expY) < 1e-9, 'art accounts for transparent padding at the grounded position',
      `dX=${b.dX} dY=${b.dY}, expected (${expX},${expY})`);
    // Not sunk into the roof (the original bug), and not visibly hovering either.
    const col = Math.floor((s.x + s.w / 2) / 32);
    let surf = null;
    for (let r = Math.floor(s.y / 32); r < def.tiles.length / def.cols; r++) {
      const v = def.tiles[r * def.cols + col]; if (v === 1 || v === 2 || v >= 10) { surf = r * 32; break; } }
    const base = s.y + s.h;
    ok(surf !== null && base <= surf && surf - base <= 8, 'and the lamp base rests ON the surface, not 5px into it',
      `base=${base} surface=${surf}`);
  }
  // The real thing: walk there from spawn and hold E.
  const lv=new Level(def);
  const lamp2=lv.sources.find(s=>s.kind==='prop');
  const p=new Player(def.playerStart.x, def.playerStart.y);
  const dir = lamp2.cx < p.cx ? 'KeyA' : 'KeyD';
  fire('keydown',dir);
  let arrived=false;
  // Level 1 now has a one-tile step before the lamp, so hop when blocked, as a player would.
  let lastX=p.x, stuck=0, jumping=0;
  for(let i=0;i<3000;i++){ p.update(1/60,lv); lv.update(1/60,p); Input.update();
    if(lamp2.inRange(p.cx,p.cy)){arrived=true;break;} if(p.y>lv.pxH+80) break;
    if(jumping>0 && --jumping===0) fire('keyup','ArrowUp');
    stuck = Math.abs(p.x-lastX) < 0.01 ? stuck+1 : 0; lastX=p.x;
    if(stuck>10 && p.grounded && jumping===0){ fire('keydown','ArrowUp'); jumping=20; stuck=0; } }
  if(jumping>0) fire('keyup','ArrowUp');
  fire('keyup',dir);
  ok(arrived, 'the player can WALK to it from spawn', 'unreachable energy is not energy');
  const before=p.charge+p.bankedPips*C.MAX_CHARGE;
  const want=lamp2.charge;                       // the lamp's authored charge (Level 1 lamps are 3 since round 15)
  fire('keydown','KeyE');
  let saw=false;
  for(let i=0;i<120;i++){ p.update(1/60,lv); lv.update(1/60,p); Input.update(); if(p.absorbing) saw=true; }
  fire('keyup','KeyE');
  const after=p.charge+p.bankedPips*C.MAX_CHARGE;
  ok(saw, 'holding E sets player.absorbing');
  ok(want >= 3 && after-before > want-0.1, `and transfers the lamp's full charge, ${want} (got ${(after-before).toFixed(2)})`,
    'this is the exact thing Chief reported as not working');
  ok(lamp2.drained, 'the lamp ends up drained');
}

sec('Palette: HVAC and the props are in ONE filter, and nothing else leaked in');
{
  // Chief could not find HVAC next to the props because source_hvac was hidden from the
  // palette entirely by generation.eligible:false — and there is no + HVAC button either,
  // so it was unplaceable by any route. These assertions pin the fix AND its blast radius,
  // because loosening a visibility rule is exactly the kind of change that quietly surfaces
  // art Aki retired on purpose.
  const S = await import('../editor/state.js');
  S.state.manifest = { items: manifest.assets.map(a=>({ id:a.id, name:a.id, category:a.category,
    tags:a.tags||[], path:a.path||'', raw:a, width:a.frame_width, height:a.frame_height })) };
  const setF = (o) => { S.state.filter = Object.assign({ category:'all', search:'',
    purpleCityOnly:false, purpleRooftopOnly:false, blueRooftopOnly:false, hvacOnly:false,
    nightCityRailOnly:false, electricOnly:false }, o); };
  const ids = () => S.filteredManifestItems().map(i=>i.id);

  setF({ electricOnly:true });
  const el = ids();
  ok(el.length === 19 && el.includes('night_city_charge_platform'),
    'the Electric filter shows the charge platform alongside existing sources', el.join(', '));
  ok(el.includes('electrical_generator'), 'Generator is visible under Electric');
  ok(el.includes('source_hvac'), 'HVAC is in it — filtered TOGETHER with the props',
    'this is the literal request');
  ok(PROPS.every(p=>el.includes(p)), 'and all 6 props are in it');

  setF({});
  const all = ids();
  ok(all.includes('source_hvac'), 'HVAC is visible in the unfiltered palette at all',
    'it was invisible before, with no spawn button either — unplaceable by any route');
  for (const id of ['env_rt_tile_purple_b','env_rt_tile_purple_c','env_rt_tile_light_a'])
    ok(!all.includes(id), `retired art ${id} stays hidden`, 'retired means retired');
  for (const id of ['gate_electric_closed','wall_switch','electric_fence',
                    'env_rt_tile_purple_a','env_rt_tile_accent_a'])
    ok(!all.includes(id), `generator-ineligible non-spawn ${id} stays hidden`,
      'the exemption is scoped to spawn assets, so Aki\u2019s palette is otherwise unchanged');
  ok(all.includes('prop_ncp_tire_sign'), 'the tire sign is visible in the unfiltered palette');

  setF({blueRooftopOnly:true});
  const blue=S.filteredManifestItems();
  ok(blue.length===18 && blue.every(i=>i.path.includes('/blue_rooftop/')), 'Blue Rooftop contains only its 18 pack assets');
  ok(!ids().some(id=>['player_spawn','chest','drone_enemy','wheel_drone','electrical_generator'].includes(id)), 'unrelated spawn objects do not leak into Blue Rooftop');
  setF({purpleRooftopOnly:true});
  const purple=S.filteredManifestItems();
  ok(purple.length===21 && purple.every(i=>i.category==='tile' && i.path.includes('/purple_rooftop/tiles/')), 'Purple Rooftop shows exactly its 21 active tiles');
  ok(!purple.some(i=>i.tags.includes('hvac') || i.path.includes('/blue_rooftop/')), 'Purple Rooftop excludes HVAC and Blue Rooftop assets');

  setF({ hvacOnly:true });
  ok(ids().includes('source_hvac'), 'and HVAC still appears under its own HVAC filter too');
}

sec('BOTH renderers draw the prop art — Builder AND game');
{
  // THIS SECTION EXISTS BECAUSE I SHIPPED THIS BUG.
  // Chief: "street light showing like a generator". My earlier assertions drove
  // ElectricalSource.draw() through a recording ctx and passed, so I declared the art
  // correct — but the BUILDER has a completely separate renderer, editor/renderer.js
  // _drawSources, which handled 'hvac' and fell through to hardcoded generator art for
  // anything else. The runtime was right the whole time; only the Builder was wrong, and I
  // never looked at it.
  // There are TWO draw paths for every gameplay object. Asserting one and claiming the
  // feature works is the same narrow-check habit as testing the drone at its own height.
  const recorder = () => { const calls=[]; return new Proxy({calls},{ get:(t,k)=>{
    if(k==='calls') return calls;
    if(k==='drawImage') return (img,...a)=>{ if(img&&img.src) calls.push({src:String(img.src),a}); };
    if(k==='createRadialGradient'||k==='createLinearGradient') return ()=>({addColorStop(){}});
    if(k==='measureText') return ()=>({width:10});
    if(k==='canvas') return {width:800,height:600};
    return ()=>{}; }, set:()=>true}); };
  const def = JSON.parse(fs.readFileSync('src_scroll/levels/level1.json','utf8'));
  // Level 1 no longer contains a generator, so add one ordinary source to prove the prop
  // branch does not hijack non-prop sources (in view of both cameras below).
  def.sources = [...def.sources, { id:'GEN_FIXTURE', x:192, y:420, charge:4, label:'GEN' }];

  // ── GAME ──
  {
    const lv = new Level(def);
    const ctx = recorder();
    lv.draw(ctx, 0, 0, 1600, 900);
    const srcs = [...new Set(ctx.calls.map(c=>c.src))];
    ok(srcs.some(s=>/night-city-props\/streetlight/.test(s)),
      'GAME draws the streetlight art for the lamp', srcs.filter(s=>/props|generator/.test(s)).join(' | '));
    const lamp = ctx.calls.find(c=>/streetlight/.test(c.src));
    ok(lamp && lamp.a[2]===192 && lamp.a[3]===192, 'GAME draws it at its own 192x192',
      lamp ? `w=${lamp.a[2]} h=${lamp.a[3]}` : 'not drawn');
    // The two real generators must still use generator art.
    ok(srcs.some(s=>/generator/.test(s)), 'GAME still draws generator art for an ordinary GEN source',
      'the prop branch must not hijack ordinary sources');
  }

  // ── BUILDER ──
  {
    const S = await import('../editor/state.js');
    const R = await import('../editor/renderer.js');
    S.state.level  = structuredClone(def);
    S.state.camera = { x:100, y:300, zoom:1 };
    const ctx = recorder();
    R.render(ctx, { width:800, height:600 });
    const srcs = [...new Set(ctx.calls.map(c=>c.src))];
    ok(srcs.some(s=>/night-city-props\/streetlight\/00\.png$/.test(s)),
      'BUILDER draws the streetlight art too — this is what Chief reported',
      srcs.filter(s=>/props|generator/.test(s)).join(' | ') || 'nothing relevant drawn');
    const lamp = ctx.calls.find(c=>/streetlight/.test(c.src));
    ok(lamp && lamp.a[2]===192 && lamp.a[3]===192, 'BUILDER draws it at its own 192x192, not 64x64',
      lamp ? `w=${lamp.a[2]} h=${lamp.a[3]}` : 'not drawn');
    // Geometry must agree with the runtime: sourceBox world pos minus camera (100,300), zoom 1.
    const firstLamp = def.sources.find(x=>x.kind==='prop');
    const wb = SV.sourceBox({ ...firstLamp, w:28, h:28 });
    ok(lamp && Math.abs(lamp.a[0] - (wb.dX - 100)) < 1e-9 && Math.abs(lamp.a[1] - (wb.dY - 300)) < 1e-9,
      'BUILDER places it exactly where the game will draw it',
      lamp ? `screen (${lamp.a[0]},${lamp.a[1]}) expected (${wb.dX - 100},${wb.dY - 300})` : 'not drawn');
    ok(srcs.some(s=>/generator/.test(s)), 'BUILDER still draws generator art for the GEN sources');
  }
}

sec('Prop labels are short and never cut mid-word');
{
  // "STREETLIGH" was printed over Chief's lamp: my label was the asset id truncated to 10
  // chars. Short names now match the existing GEN / HVAC convention.
  const EXPECT = { prop_ncp_fuse_box:'FUSE', prop_ncp_neon_sign:'NEON',
    prop_ncp_security_camera:'CAM', prop_ncp_streetlight:'LAMP', prop_ncp_vending_machine:'VEND' };
  const src = fs.readFileSync('editor/main.js','utf8');
  for (const [id,label] of Object.entries(EXPECT)) {
    const re = new RegExp(`${id}:\\s*'${label}'`);
    ok(re.test(src), `${id} labels as ${label}`);
  }
  ok(!/slice\(0,\s*10\)/.test(src), 'the 10-char truncation is gone from main.js',
    'that is what produced "STREETLIGH"');
  const def = JSON.parse(fs.readFileSync('src_scroll/levels/level1.json','utf8'));
  const lamp = def.sources.find(s=>s.kind==='prop');
  ok(lamp && lamp.label === 'LAMP', 'the lamp already saved in level1 reads LAMP',
    lamp ? `label="${lamp.label}"` : 'no prop source');
  for (const s of def.sources)
    ok((s.label||'').length <= 6, `level1 source label "${s.label}" is short enough to read`);
}

sec('Streetlight selection and dragging use its visible art and fine prop positioning');
{
  const {state}=await import('../editor/state.js');
  const {boundingRect}=await import('../editor/selection.js');
  const {__testReanchor}=await import('../editor/tools.js');
  const lamp={kind:'prop',sprite:'assets/objects/night-city-props/streetlight/',artW:192,artH:192,x:201,y:350};
  state.level={cols:40,tiles:Array.from({length:40*18},(_,i)=>Math.floor(i/40)>=14?16:0),sources:[lamp]};
  __testReanchor(new Map([[lamp,{x:lamp.x,y:lamp.y}]]));
  ok(lamp.x===201 && lamp.y===350,'dragged lamp keeps its chosen pixel position');
  const b=SV.sourceBox(lamp), selection=boundingRect('source',lamp);
  ok(selection.x===b.dX && selection.y===b.dY && selection.w===192 && selection.h===192,'selection wraps the lamp art instead of a generator-sized box');
  const beforeBase=b.dY+b.dH;
  lamp.y-=13;
  const raised=SV.sourceBox(lamp);
  ok(Math.abs(raised.dY+raised.dH-(beforeBase-13))<1e-9,'powered visible base follows a 13px upward move');
  const drained=SV.sourceBox({...lamp,drained:true});
  ok(Math.abs(drained.dY+drained.dH-192*12/444-(lamp.y+28))<1e-9,'drained art remains anchored to the moved source');
}
console.log(`\nRESULTS: ${pass} passed, ${fail} failed`);
if(fail===0) console.log('ALL TESTS PASS \u2713');
process.exit(fail===0?0:1);
