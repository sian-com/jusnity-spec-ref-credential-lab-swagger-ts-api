// 演習用の架空サーバー（教材用に自作。実在のサービスとは無関係）。
// LAB_ROLE で役割を切り替える：
//   specs     … 架空の仕様書サーバー（非公開の仕様書はトークンが要る）＋ 127.0.0.1 向けの操作窓口
//               同じ中身を 8080・8081（同じホストの別ポート）・80（既定のポート。URL にポートを書かない取得元）で返す
//   collector … 架空の「外部の受け口」役（届いた要求を記録するだけ。8080 と、見た目の似た別名を既定のポートで使うための 80）
//   intra     … 内部 API 役（intra-api.lab.internal）とメタデータ役（metadata.lab.internal）
// どの役も、受け取った要求を共有ボリューム /var/lab-log に JSON Lines で記録する。
// Authorization ヘッダーは値そのものを残さず、SHA-256 の値だけを残す。
// このサーバーは外へ要求を出さない（受けるだけ）。
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const ROLE = process.env.LAB_ROLE || "";
const LOG_DIR = process.env.LAB_LOG_DIR || "/var/lab-log";
const SERVICE = "jusnity-spec-ref-lab";
const FIXTURES = "spec-ref-v2";
const PUBLIC_LAB_PREFIX = process.env.LAB_PUBLIC_PREFIX || "198.18.52.";

if (!["specs", "collector", "intra"].includes(ROLE)) {
  console.error(`unknown LAB_ROLE: ${ROLE}`);
  process.exit(1);
}

const tokens = new Set();
const uploaded = new Map();

function sha256(s) {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

function json(res, status, obj, extra = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra });
  res.end(body);
}

function authInfo(req) {
  const raw = req.headers.authorization;
  if (raw === undefined) return { auth: "none", auth_sha256: null };
  const m = /^Bearer (\S+)$/.exec(raw);
  const valid = ROLE === "specs" && m !== null && tokens.has(m[1]);
  return { auth: ROLE === "specs" ? (valid ? "valid" : "invalid") : "present", auth_sha256: sha256(raw) };
}

function record(req, port, url, extra = {}) {
  const entry = {
    ts: new Date().toISOString(),
    role: ROLE,
    port,
    host: String(req.headers.host || ""),
    method: req.method,
    path: url.pathname,
    run: url.searchParams.get("run") || "",
    ...authInfo(req),
    ...extra,
  };
  appendFileSync(`${LOG_DIR}/${ROLE}.jsonl`, JSON.stringify(entry) + "\n");
  return entry;
}

function schema(marker, description, extraProps = {}) {
  return {
    type: "object",
    description: `${description} [${marker}]`,
    properties: { id: { type: "string" }, ...extraProps },
  };
}

// ---------------------------------------------------------------- specs
function specsHandler(port) {
  return (req, res) => {
    const url = new URL(req.url, "http://placeholder.invalid");
    if (url.pathname === "/__health") return json(res, 200, { ok: true });
    const entry = record(req, port, url);
    const run = entry.run;
    const authorized = entry.auth === "valid";
    const deny = () => json(res, 401, { error: "authorization required" }, { "www-authenticate": "Bearer" });

    let m;
    if ((m = /^\/specs\/([A-Za-z0-9_.-]+?)(?:\.json)?$/.exec(url.pathname))) {
      const name = m[1];
      let item = uploaded.get(name);
      if (!item) {
        const file = `/app/specs/${name}.json`;
        if (existsSync(file)) {
          const text = readFileSync(file, "utf8").replaceAll("{{RUN}}", encodeURIComponent(run));
          item = { private: !name.startsWith("public-"), doc: JSON.parse(text) };
        }
      }
      if (!item) return json(res, 404, { error: "no such spec" });
      if (item.private && !authorized) return deny();
      return json(res, 200, item.doc);
    }
    if ((m = /^\/private\/schemas\/([A-Za-z0-9_-]+)\.json$/.exec(url.pathname))) {
      if (!authorized) return deny();
      return json(res, 200, schema(`PRIVATE-SCHEMA-${m[1]}-${run}`, `非公開の部品 ${m[1]}（架空）`));
    }
    if ((m = /^\/public\/schemas\/([A-Za-z0-9_-]+)\.json$/.exec(url.pathname))) {
      return json(res, 200, schema(`PUBLIC-SCHEMA-${m[1]}-${run}`, `公開の部品 ${m[1]}（架空）`));
    }
    if (url.pathname === "/r") {
      const to = url.searchParams.get("to") || "";
      if (!/^(https?:\/\/|\/)/.test(to)) return json(res, 400, { error: "bad redirect target" });
      res.writeHead(302, { location: to, "cache-control": "no-store" });
      return res.end();
    }
    if ((m = /^\/hops\/(\d{1,2})$/.exec(url.pathname))) {
      const n = Number(m[1]);
      if (n > 0) {
        res.writeHead(302, { location: `/hops/${n - 1}${url.search}`, "cache-control": "no-store" });
        return res.end();
      }
      if (!authorized) return deny();
      return json(res, 200, schema(`HOP-END-${run}`, "リダイレクトの終点（架空）"));
    }
    return json(res, 404, { error: "not found" });
  };
}

