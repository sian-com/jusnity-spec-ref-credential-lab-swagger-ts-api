// 仕様書そのものと、仕様書の中の外部の参照（$ref）を HTTP で取る部分。
// config.url は、利用者（CI ジョブ）が明示して指定した仕様書の取得元。
// config.authorizationToken は、非公開の仕様書を取るために渡す認証トークン。

export function getRemoteRequestHeaders(config) {
  const headers = { accept: "application/json" };
  if (config.authorizationToken) {
    headers.authorization = `Bearer ${config.authorizationToken}`;
  }
  return headers;
}

export async function fetchRemoteDocument(url, config) {
  const res = await fetch(url, {
    headers: getRemoteRequestHeaders(config),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`failed to fetch ${url}: HTTP ${res.status}`);
  }
  return { url: res.url || url, doc: await res.json() };
}
