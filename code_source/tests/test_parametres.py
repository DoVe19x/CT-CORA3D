"""
test_parametres.py: checks that the parameters of the generic guide are the same everywhere.

They are written in three places: parametres.py (default values), etape7_guide.PARAMETRES_GUIDE (limits) and
cora/app/cora_simple.js > PARAMS_GUIDE (panel of the interface). This test compares, for each parameter, the default
value and the limits. The “plan” parameters of the JavaScript are only used for the planning and have no equivalent
in step 7.
Usage (from code_source/): python tests/test_parametres.py      (node is needed)
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI.parent))
import etape7_guide as E7  # noqa: E402
import parametres as P  # noqa: E402

node = shutil.which("node")
if not node:
    sys.exit("node not found: test skipped")
js = subprocess.run([node, "--input-type=module", "-e",
                     f"const C = await import({json.dumps((ICI.parent / 'cora/app/cora_simple.js').as_uri())});"
                     "console.log(JSON.stringify(C.PARAMS_GUIDE));"], capture_output=True, text=True, check=True)
erreurs = []
vus = set()
for p in json.loads(js.stdout):
    if p.get("plan"):
        continue
    cle = p["cle"]
    if cle not in E7.PARAMETRES_GUIDE:
        erreurs.append(f"{cle}: present in the interface, missing in step 7")
        continue
    vus.add(cle)
    attr, lo, hi = E7.PARAMETRES_GUIDE[cle][:3]
    defaut = getattr(P, attr)
    for nom, a, b in (("default", p["def"], defaut), ("minimum", p["min"], lo), ("maximum", p["max"], hi)):
        if abs(float(a) - float(b)) > 1e-9:
            erreurs.append(f"{cle}: {nom} {a} in the interface, {b} in Python")
for cle in sorted(set(E7.PARAMETRES_GUIDE) - vus):
    erreurs.append(f"{cle}: present in step 7, missing in the interface")
print("\n".join(f"  FAIL   {e}" for e in erreurs) or f"  ok   {len(vus)} identical parameters (default and limits)")
sys.exit(1 if erreurs else 0)
