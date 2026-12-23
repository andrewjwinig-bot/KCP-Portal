# Render a page region rotated by ANG degrees, with a grid in u = x+y and w = x-y (page pt).
# usage: disp45.py unit x0,y0,x1,y1 ang out.png [S]
import pymupdf as fitz, sys
from PIL import Image, ImageDraw
u=sys.argv[1]; x0,y0,x1,y1=[float(v) for v in sys.argv[2].split(",")]; ang=float(sys.argv[3]); out=sys.argv[4]
S=float(sys.argv[5]) if len(sys.argv)>5 else 2.0
p=fitz.open(u+".pdf")[0]
M=fitz.Matrix(S,S).prerotate(ang)
clip=fitz.Rect(x0,y0,x1,y1)
pix=p.get_pixmap(matrix=M,clip=clip)
r=clip*M  # bbox of transformed clip
im=Image.frombytes("RGB",(pix.width,pix.height),pix.samples).convert("RGB")
d=ImageDraw.Draw(im)
def T(x,y):
    q=fitz.Point(x,y)*M; return (q.x-r.x0,q.y-r.y0)
import math
for kind in ("u","w"):
    lo=(x0+y0) if kind=="u" else (x0-y1); hi=(x1+y1) if kind=="u" else (x1-y0)
    c=math.floor(lo/10)*10
    step=10
    while c<=hi:
        pts=[]
        for t in (x0-500,x1+500):
            y=(c-t) if kind=="u" else (t-c)
            pts.append(T(t,y))
        col=(90,90,255) if c%50==0 else (215,215,255)
        d.line(pts,fill=col,width=1)
        if c%50==0:
            (ax,ay),(bx,by)=pts
            if abs(bx-ax)<abs(by-ay):  # vertical
                X=ax+(bx-ax)*((0-ay)/(by-ay)) if by!=ay else ax
                X=ax+(bx-ax)*((8-ay)/(by-ay)); d.text((X+2,4),f"{kind}{int(c)}",fill=(0,0,200)); d.text((X+2,im.height-14),f"{kind}{int(c)}",fill=(0,0,200))
            else:
                Y=ay+(by-ay)*((8-ax)/(bx-ax)); d.text((4,Y+1),f"{kind}{int(c)}",fill=(0,0,200)); d.text((im.width-60,Y+1),f"{kind}{int(c)}",fill=(0,0,200))
        c+=10
im.save(out); print(im.size)
