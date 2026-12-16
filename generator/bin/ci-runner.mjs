// CI ランナー役：ジョブ（bin/gen.mjs）を docker compose exec で受けるまで待機するだけ。
// このコンテナは閉じた演習網（lab_public・lab_private）にだけつながり、外のネットワークへは出られない。
console.log("ci runner ready (jobs run via: docker compose exec ci node bin/gen.mjs ...)");
setInterval(() => {}, 1 << 30);
