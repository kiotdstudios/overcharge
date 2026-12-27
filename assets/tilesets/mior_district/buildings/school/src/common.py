import colorsys, numpy as np
from PIL import Image
def hstack(*ims):
    h=ims[0].height; W=Image.new('RGBA',(sum(i.width for i in ims),h))
    x=0
    for i in ims: W.paste(i,(x,0)); x+=i.width
    return W
def lights(im, red=True):
    a=np.array(im.convert('RGBA')).astype(float)/255
    r,g,b,al=a[...,0],a[...,1],a[...,2],a[...,3]
    mx=a[...,:3].max(-1); mn=a[...,:3].min(-1); s=np.where(mx>0,(mx-mn)/np.maximum(mx,1e-6),0)
    d=np.maximum(mx-mn,1e-6)
    h=np.where(mx==r,((g-b)/d)%6,np.where(mx==g,(b-r)/d+2,(r-g)/d+4))*60
    warm=(h>=15)&(h<=55)&(s>0.45)&(mx>0.72)
    m=warm
    if red: m=m|(((h<=12)|(h>=345))&(s>0.5)&(mx>0.8))
    m&=al>0.5
    out=np.zeros(a.shape,np.uint8); out[m]=255
    return Image.fromarray(out,'RGBA')
def magenta(im):
    a=np.array(im.convert('RGBA')).astype(float)/255
    r,g,b=a[...,0],a[...,1],a[...,2]
    mx=a[...,:3].max(-1); mn=a[...,:3].min(-1); s=np.where(mx>0,(mx-mn)/np.maximum(mx,1e-6),0); d=np.maximum(mx-mn,1e-6)
    h=np.where(mx==r,((g-b)/d)%6,np.where(mx==g,(b-r)/d+2,(r-g)/d+4))*60
    return int(((h>=280)&(h<=345)&(s>0.35)&(mx>0.25)&(a[...,3]>0.1)).sum())
def seam(a,b):
    A=np.array(a.convert('RGB')).astype(float); B=np.array(b.convert('RGB')).astype(float)
    return float(np.abs(A[:,-1]-B[:,0]).mean())
def wrap_seamless(im,trans=20):
    a=np.array(im.convert('RGBA')); H,W=a.shape[:2]
    r=np.roll(a,W//2,axis=1)
    out=a.copy()
    bayer=np.array([[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]])/16.0
    for x in range(W):
        d=min(x,W-1-x)  # distance to edge
        f=min(1.0,max(0.0,(d-(W//2-W//2+2))/trans)) # 0 at edge ->1 inside
        for y in range(H):
            if bayer[y%4,x%4]>=f: out[y,x]=r[y,x]
    return Image.fromarray(out,'RGBA')
def fix_magenta(im, target=235):
    import colorsys
    a=np.array(im.convert('RGBA')).copy()
    f=a[...,:3].astype(float)/255
    r,g,b=f[...,0],f[...,1],f[...,2]
    mx=f.max(-1); mn=f.min(-1); s=np.where(mx>0,(mx-mn)/np.maximum(mx,1e-6),0); d=np.maximum(mx-mn,1e-6)
    h=np.where(mx==r,((g-b)/d)%6,np.where(mx==g,(b-r)/d+2,(r-g)/d+4))*60
    m=(h>=270)&(h<=345)&(s>0.3)&(mx>0.2)
    ys,xs=np.where(m)
    for y,x in zip(ys,xs):
        rr,gg,bb=colorsys.hsv_to_rgb(target/360,min(1,s[y,x]),mx[y,x])
        a[y,x,:3]=(int(rr*255),int(gg*255),int(bb*255))
    return Image.fromarray(a,'RGBA')
FONT5={
'A':["01110","10001","10001","11111","10001","10001","10001"],
'D':["11110","10001","10001","10001","10001","10001","11110"],
'E':["11111","10000","10000","11110","10000","10000","11111"],
'G':["01110","10001","10000","10111","10001","10001","01110"],
'H':["10001","10001","10001","11111","10001","10001","10001"],
'I':["11111","00100","00100","00100","00100","00100","11111"],
'L':["10000","10000","10000","10000","10000","10000","11111"],
'M':["10001","11011","10101","10101","10001","10001","10001"],
'R':["11110","10001","10001","11110","10100","10010","10001"],
'S':["01111","10000","10000","01110","00001","00001","11110"],
'T':["11111","00100","00100","00100","00100","00100","00100"],
'V':["10001","10001","10001","10001","10001","01010","00100"],
'.':["00000","00000","00000","00000","00000","01100","01100"],
' ':["00000"]*7}
def pixtext(im,xy,s,col,scale=1,gap=1):
    x,y=xy
    for ch in s:
        g=FONT5[ch]
        for j,row in enumerate(g):
            for i,v in enumerate(row):
                if v=='1':
                    for dy in range(scale):
                        for dx in range(scale):
                            im.putpixel((x+i*scale+dx,y+j*scale+dy),col)
        x+=(5+gap)*scale
    return x
def cool_stone(im, hlo=15, hhi=65, smax=0.5, vmin=0.0, vmax=0.8, vscale=0.9):
    import colorsys
    a=np.array(im.convert('RGBA')).copy(); f=a[...,:3].astype(float)/255
    r,g,b=f[...,0],f[...,1],f[...,2]; mx=f.max(-1); mn=f.min(-1)
    s=np.where(mx>0,(mx-mn)/np.maximum(mx,1e-6),0); d=np.maximum(mx-mn,1e-6)
    h=np.where(mx==r,((g-b)/d)%6,np.where(mx==g,(b-r)/d+2,(r-g)/d+4))*60
    m=(h>=hlo)&(h<=hhi)&(s<=smax)&(s>0.04)&(mx>=vmin)&(mx<=vmax)
    for y,x in zip(*np.where(m)):
        rr,gg,bb=colorsys.hsv_to_rgb(232/360,min(0.45,0.22+s[y,x]*0.4),min(1,mx[y,x]*vscale))
        a[y,x,:3]=(int(rr*255),int(gg*255),int(bb*255))
    return Image.fromarray(a,'RGBA')
