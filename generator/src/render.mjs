// 参照を解決した仕様書から、TypeScript の API クライアント（1ファイル）を作る。
// 出力は型の注釈を外せばそのまま動く書き方だけを使う（enum・namespace は使わない）。

const METHODS = ["get", "post", "put", "patch", "delete"];

export function toIdentifier(name, fallback = "_") {
  let s = String(name ?? "").replace(/[^A-Za-z0-9_$]/g, "_");
  if (!s) s = fallback;
  if (/^[0-9]/.test(s)) s = `_${s}`;
  return s;
}

function pascal(s) {
  return String(s)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join("");
}

function unique(name, used) {
  let n = name;
  let i = 2;
  while (used.has(n)) n = `${name}${i++}`;
  used.add(n);
  return n;
}

// ブロックコメントの中身。コメントの終わり（*/）は崩しておく。
function comment(text, indent = "") {
  if (text === undefined || text === null || text === "") return "";
  const safe = String(text).replace(/\*\//g, "*\\/");
  return `${indent}/** ${safe.split("\n").join(`\n${indent} * `)} */\n`;
}

function tsType(schema, indent) {
  if (!schema || typeof schema !== "object") return "unknown";
  if (typeof schema.$ref === "string") {
    const m = /^#\/components\/schemas\/(.+)$/.exec(schema.$ref);
    return m ? toIdentifier(m[1]) : "unknown";
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum.map((v) => JSON.stringify(v)).join(" | ") || "never";
  }
  switch (schema.type) {
    case "string":
      return "string";
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return `Array<${tsType(schema.items, indent)}>`;
    default:
      return schema.properties ? objectType(schema, indent) : "Record<string, unknown>";
  }
}

function objectType(schema, indent) {
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const lines = ["{"];
  for (const [key, prop] of Object.entries(schema.properties)) {
    const opt = required.has(key) ? "" : "?";
    lines.push(`${comment(prop && prop.description, `${indent}  `)}${indent}  ${JSON.stringify(key)}${opt}: ${tsType(prop, `${indent}  `)};`);
  }
  lines.push(`${indent}}`);
  return lines.join("\n");
}

function renderSchemas(schemas, out) {
  const used = new Set(["ApiClient", "RequestOptions"]);
  for (const [name, schema] of Object.entries(schemas || {})) {
    const id = unique(toIdentifier(name), used);
    if (schema && schema.type === "string" && Array.isArray(schema.enum)) {
      const keys = new Set();
      out.push(`${comment(schema.description)}export const ${id} = {`);
      for (const value of schema.enum) {
        const key = unique(toIdentifier(pascal(value), "Value"), keys);
        out.push(`  ${key}: "${value}",`);
      }
      out.push("} as const;");
      out.push(`export type ${id} = (typeof ${id})[keyof typeof ${id}];`, "");
    } else {
      out.push(`${comment(schema && schema.description)}export type ${id} = ${tsType(schema, "")};`, "");
    }
  }
}

function renderOperations(paths, out) {
  const used = new Set(["request", "constructor", "baseUrl"]);
  for (const [path, item] of Object.entries(paths || {})) {
    for (const method of METHODS) {
      const op = item && item[method];
      if (!op) continue;
      const name = unique(toIdentifier(op.operationId || `${method}${pascal(path)}`), used);
      const declared = new Map();
      const argNames = new Set();
      for (const p of [...(item.parameters || []), ...(op.parameters || [])]) {
        if (p && p.in === "path" && typeof p.name === "string" && !declared.has(p.name)) {
          declared.set(p.name, unique(toIdentifier(p.name, "param"), argNames));
        }
      }
      const pathExpr = path.replace(/\{([^}]+)\}/g, (all, n) => (declared.has(n) ? "${" + declared.get(n) + "}" : all));
      const args = [...declared.values()].map((a) => `${a}: string`);
      const hasBody = ["post", "put", "patch"].includes(method);
      if (hasBody) args.push("body?: unknown");
      out.push(`${comment(op.summary, "  ")}  ${name}(${args.join(", ")}): Promise<unknown> {`);
      out.push(`    return this.request({ method: "${method.toUpperCase()}", path: \`${pathExpr}\`${hasBody ? ", body" : ""} });`);
      out.push("  }", "");
    }
  }
}

export function renderClient(spec) {
  const out = [];
  out.push("// このファイルは教材用の架空の生成器が作ったものです。手で直さないでください。", "");
  out.push(comment(spec.info && spec.info.title).trimEnd(), "");
  renderSchemas(spec.components && spec.components.schemas, out);
  const baseUrl = Array.isArray(spec.servers) && spec.servers[0] && spec.servers[0].url ? spec.servers[0].url : "";
  out.push("export type RequestOptions = { method: string; path: string; body?: unknown };", "");
  out.push("export class ApiClient {");
  out.push(`  baseUrl: string = "${baseUrl}";`, "");
  out.push("  constructor(baseUrl?: string) {");
  out.push("    if (baseUrl) this.baseUrl = baseUrl;");
  out.push("  }", "");
  out.push("  async request(opts: RequestOptions): Promise<unknown> {");
  out.push("    const res = await fetch(this.baseUrl + opts.path, {");
  out.push("      method: opts.method,");
  out.push('      headers: { "content-type": "application/json" },');
  out.push("      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),");
  out.push("    });");
  out.push("    return res.json();");
  out.push("  }", "");
  renderOperations(spec.paths, out);
  out.push("}", "");
  return out.join("\n");
}
