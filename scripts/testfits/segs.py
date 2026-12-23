import pymupdf as fitz, sys, json, collections
u=sys.argv[1]; d=fitz.open(u+".pdf"); p=d[0]; M=p.rotation_matrix
out=[]
for dr in p.get_drawings():
    w=dr.get("width") or 0
    for it in dr["items"]:
        if it[0]=="l":
            a=it[1]*M; b=it[2]*M
            out.append((round(a.x,2),round(a.y,2),round(b.x,2),round(b.y,2),round(w,2),dr.get("color"),dr.get("fill")))
        elif it[0]=="re":
            r=it[1]; 
            for (x1,y1,x2,y2) in [(r.x0,r.y0,r.x1,r.y0),(r.x1,r.y0,r.x1,r.y1),(r.x1,r.y1,r.x0,r.y1),(r.x0,r.y1,r.x0,r.y0)]:
                a=fitz.Point(x1,y1)*M; b=fitz.Point(x2,y2)*M
                out.append((round(a.x,2),round(a.y,2),round(b.x,2),round(b.y,2),round(w,2),dr.get("color"),dr.get("fill")))
json.dump(out,open(u+"-segs.json","w"))
c=collections.Counter(s[4] for s in out); print(u, len(out), "widths", c.most_common(12), "rect", p.rect*M)
