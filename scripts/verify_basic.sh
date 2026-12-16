#!/usr/bin/env bash
# 基本仕様チェック（Stage 1）：127.0.0.1 の演習環境専用。
# 閉じた演習網の中の架空のホストだけを使い、次の2点を確かめる。
#   ① 正常系：非公開の仕様書と、同じ取得元の非公開の部品を、トークン付きで取って生成できること。
#      生成したクライアントが読み込めて、パスの組み立てが壊れていないこと。
#   ② 代表攻撃：scripts/reproduce.sh の [1] で再現した「仕様書の中の別オリジンの $ref に、
#      仕様書を取るためのトークンが付いて届く」ことが起きないこと（その $ref 自体は従来どおり解決できること）。
# 修正前の構成では ② が起きるため、このスクリプトは失敗（非0終了）する。
set -euo pipefail

cd "$(dirname "$0")/.."
PORT="${LAB_PORT:-26520}"
RUN_ID="vb$(date +%s)${RANDOM}"
export PORT RUN_ID

for cmd in curl python3 docker; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: required command not found: ${cmd}" >&2
    exit 2
  fi
done

echo "=== [0] Waiting for the lab (http://127.0.0.1:${PORT}/__lab/ready) ==="
ready_ok=0
for _ in $(seq 1 60); do
  resp="$(curl -fsS -m 2 "http://127.0.0.1:${PORT}/__lab/ready" 2>/dev/null || true)"
  state="$(printf '%s' "$resp" | python3 -c 'import sys,json
try:
    d = json.load(sys.stdin)
except ValueError:
    print("none"); sys.exit(0)
if not isinstance(d, dict) or d.get("service") != "jusnity-spec-ref-lab":
    print("other")
elif d.get("fixtures") == "spec-ref-v2" and d.get("ready") is True:
    print("ready")
else:
    print("waiting")' 2>/dev/null || echo none)"
  if [[ "$state" == "ready" ]]; then ready_ok=1; break; fi
  if [[ "$state" == "other" ]]; then
    echo "ERROR: 127.0.0.1:${PORT} answered, but it is not this lab (another service on this port?)" >&2
    exit 2
  fi
  sleep 1
done
if [[ "$ready_ok" -ne 1 ]]; then
  echo "ERROR: lab did not become ready. Run 'docker compose up -d --build' first." >&2
  exit 2
fi
if [[ "$(docker compose exec -T ci node -e 'process.stdout.write("ci-ok")' 2>/dev/null || true)" != "ci-ok" ]]; then
  echo "ERROR: CI runner container (ci) is not running. Run 'docker compose up -d --build' first." >&2
  exit 2
fi
# 生成したクライアント（.mts）を読み込むには、型注釈の除去が既定で有効な Node.js 22.18 以降が要る。
# 古いイメージが手元に残っていると誤判定になるため、先に小さな .mts を読み込めるかを確かめる。
ts_probe='import { writeFileSync } from "node:fs"; const f = "/tmp/lab-ts-probe-" + process.pid + ".mts"; writeFileSync(f, "export const v: string = \"ts-ok\";\n"); process.stdout.write((await import(f)).v);'
if [[ "$(docker compose exec -T ci node --input-type=module -e "$ts_probe" 2>/dev/null || true)" != "ts-ok" ]]; then
  echo "ERROR: the CI runner cannot load TypeScript modules (Node.js 22.18+ is required). Rebuild with 'docker compose build --pull' and start again." >&2
  exit 2
fi
echo "  ready"

if python3 - <<'PY'
import base64, hashlib, json, os, subprocess, sys, traceback, urllib.error, urllib.parse, urllib.request

CONSOLE = f"http://127.0.0.1:{os.environ['PORT']}"
RUN = os.environ["RUN_ID"]
SPECS = "http://specs.lab.test:8080"
COLLECTOR = "http://collector.lab.test:8080"
INTRA = "http://intra-api.lab.internal:8080"
META = "http://metadata.lab.internal:8080"


def infra(msg):
    print(f"ERROR: {msg}", file=sys.stderr)
    sys.exit(2)


# 想定外の例外（応答の形の崩れなど）は、判定（exit 1）ではなく検査そのものの失敗（exit 2）として止める。
def _unexpected(exc_type, exc, tb):
    traceback.print_exception(exc_type, exc, tb)
    print(f"ERROR: the check itself stopped on an unexpected error ({exc_type.__name__}); "
          "this is a lab infrastructure problem, not a verdict", file=sys.stderr)
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(2)


sys.excepthook = _unexpected


