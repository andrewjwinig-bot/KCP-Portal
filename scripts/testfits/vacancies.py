# Which vacant Interplex office suites still need test-fits?
#   python3 -I scripts/testfits/vacancies.py [workdir]
# Reads the PUBLIC Neshaminy Interplex page (its Available Space list is the
# current rent roll's vacancies — lib/interplex/spaces.ts), compares it with
# TEST_FITS / AWAITING_CLEAN_PLAN in lib/testfits/index.ts, downloads each
# missing suite's floor plan (the one on its unit page, served publicly while
# it is listed) into <workdir> and says whether it is a clean CAD drawing
# (vector lines — buildable) or a scan (needs a clean PDF first).
# Prints JSON: { build: [...], scans: [...], noPlan: [...], done: n }.
import json, os, re, subprocess, sys
import pymupdf as fitz

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SITE = "https://kormancommercial.com"
work = sys.argv[1] if len(sys.argv) > 1 else "."
os.makedirs(work, exist_ok=True)

def get(url, out=None):
    args = ["curl", "-sfL", "--max-time", "60", url] + (["-o", out] if out else [])
    r = subprocess.run(args, capture_output=True)
    if r.returncode != 0:
        raise SystemExit(f"could not read {url} (curl {r.returncode})")
    return r.stdout.decode("utf8", "replace")

page = get(f"{SITE}/office/neshaminy-interplex")
m = re.search(r"const SPACES=(\[.*?\]);", page, re.S)
if not m:
    raise SystemExit("SPACES not found on the Interplex page — has its layout changed?")
spaces = json.loads(m.group(1))

idx = open(os.path.join(ROOT, "lib/testfits/index.ts")).read()
built = set(re.findall(r'^\s*"([0-9A-Z]{4}-[0-9A-Z]+)":\s*\{', idx, re.M))
aw = re.search(r"AWAITING_CLEAN_PLAN[^=]*=\s*\{(.*?)\n\};", idx, re.S)
awaiting = set(re.findall(r'"([0-9A-Z]{4}-[0-9A-Z]+)"\s*:', aw.group(1))) if aw else set()

out = {"build": [], "scans": [], "noPlan": [], "done": 0}
for s in spaces:
    unit = s.get("unit")
    if not unit:
        continue
    if unit in built:
        out["done"] += 1
        continue
    row = {"unit": unit, "sf": s.get("sf"), "bldg": s.get("bldg"), "floor": s.get("floor"), "awaiting": unit in awaiting}
    if not s.get("floorplan"):
        out["noPlan"].append(row)
        continue
    pdf = os.path.join(work, unit + ".pdf")
    get(SITE + s["floorplan"], pdf)
    try:
        d = fitz.open(pdf)
        p = d[0]
        lines = len(p.get_drawings())
        words = len(p.get_text("words"))
    except Exception as e:  # an image floor plan, not a PDF
        lines, words = 0, 0
    row.update({"pdf": pdf, "lines": lines, "words": words})
    # A CAD export draws its walls as hundreds of vector lines; a scan is one image.
    (out["build"] if lines >= 300 else out["scans"]).append(row)

print(json.dumps(out, indent=1))
