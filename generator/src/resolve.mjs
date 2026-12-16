// 仕様書を取り、外部の参照（$ref）をすべて先に取ってから（warm-up）、参照を中身に置き換える。
import { fetchRemoteDocument } from "./remote.mjs";

const MAX_DOCUMENTS = 100;
const MAX_DEPTH = 30;

function collectRefs(node, out = []) {
  if (Array.isArray(node)) {
    for (const v of node) collectRefs(v, out);
  } else if (node && typeof node === "object") {
    if (typeof node.$ref === "string") out.push(node.$ref);
    for (const [k, v] of Object.entries(node)) {
      if (k !== "$ref") collectRefs(v, out);
    }
  }
  return out;
}

function splitRef(ref, baseUrl) {
  const abs = new URL(ref, baseUrl);
  const pointer = abs.hash ? decodeURIComponent(abs.hash.slice(1)) : "";
  abs.hash = "";
  return { docUrl: abs.href, protocol: abs.protocol, pointer };
}

function pointerGet(doc, pointer) {
  if (!pointer || pointer === "/") return doc;
  let cur = doc;
  for (const raw of pointer.replace(/^\//, "").split("/")) {
    const key = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (cur === null || typeof cur !== "object" || !(key in cur)) {
      throw new Error(`reference pointer not found: #${pointer}`);
    }
    cur = cur[key];
  }
  return cur;
}

// 外部の参照の URL を、仕様書をたどりながら見つけた順に取りに行く。
async function warmUpRemoteRefs(root, config, cache) {
  const queue = [root];
  while (queue.length > 0) {
    const current = queue.shift();
    for (const ref of collectRefs(current.doc)) {
      if (ref.startsWith("#")) continue;
      const { docUrl, protocol } = splitRef(ref, current.url);
      if (protocol !== "http:" && protocol !== "https:") continue;
      if (cache.has(docUrl)) continue;
      if (cache.size >= MAX_DOCUMENTS) throw new Error("too many referenced documents");
      const fetched = await fetchRemoteDocument(docUrl, config);
      cache.set(docUrl, fetched);
      queue.push(fetched);
    }
  }
}

function deref(node, baseUrl, cache, isRoot, depth) {
  if (depth > MAX_DEPTH) throw new Error("reference nesting is too deep");
  if (Array.isArray(node)) return node.map((v) => deref(v, baseUrl, cache, isRoot, depth));
  if (!node || typeof node !== "object") return node;
  if (typeof node.$ref === "string") {
    const ref = node.$ref;
    if (ref.startsWith("#") && isRoot) return { $ref: ref };
    const { docUrl, protocol, pointer } = splitRef(ref, baseUrl);
    const target = cache.get(docUrl);
    if (!target) {
      return { description: `unresolved reference (${protocol})` };
    }
    return deref(pointerGet(target.doc, pointer), target.url, cache, false, depth + 1);
  }
  const out = {};
  for (const [k, v] of Object.entries(node)) out[k] = deref(v, baseUrl, cache, isRoot, depth);
  return out;
}

export async function loadSpec(config) {
  const sourceUrl = new URL(config.url).href;
  const cache = new Map();
  const root = await fetchRemoteDocument(sourceUrl, config);
  cache.set(sourceUrl, root);
  await warmUpRemoteRefs(root, config, cache);
  return deref(root.doc, root.url, cache, true, 0);
}
