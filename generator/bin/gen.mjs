#!/usr/bin/env node
// 教材用の架空の API クライアント生成器の CLI。
//   node bin/gen.mjs --url <仕様書の URL> --output <出力する .ts のパス>
// 認証トークンは環境変数（既定 LAB_SPEC_TOKEN。--token-env で名前を変えられる）から読む。
// トークンの値は標準出力・標準エラーに出さない。
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { renderClient } from "../src/render.mjs";
import { loadSpec } from "../src/resolve.mjs";

function parseArgs(argv) {
  const out = { tokenEnv: "LAB_SPEC_TOKEN" };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--url") out.url = argv[++i];
    else if (a === "--output") out.output = argv[++i];
    else if (a === "--token-env") out.tokenEnv = argv[++i];
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!out.url || !out.output) throw new Error("usage: gen.mjs --url <spec url> --output <file.ts>");
  return out;
}

try {
  const args = parseArgs(process.argv.slice(2));
  const config = { url: args.url, authorizationToken: process.env[args.tokenEnv] || "" };
  const spec = await loadSpec(config);
  const code = renderClient(spec);
  mkdirSync(dirname(args.output), { recursive: true });
  writeFileSync(args.output, code);
  console.log(`generated ${args.output} (${Buffer.byteLength(code)} bytes)`);
} catch (e) {
  console.error(`generation failed: ${e && e.message ? e.message : e}`);
  process.exit(1);
}
