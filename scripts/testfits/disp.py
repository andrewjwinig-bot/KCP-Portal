# display-oriented segment plot with a grid (pt), for tracing: disp.py <unit> <x0,y0,x1,y1> [minw]
import pymupdf as fitz, sys, json, math
from PIL import Image, ImageDraw
u=sys.argv[1]; x0,y0,x1,y1=[float(v) for v in sys.argv[2].split(",")]; minw=float(sys.argv[3]) if len(sys.argv)>3 else 0
p=fitz.open(u+".pdf")[0]; M=p.rotation_matrix
segs=[]
for dr in p.get_drawings():
    w=dr.get("width") or 0
    if w<minw: continue
    for it in dr["items"]:
        if it[0]=="l": segs.append((it[1]*M,it[2]*M,w))
        elif it[0]=="re":
            r=it[1]; c=[fitz.Point(r.x0,r.y0),fitz.Point(r.x1,r.y0),fitz.Point(r.x1,r.y1),fitz.Point(r.x0,r.y1)]
            for i in range(4): segs.append((c[i]*M,c[(i+1)%4]*M,w))
        elif it[0]=="qu":
            q=it[1]; c=[q.ul,q.ur,q.lr,q.ll]
            for i in range(4): segs.append((c[i]*M,c[(i+1)%4]*M,w))
        elif it[0]=="c":
            segs.append((it[1]*M,it[4]*M,w))
S=1500/max(x1-x0,y1-y0)
im=Image.new("RGB",(int((x1-x0)*S)+1,int((y1-y0)*S)+1),"white"); g=ImageDraw.Draw(im)
step=5 if x1-x0<160 else 10
v=math.floor(x0/step)*step
while v<=x1:
    col=(150,150,255) if v%(step*5)==0 else (225,225,255); g.line([((v-x0)*S,0),((v-x0)*S,im.height)],fill=col)
    if v%(step*5)==0: g.text(((v-x0)*S+2,2),str(int(v)),fill="blue")
    v+=step
v=math.floor(y0/step)*step
while v<=y1:
    col=(150,150,255) if v%(step*5)==0 else (225,225,255); g.line([(0,(v-y0)*S),(im.width,(v-y0)*S)],fill=col)
    if v%(step*5)==0: g.text((2,(v-y0)*S+2),str(int(v)),fill="blue")
    v+=step
for a,b,w in segs:
    if max(a.x,b.x)<x0 or min(a.x,b.x)>x1 or max(a.y,b.y)<y0 or min(a.y,b.y)>y1: continue
    g.line([((a.x-x0)*S,(a.y-y0)*S),((b.x-x0)*S,(b.y-y0)*S)],fill="black",width=1)
im.save(f"{u}-disp.png"); print(im.size, "rect", p.rect)