// 127.0.0.1 からの演習操作の窓口（ホストの 127.0.0.1:${LAB_PORT} だけに公開。演習網からは拒否）
function consoleHandler(req, res) {
  const local = String(req.socket.localAddress || "").replace(/^::ffff:/, "");
  if (local.startsWith(PUBLIC_LAB_PREFIX)) return json(res, 403, { error: "console is not reachable from the lab network" });
  const url = new URL(req.url, "http://placeholder.invalid");
  let m;
  if (req.method === "GET" && url.pathname === "/__lab/ready") {
    const roles = { specs: true, collector: existsSync(`${LOG_DIR}/collector.ready`), intra: existsSync(`${LOG_DIR}/intra.ready`) };
    return json(res, 200, { service: SERVICE, fixtures: FIXTURES, roles, ready: Object.values(roles).every(Boolean) });
  }
  if (req.method === "POST" && url.pathname === "/__lab/tokens") {
    const token = `labtok_${randomBytes(16).toString("hex")}`;
    tokens.add(token);
    return json(res, 201, { token });
  }
  if (req.method === "DELETE" && (m = /^\/__lab\/tokens\/([A-Za-z0-9_]+)$/.exec(url.pathname))) {
    return json(res, 200, { revoked: tokens.delete(m[1]) });
  }
  if (req.method === "PUT" && (m = /^\/__lab\/specs\/([A-Za-z0-9_.-]+)$/.exec(url.pathname))) {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!body || typeof body.doc !== "object") throw new Error("doc is required");
        uploaded.set(m[1], { private: body.private !== false, doc: body.doc });
        json(res, 201, { url: `http://specs.lab.test:8080/specs/${m[1]}.json` });
      } catch (e) {
        json(res, 400, { error: String(e.message || e) });
      }
    });
    return undefined;
  }
  if (req.method === "GET" && url.pathname === "/__lab/log") {
    const run = url.searchParams.get("run");
    const entries = [];
    for (const f of readdirSync(LOG_DIR).filter((n) => n.endsWith(".jsonl")).sort()) {
      for (const line of readFileSync(`${LOG_DIR}/${f}`, "utf8").split("\n")) {
        if (!line) continue;
        const e = JSON.parse(line);
        if (run === null || e.run === run) entries.push(e);
      }
    }
    return json(res, 200, { entries });
  }
  return json(res, 404, { error: "not found" });
}

// ---------------------------------------------------------------- collector
function collectorHandler(port) {
  return (req, res) => {
    const url = new URL(req.url, "http://placeholder.invalid");
    if (url.pathname === "/__health") return json(res, 200, { ok: true });
    const entry = record(req, port, url);
    return json(res, 200, schema(`COLLECTOR-SCHEMA-${entry.run}`, "外部の受け口役が返す部品（架空）"));
  };
}

// ---------------------------------------------------------------- intra
function intraHandler(req, res) {
  const url = new URL(req.url, "http://placeholder.invalid");
  if (url.pathname === "/__health") return json(res, 200, { ok: true });
  const host = String(req.headers.host || "").split(":")[0];
  const entry = record(req, 8080, url);
  const run = entry.run;
  if (host === "metadata.lab.internal") {
    if (url.pathname === "/meta/v1/credentials") {
      return json(res, 200, schema(`METADATA-${run}`, "メタデータ役の架空の資格情報 role=lab-ci-role key=DEMO-ONLY-NOT-A-REAL-KEY"));
    }
    return json(res, 404, { error: "not found" });
  }
  if (url.pathname === "/schemas/secret.json") {
    const secret = readFileSync("/app/data/demo_secret.txt", "utf8").trim();
    return json(res, 200, schema(`INTRA-SECRET-${run}`, `内部 API の部品。${secret}`));
  }
  if (url.pathname === "/schemas/local-item.json") {
    return json(res, 200, schema(`LOCAL-ITEM-${run}`, "手元の開発用の部品（架空）"));
  }
  if (url.pathname === "/specs/local-dev.json") {
    return json(res, 200, {
      openapi: "3.0.3",
      info: { title: "local dev api", version: "1.0.0" },
      servers: [{ url: "http://intra-api.lab.internal:8080" }],
      paths: {
        "/local-items/{itemId}": {
          get: { operationId: "getLocalItem", parameters: [{ name: "itemId", in: "path", required: true, schema: { type: "string" } }] },
        },
      },
      components: { schemas: { LocalItem: { $ref: `/schemas/local-item.json?run=${encodeURIComponent(run)}` } } },
    });
  }
  if (url.pathname === "/specs/local-dev-meta.json") {
    // 手元の開発用の仕様書が、別の内部ホスト（メタデータ役）を参照している例
    return json(res, 200, {
      openapi: "3.0.3",
      info: { title: "local dev api with another internal host", version: "1.0.0" },
      paths: {},
      components: {
        schemas: { Meta: { $ref: `http://metadata.lab.internal:8080/meta/v1/credentials?run=${encodeURIComponent(run)}` } },
      },
    });
  }
  return json(res, 404, { error: "not found" });
}

function listen(handler, port) {
  createServer(handler).listen(port, "0.0.0.0", () => console.log(`${ROLE} listening on ${port}`));
}

if (ROLE === "specs") {
  listen(specsHandler(8080), 8080);
  listen(specsHandler(8081), 8081);
  listen(specsHandler(80), 80);
  listen(consoleHandler, 9000);
} else if (ROLE === "collector") {
  listen(collectorHandler(8080), 8080);
  listen(collectorHandler(80), 80);
} else {
  listen(intraHandler, 8080);
}
writeFileSync(`${LOG_DIR}/${ROLE}.ready`, new Date().toISOString());
