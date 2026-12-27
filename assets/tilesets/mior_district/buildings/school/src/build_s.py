from PIL import Image, ImageDraw
import numpy as np, json, os
from common import *
O='../world/buildings/school/'; os.makedirs(O,exist_ok=True)
b=Image.open('s/b1.png').convert('RGBA'); u=Image.open('s/u1.png').convert('RGBA'); e=Image.open('s/e1.png').convert('RGBA')
def cat(src,H,*cols):
    return hstack(*[src.crop((a,0,c,H)) for a,c in cols])
def cap(im,strip_src,H):
    im=im.copy(); w=im.width
    im.paste(strip_src,(w-4,0)); a=np.array(im).astype(float); a[:,w-1,:3]*=0.55; a[:,w-2,:3]*=0.8; return Image.fromarray(a.astype(np.uint8),'RGBA')
base_bay=cat(b,128,(118,238),(230,238)); assert base_bay.width==128
base_left=cat(b,128,(0,64))
base_right=cap(cat(b,128,(120,184)),b.crop((5,0,9,128)),128)
# entry: stone strip left edge to read as pilaster
ent=e.copy(); ent.paste(b.crop((8,0,13,128)),(0,0)); ent.paste(b.crop((8,0,12,128)),(124,0))
base_entry=fix_magenta(ent)
upper_bay=cat(u,96,(120,240),(232,240)); assert upper_bay.width==128
upper_left=cat(u,96,(0,17),(21,68)); assert upper_left.width==64
upper_right=cap(cat(u,96,(122,186)),u.crop((5,0,9,96)),96)
crown=cool_stone(Image.open('s/crown_pre.png').convert('RGBA'),vmax=1.0)
A=np.array(crown); A[0:2,:,3]=0; crown=Image.fromarray(A,'RGBA')
secs={'base_left':(base_left,'base','none'),'base_bay':(base_bay,'base','x'),'base_entry':(base_entry,'base','none'),'base_right':(base_right,'base','none'),
 'upper_left':(upper_left,'upper','y'),'upper_bay':(upper_bay,'upper','xy'),'upper_right':(upper_right,'upper','y')}
if crown: secs['crown']=(crown,'crown','x')
meta={}
for k,(im,band,tile) in secs.items():
    im=fix_magenta(im)
    if k!='base_entry': im=cool_stone(im,hlo=10,hhi=45,smax=0.7,vmax=0.62,vscale=1.15)
    im.save(O+k+'.png'); lights(im).save(O+k+'_lights.png')
    meta[k]={'w':im.width,'h':im.height,'band':band,'tile':tile}
json.dump({'name':'school','label':'#08 RIVERDALE HIGH','sections':meta},open(O+'sections.json','w'),indent=1)
def row(names): return hstack(*[Image.open(O+n+'.png').convert('RGBA') for n in names])
bw=['base_left','base_bay','base_entry','base_bay','base_right']
uw=['upper_left','upper_bay','upper_bay','upper_bay','upper_right']
W=row(bw).width
imgs=[row(uw),row(uw),row(uw),row(bw)]
if crown: imgs=[hstack(*[crown]*(W//128+1)).crop((0,0,W,64))]+imgs
H=sum(i.height for i in imgs)
P=Image.new('RGBA',(W+40,H+40),(10,10,20,255)); y=40
for i in imgs: P.alpha_composite(i,(20,y)); y+=i.height
P.convert('RGB').save(O+'preview.png')
L=lambda n:Image.open(O+n+'.png').convert('RGBA')
print('bay|bay',seam(L('base_bay'),L('base_bay')),'u|u',seam(L('upper_bay'),L('upper_bay')))
print('left|bay',seam(L('base_left'),L('base_bay')),'bay|entry',seam(L('base_bay'),L('base_entry')),'entry|bay',seam(L('base_entry'),L('base_bay')),'bay|right',seam(L('base_bay'),L('base_right')))
print('uleft|ubay',seam(L('upper_left'),L('upper_bay')),'ubay|uright',seam(L('upper_bay'),L('upper_right')))
for k in secs: print(k,'magenta',magenta(L(k)))
