import pymupdf as fitz, sys, math, collections
p=fitz.open(sys.argv[1]+".pdf")[0]
L=float(sys.argv[2]) if len(sys.argv)>2 else 40
out=collections.defaultdict(list)
for dr in p.get_drawings():
    w=dr.get("width") or 0
    for it in dr["items"]:
        if it[0]=="l": a,b=it[1],it[2]
        elif it[0]=="re":
            r=it[1]; 
            for a,b in [(r.tl,r.tr),(r.tr,r.br),(r.br,r.bl),(r.bl,r.tl)]:
                l=math.hypot(b.x-a.x,b.y-a.y)
                if l>=L: out["R"].append((round(a.x,1),round(a.y,1),round(b.x,1),round(b.y,1),round(l),w))
            continue
        else: continue
        l=math.hypot(b.x-a.x,b.y-a.y)
        if l<L: continue
        if abs(a.y-b.y)<0.5: k="H"; key=round(a.y,1)
        elif abs(a.x-b.x)<0.5: k="V"; key=round(a.x,1)
        elif abs((a.x+a.y)-(b.x+b.y))<0.7: k="U"; key=round(a.x+a.y,1)
        elif abs((a.x-a.y)-(b.x-b.y))<0.7: k="W"; key=round(a.x-a.y,1)
        else: k="O"; key=0
        out[k].append((key,round(a.x,1),round(a.y,1),round(b.x,1),round(b.y,1),round(l),round(w,2)))
for k in "HVUWOR":
    print(k,len(out[k]))
import json; json.dump(out,open(sys.argv[1]+"-segs.json","w"))
