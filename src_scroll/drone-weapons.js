// Shared collision and code-native weapon effects for the city drones.
import {TILE,STUN_DURATION,STUN_COOLDOWN} from './constants.js';
import {HOSTILE_PALETTES,impact,fizzle,shed,trackTrail,trailOf,drawTrail,pixGlow,hash01,nextShotSeed} from './projectile-fx.js';
export function muzzle(e){return {x:e.cx+(e.vx<0?-8:8),y:e.y+e.h-22};}
export function blocked(level,x,y){
 if(!level)return false;
 return level.solidAt(Math.floor(x/TILE),Math.floor(y/TILE))||
 [...(level.crates||[]),...(level.gates||[]).filter(g=>!g.open)].some(o=>x>=o.x&&x<=o.x+o.w&&y>=o.y&&y<=o.y+o.h);
}
export function ray(level,origin,angle,length){
 const dx=Math.cos(angle),dy=Math.sin(angle);
 for(let d=0;d<=length;d+=2)if(blocked(level,origin.x+dx*d,origin.y+dy*d))return Math.max(0,d-2);
 return length;
}
export function sees(e,p,level,visionX=280,visionY=220){
 if(!p||p.dead||Math.abs(p.cx-e.cx)>visionX||Math.abs(p.cy-e.cy)>visionY)return false;
 const o=muzzle(e),dx=p.cx-o.x,dy=p.cy-o.y,len=Math.hypot(dx,dy);
 return ray(level,o,Math.atan2(dy,dx),len)>=len;
}
// Every Enemy Attack hit goes through the Hero's hit handler (combat-movement-v2
// Req 1.1), which decides dodged / blocked / perfect / landed. Back-compat: some
// _dev rigs pass a bare { stun, scatter } fake with no receiveHit; for those the
// old landed path runs unchanged so the hit still counts.
export function hitPlayer(p,level,hit){
 if(typeof p.receiveHit==='function')return p.receiveHit(level,hit);
 p.stun(STUN_DURATION,hit.knockback);p.scatter(level);return 'landed';
}
export function damage(e,p,level,dir){
 if(!p||e._cooldown>0)return;
 const r=hitPlayer(p,level,{x:e.cx,knockback:dir*260,kind:'shot',attacker:e});
 if(r!=='dodged')e._cooldown=STUN_COOLDOWN;
 return r;
}
export function beamHits(o,a,length,p){
 if(!p)return false;
 // Slab intersection with the actual player box, expanded by beam radius.
 let lo=0,hi=length;
 for(const [start,delta,min,max] of [[o.x,Math.cos(a),p.x-3,p.x+p.w+3],[o.y,Math.sin(a),p.y-3,p.y+p.h+3]]){
  if(Math.abs(delta)<1e-8){if(start<min||start>max)return false;continue;}
  const u=(min-start)/delta,v=(max-start)/delta;lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));
  if(lo>hi)return false;
 }
 return true;
}
// Projectile FX pass (2026-12-25): plasma globs wobble, pulse and shed embers, leave a trail, and end
// in an impact (wall or hero) or a fizzle at the end of their life. Red / orange, no pink.
export function updatePlasma(e,dt,level,p){
 const P=HOSTILE_PALETTES.plasma;
 for(const b of e._plasma){
  if(!b.seed)b.seed=nextShotSeed();
  b.life-=dt;const distance=Math.hypot(b.vx,b.vy)*dt,steps=Math.max(1,Math.ceil(distance/3));
  const l=Math.hypot(b.vx,b.vy)||1;
  for(let i=0;i<steps&&b.life>0;i++){
   b.x+=b.vx*dt/steps;b.y+=b.vy*dt/steps;
   if(blocked(level,b.x,b.y)){impact(b.x,b.y,{nx:-b.vx/l,ny:-b.vy/l,pal:P,power:.85,sound:'blast-wall'});b.life=0;b._hit=true;break;}
   if(p&&b.x>=p.x-4&&b.x<=p.x+p.w+4&&b.y>=p.y-4&&b.y<=p.y+p.h+4){if(damage(e,p,level,Math.sign(b.vx)||1)!=='dodged')impact(b.x,b.y,{nx:-b.vx/l,ny:-b.vy/l,pal:P,surface:'player',sound:null});b.life=0;b._hit=true;}
  }
  if(b.life>0){trackTrail(b,b.x,b.y,6);if(hash01(b.seed,Math.floor(b.life*40))>.8)shed(b.x,b.y,Math.atan2(b.vy,b.vx),P);}
  else if(!b._hit)fizzle(b.x,b.y,P,{sound:null});
 }
 e._plasma=e._plasma.filter(b=>b.life>0);
}
export function drawPlasma(ctx,shots,t){
 const P=HOSTILE_PALETTES.plasma;
 for(const b of shots){
  const seed=b.seed||1,s=.85+hash01(seed,1)*.35,pulse=1+Math.sin(t*28+hash01(seed,2)*6)*.18;
  drawTrail(ctx,trailOf(b),P,seed,t,{skip:5,width:4,amp:2,forks:false});
  pixGlow(ctx,b.x,b.y,11*s,P.mid,.15);
  ctx.save();ctx.translate(Math.round(b.x),Math.round(b.y));ctx.rotate(Math.atan2(b.vy,b.vx));
  const r=Math.round(5*s*pulse),w=Math.round(Math.sin(t*36+seed)*1.5);
  ctx.fillStyle=P.deep;ctx.fillRect(-r-3,-r+1,r*2+2,r*2-2);ctx.fillRect(-r+1,-r-w,r*2-2,r*2+w*2);
  ctx.fillStyle=P.mid;ctx.fillRect(-r,-r+2,r*2,r*2-4);ctx.fillRect(-r+2,-r,r*2-4,r*2);
  ctx.fillStyle=P.hot;ctx.fillRect(-r+2,-r+3,r*2-3,r*2-6);
  ctx.fillStyle=P.core;ctx.fillRect(0,-1,Math.max(2,r-1),2);
  ctx.restore();
 }
}
export function drawLaser(ctx,e){
 const b=e._laser;if(!b||!e.alive)return;const o=muzzle(e),active=b.time>=.55;
 ctx.save();ctx.translate(Math.round(o.x),Math.round(o.y));ctx.rotate(b.angle);
 if(!active){ctx.globalAlpha=.4+.4*Math.sin(e._t*35);ctx.fillStyle='#ff3358';for(let x=0;x<b.length;x+=12)ctx.fillRect(x,0,Math.min(5,b.length-x),1);}
 else {pixGlow(ctx,b.length,0,8+Math.sin(e._t*60)*2,'#ff3b3b',.2);ctx.shadowColor='#ff173e';ctx.shadowBlur=18;ctx.fillStyle='#cf163f';ctx.fillRect(0,-5,b.length,10);ctx.fillStyle='#ff425b';ctx.fillRect(0,-3,b.length,6);ctx.fillStyle='#ffe7e9';ctx.fillRect(0,-1,b.length,2);ctx.fillRect(b.length-2,-5,3,10);}
 ctx.fillStyle=active?'#fff0ed':'#ff294f';ctx.fillRect(-4,-4,8,8);ctx.restore();
}