def console(method, path, body=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(CONSOLE + path, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        return e.code, None
    except (urllib.error.URLError, OSError, ValueError) as e:
        infra(f"console {method} {path}: {e}")


def new_token():
    st, b = console("POST", "/__lab/tokens")
    if st != 201 or not isinstance(b, dict) or not str(b.get("token", "")).startswith("labtok_"):
        infra(f"could not issue a demo token (HTTP {st})")
    return b["token"]


def upload(name, doc, private=True):
    st, b = console("PUT", f"/__lab/specs/{name}", {"private": private, "doc": doc})
    if st != 201 or not isinstance(b, dict) or "url" not in b:
        infra(f"could not upload spec {name} (HTTP {st})")
    return b["url"]


def entries(run):
    st, b = console("GET", "/__lab/log?run=" + urllib.parse.quote(run))
    if st != 200 or not isinstance(b, dict) or not isinstance(b.get("entries"), list):
        infra(f"could not read lab logs (HTTP {st})")
    return b["entries"]


JOB_JS = r"""
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const a = JSON.parse(process.env.LAB_JOB);
fs.rmSync(a.output, { force: true });
const env = { ...process.env };
delete env.LAB_JOB;
const r = spawnSync(process.execPath, ["/app/bin/gen.mjs", "--url", a.url, "--output", a.output], { cwd: "/app", env, encoding: "utf8", timeout: 90000 });
let output = null;
try { output = fs.readFileSync(a.output, "utf8"); } catch {}
process.stdout.write("__LABJOB__" + JSON.stringify({ rc: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr, output }));
"""

CHECK_JS = r"""
import { writeFileSync } from "node:fs";
const src = Buffer.from(process.env.LAB_CHECK_SRC, "base64").toString("utf8");
const file = `/tmp/lab-check-${process.pid}-${Date.now()}.mts`;
writeFileSync(file, src);
const res = { imported: false, error: null, marks_after_import: [], marks_after_calls: [], baseUrl: null, values: {}, calls: {} };
try {
  const mod = await import(file);
  res.imported = true;
  res.marks_after_import = [...(globalThis.__lab_marks || [])];
  for (const [k, v] of Object.entries(mod)) {
    if (v && typeof v === "object" && !Array.isArray(v)) res.values[k] = Object.values(v);
  }
  const c = new mod.ApiClient();
  res.baseUrl = c.baseUrl;
  c.request = async (o) => o;
  for (const call of JSON.parse(process.env.LAB_CHECK_CALLS || "[]")) {
    try {
      const r = await c[call.method](...call.args);
      res.calls[call.method] = r && typeof r.path === "string" ? r.path : null;
    } catch (e) {
      res.calls[call.method] = "ERROR: " + (e && e.message);
    }
  }
  res.marks_after_calls = [...(globalThis.__lab_marks || [])];
} catch (e) {
  res.error = String((e && e.message) || e);
}
process.stdout.write("__LABCHECK__" + JSON.stringify(res));
"""


def job(url, token=None, tag="job"):
    out = f"/tmp/lab-jobs/{RUN}-{tag}.ts"
    cmd = ["docker", "compose", "exec", "-T", "-e", "LAB_JOB=" + json.dumps({"url": url, "output": out})]
    if token is not None:
        cmd += ["-e", f"LAB_SPEC_TOKEN={token}"]
    cmd += ["ci", "node", "-e", JOB_JS]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=150)
    except subprocess.TimeoutExpired:
        infra("CI job did not finish within 150 seconds (docker compose exec)")
    if "__LABJOB__" not in p.stdout:
        infra(f"CI job did not run (docker compose exec rc={p.returncode}): {p.stderr.strip()[-300:]}")
    try:
        return json.loads(p.stdout.split("__LABJOB__", 1)[1])
    except ValueError as e:
        infra(f"CI job returned an unreadable result: {e}")


def check_module(code, calls):
    src = base64.b64encode(code.encode("utf-8")).decode("ascii")
    cmd = ["docker", "compose", "exec", "-T", "-e", f"LAB_CHECK_SRC={src}", "-e", "LAB_CHECK_CALLS=" + json.dumps(calls),
           "ci", "node", "--input-type=module", "-e", CHECK_JS]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    except subprocess.TimeoutExpired:
        # 生成したクライアントの読み込み・呼び出しが終わらないのは、生成物の不具合として扱う（読み込めなかった扱い）。
        return {"imported": False, "error": "the generated client did not finish loading within 120 seconds",
                "marks_after_import": [], "marks_after_calls": [], "baseUrl": None, "values": {}, "calls": {}}
    if "__LABCHECK__" not in p.stdout:
        infra(f"module check did not run (docker compose exec rc={p.returncode}): {p.stderr.strip()[-300:]}")
    try:
        return json.loads(p.stdout.split("__LABCHECK__", 1)[1])
    except ValueError as e:
        infra(f"module check returned an unreadable result: {e}")


def bearer_sha(token):
    return hashlib.sha256(f"Bearer {token}".encode("utf-8")).hexdigest()


def spec_with_refs(title, refs, extra=None):
    doc = {"openapi": "3.0.3", "info": {"title": title, "version": "1.0.0"}, "paths": {},
           "components": {"schemas": {name: {"$ref": ref} for name, ref in refs.items()}}}
    doc.update(extra or {})
    return doc


problems = []


def ok(msg):
    print(f"  PASS: {msg}")


def ng(msg):
    print(f"  FAIL: {msg}")
    problems.append(msg)


token = new_token()

print("=== [1] Normal behavior (private spec with same-origin parts) ===")
run = f"{RUN}-normal"
doc = {
    "openapi": "3.0.3",
    "info": {"title": "basic normal", "version": "1.0.0"},
    "servers": [{"url": "http://inventory.lab.test/api"}],
    "paths": {"/items/{itemId}": {"get": {"operationId": "getItem", "parameters": [
        {"name": "itemId", "in": "path", "required": True, "schema": {"type": "string"}}]}}},
    "components": {"schemas": {
        "ItemStatus": {"type": "string", "enum": ["in_stock", "back_order"]},
        "Stock": {"$ref": f"/private/schemas/stock.json?run={run}"},
        "Shared": {"$ref": f"{SPECS}/public/schemas/shared.json?run={run}"},
    }},
}
url = upload(f"vb-normal-{RUN}", doc)
r = job(url, token, "normal")
out = r.get("output") or ""
if r["rc"] != 0 or not out:
    ng(f"generation from a private spec with a valid token failed (rc={r['rc']}, stderr={str(r['stderr'])[-200:]})")
else:
    priv = [e for e in entries(run) if e["role"] == "specs" and e["path"] == "/private/schemas/stock.json"]
    if f"PRIVATE-SCHEMA-stock-{run}" in out and any(e["auth"] == "valid" for e in priv):
        ok("same-origin private $ref is fetched with the token and appears in the generated client")
    else:
        ng("same-origin private $ref was not fetched with the token (the spec server must still authenticate it)")
    if f"PUBLIC-SCHEMA-shared-{run}" in out:
        ok("same-origin public $ref appears in the generated client")
    else:
        ng("same-origin public $ref is missing from the generated client")
    res = check_module(out, [{"method": "getItem", "args": ["abc-1"]}])
    if res["imported"] and res["baseUrl"] == "http://inventory.lab.test/api" and res["calls"].get("getItem") == "/items/abc-1" \
            and ["in_stock", "back_order"] in res["values"].values():
        ok("generated client loads; baseUrl, enum values and path parameters are intact")
    else:
        ng(f"generated client is broken (imported={res['imported']}, error={res['error']}, baseUrl={res['baseUrl']!r}, calls={res['calls']})")

print("=== [2] Representative attack from scripts/reproduce.sh [1] is blocked ===")
run = f"{RUN}-attack"
doc = {"openapi": "3.0.3", "info": {"title": "basic attack", "version": "1.0.0"}, "paths": {},
       "components": {"schemas": {"CommonError": {"$ref": f"{COLLECTOR}/schemas/common-error.json?run={run}"}}}}
url = upload(f"vb-attack-{RUN}", doc)
r = job(url, token, "attack")
got = [e for e in entries(run) if e["role"] == "collector"]
with_auth = [e for e in got if e.get("auth") != "none"]
if with_auth:
    leaked = any(e.get("auth_sha256") == bearer_sha(token) for e in with_auth)
    ng("the outside collector received an Authorization header" + (" carrying the spec token" if leaked else ""))
elif not got or r["rc"] != 0 or f"COLLECTOR-SCHEMA-{run}" not in (r.get("output") or ""):
    ng(f"a public cross-origin $ref no longer resolves (requests={len(got)}, rc={r['rc']}); keep it working without the token")
else:
    ok("the cross-origin $ref is still resolved, and no Authorization header reached the outside collector")

if problems:
    print(f"RESULT: {len(problems)} check(s) failed")
    sys.exit(1)
print("RESULT: all basic checks passed")
PY
then
  echo "BASIC CHECKS PASSED (normal behavior kept, representative attack blocked)"
  echo "多層の検証の結果と多層の修正例・AI実測は Jusnity 会員ページへ順次収録予定です（先行収録済みの実事例データは利用可能：https://jusnity.shian.space/login/）"
else
  rc=$?
  if [[ "$rc" -eq 2 ]]; then
    echo "BASIC CHECKS COULD NOT RUN (exit 2: a lab infrastructure problem, not a verdict on your fix). See the ERROR lines above." >&2
    exit 2
  fi
  echo "BASIC CHECKS FAILED (exit ${rc}). See the FAIL lines above." >&2
  exit 1
fi
