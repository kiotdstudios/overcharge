from PIL import Image, ImageDraw, ImageFont
import numpy as np, json, os
from common import *
O='../world/buildings/hospital/'
b=Image.open('h/b1.png').convert('RGBA')
u=Image.open('h/u1.png').convert('RGBA')
e=Image.open('t/78ae32e5-35f6-4928-b219-9d4b707d0910.png').convert('RGBA')
c=Image.open('h/c1.png').convert('RGBA')
def bay_from(src,x0,per,ins_at,H):
    parts=[src.crop((x0,0,ins_at,H)),src.crop((ins_at-4,0,ins_at,H)),src.crop((ins_at,0,x0+per,H))]
    return hstack(*parts)
# ---- base
base_bay=bay_from(b,6,124,77,128); assert base_bay.width==128
# pier texture
P=b.crop((125,0,153,128)).copy()
Pno=P.copy(); Pno.paste(P.crop((0,60,28,94)),(0,24))
Pno.paste(P.crop((0,60,28,94)).crop((0,0,28,10)),(0,50))
left=hstack(P,Pno.crop((0,0,28,128)),Pno.crop((0,0,8,128)))
# darken end-cap
a=np.array(left).astype(float); a[:,0:2,:3]*=0.6; a[:,2:3,:3]*=0.8; left=Image.fromarray(a.astype(np.uint8),'RGBA')
base_left=left.crop((0,0,64,128)); base_right=base_left.transpose(Image.FLIP_LEFT_RIGHT)
# ---- entry: pier edges
ent=e.copy()
pr=b.crop((139,0,153,128)); pl=b.crop((125,0,139,128))
ent.paste(pr,(0,0)); ent.paste(pl,(114,0))
base_entry=fix_magenta(ent)
# ---- upper
U=np.array(u.convert('RGB')).astype(float)
def per(arr,L):
    return sorted((np.abs(arr[:,x0+L-1]-arr[:,x0]).mean(),x0) for x0 in range(0,256-L))[:3]
print('upper periods',per(U,120),per(U,124),per(U,128))
open('h/_u.txt','w').write(str(per(U,124)))

upper_bay=u.crop((124,0,252,96))
Pu=u.crop((116,0,130,96))
ul=hstack(Pu,Pu,Pu,Pu,Pu).crop((0,0,64,96))
d0=ImageDraw.Draw(ul)
d0.rectangle((10,0,12,95),fill=(94,111,160)); d0.line((13,0,13,95),fill=(26,28,64)); d0.line((9,0,9,95),fill=(61,61,109))
for yy in (10,40,70): d0.rectangle((8,yy,14,yy+2),fill=(134,143,200))
# end-cap lighten/darken
a=np.array(ul).astype(float); a[:,0:2,:3]*=0.6; a[:,2:3,:3]*=0.8; ul=Image.fromarray(a.astype(np.uint8),'RGBA')
upper_left=ul; upper_right=ul.transpose(Image.FLIP_LEFT_RIGHT)
# identity: sign panel on upper bay
ident=upper_bay.copy(); d=ImageDraw.Draw(ident)
px=(16,24,128-16,96-24)  # panel box
d.rectangle((10,22,117,73),fill=(8,12,34),outline=(94,139,170))
d.rectangle((12,24,115,71),fill=(14,22,54),outline=(52,70,120))
# cross emblem
d.rectangle((16,28,43,67),fill=(238,244,252))
d.rectangle((26,32,33,63),fill=(255,51,73)); d.rectangle((20,41,39,54),fill=(255,51,73))
d.rectangle((26,41,33,54),fill=(255,51,73))
try:
    f=ImageFont.truetype('C:/Windows/Fonts/consolab.ttf',12)
except Exception: f=ImageFont.load_default()
def txt(xy,s,fnt,col):
    m=Image.new('L',(128,40),0); ImageDraw.Draw(m).text((2,0),s,font=fnt,fill=255)
    m=m.point(lambda v:255 if v>110 else 0)
    ident.paste(Image.new('RGBA',m.size,col),xy,m)
f2=ImageFont.truetype('C:/Windows/Fonts/consolab.ttf',14)
pixtext(ident,(49,28),'ST.',(238,244,252,255),2,1)
pixtext(ident,(49,46),'MARSHALL',(238,244,252,255),1,1)
# red underline
d.rectangle((49,62,110,63),fill=(255,51,73))
upper_identity=ident
# ---- crown
crown=Image.open('h/crown_raw.png').convert('RGBA')

secs={'base_left':(base_left,'base','none'),'base_bay':(base_bay,'base','x'),'base_entry':(base_entry,'base','none'),'base_right':(base_right,'base','none'),
 'upper_left':(upper_left,'upper','y'),'upper_bay':(upper_bay,'upper','xy'),'upper_right':(upper_right,'upper','y'),'crown':(crown,'crown','x'),'upper_identity':(upper_identity,'upper','none')}
os.makedirs(O,exist_ok=True)
meta={}
for k,(im,band,tile) in secs.items():
    im=im.convert('RGBA'); im.save(O+k+'.png')
    L=lights(im)
    if k=='upper_identity':
        A=np.array(im); m=(A[...,0]==238)&(A[...,1]==244); LA=np.array(L); LA[m]=255; L=Image.fromarray(LA,'RGBA')
    L.save(O+k+'_lights.png')
    meta[k]={'w':im.width,'h':im.height,'band':band,'tile':tile}
json.dump({'name':'hospital','label':'#07 ST. MARSHALL','sections':meta},open(O+'sections.json','w'),indent=1)
# preview: base: left,bay,bay,entry,bay,right ; 3 storeys upper ; crown
def row(names): return hstack(*[Image.open(O+n+'.png').convert('RGBA') for n in names])
bw=['base_left','base_bay','base_entry','base_bay','base_right']
uw=['upper_left','upper_bay','upper_identity','upper_bay','upper_right']
uw2=['upper_left','upper_bay','upper_bay','upper_bay','upper_right']
rows=[row(bw)]+[row(uw2),row(uw2),row(uw)][::-1][:0]
W=row(bw).width
crowns=hstack(*[crown]*(W//128+1)).crop((0,0,W,64))
# crown width W: pieces 64+128*... trim
imgs=[crowns,row(uw2),row(uw),row(uw2),row(bw)]
H=sum(i.height for i in imgs)
P=Image.new('RGBA',(W+40,H+40),(10,10,20,255))
y=40
for i in imgs:
    P.alpha_composite(i,(20,y)); y+=i.height
P=P.convert('RGB'); P.save(O+'preview.png')
print('base widths',[i.width for i in imgs])
for k in secs: print(k,'magenta',magenta(Image.open(O+k+'.png')))
