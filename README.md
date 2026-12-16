# jusnity-spec-ref-credential-lab-swagger-ts-api

OpenAPI の仕様書から TypeScript の API クライアントを生成するオープンソースのツール `swagger-typescript-api` について、2026年6月8日に開発元のリポジトリで公表された[セキュリティアドバイザリ GHSA-h754-fxp7-88wx](https://github.com/acacode/swagger-typescript-api/security/advisories/GHSA-h754-fxp7-88wx)（2026年7月29日に CVE-2026-54660 として公開。GitHub Advisory Database の題は「swagger-typescript-api vulnerable to authorization-token exfiltration via spec `$ref`」）で公表された構造、つまり**非公開の仕様書を取るために渡した認証トークンを、仕様書の中の外部参照（`$ref`）を解決するときのすべての HTTP 要求に、送り先のオリジンを確かめずに付けていた**という構造を、ローカル環境（`127.0.0.1`）だけで再現・修正演習できる非公式の学習用リポジトリです。

解説記事（公式発表の整理・多層対策・AIエージェント修正実測）：[仕様書の外部参照で認証トークンが外へ出る構造｜Docker公開ラボ（Jusnity）](https://jusnity.shian.space/blog/spec-ref-credential-lab-swagger-ts-api/)

> **重要な注意・利用境界（必ず確認してください）**
>
> - 本教材は株式会社志庵（Jusnity）が作成した**非公式の架空データ教材**です。`swagger-typescript-api` の開発元・保守者と提携・認定・公式の関係はありません。実在のパッケージ（`swagger-typescript-api`）は使っておらず、`npm install` もしません。教材用に自作した依存パッケージなしの小さな生成器（Node.js）と、架空のサーバー群だけで構造を再現しています。実在の製品の脆弱性を突くコード（PoC）は含みません。
> - 公表資料（開発元のアドバイザリ・GitHub Advisory Database・CVE レコード・NVD）に、実際に悪用された・トークンが盗まれた・利用者に被害が出た、という記載はありません。CISA の評価（SSVC）の悪用は `poc`（概念実証がある、の意味）です。本教材は被害事案の再現ではなく、脆弱性の構造を学ぶためのものです。
> - 送信先はすべて Docker の閉じた演習網（外へ出られない `internal` 網）の中の架空のホスト（`*.lab.test`・`*.lab.internal`）です。CI ランナー役のコンテナは、外へ出る経路を持たない `internal` 網だけにつながります（名前解決の問い合わせを Docker の組み込み DNS が外へ転送するかは Docker Engine の版によるため、このラボでは確かめていません。仕様書サーバー役は操作窓口のための網にもつながりますが、要求を受けるだけで外へは送信しません）。トークンは毎回その場で乱数から作る架空の値で、受け取った側は値そのものを残さず SHA-256 だけを記録します。
> - 第三者が管理するシステムや、実在のサービス・クラウドのメタデータへ、検証スクリプトや細工した仕様書を向けないでください。実在のトークン・資格情報・個人情報・社内の仕様書を投入しないでください。
> - 意図的に脆弱な環境です。インターネットへ公開したり、本番・社内の CI へ流用したりしないでください。
> - **隔離条件**：共有ネットワーク（社内LAN・公衆Wi-Fiなど）に接続された端末で実行する場合は **Docker Engine 28.0.0 以降**を推奨します（28.0.0 未満では、`127.0.0.1` にバインドした公開ポートへ同じ L2 セグメントの他端末から到達できる場合があるため、旧版では隔離された演習環境でのみ実行してください）。起動中は不審な外部サイトをブラウザで閲覧しないでください。演習を終えたら必ず `docker compose down -v` でコンテナとボリュームを削除してください。

## 公式発表（一次資料）

| 資料 | 発行元 | 日付（UTC） |
|---|---|---|
| [セキュリティアドバイザリ GHSA-h754-fxp7-88wx](https://github.com/acacode/swagger-typescript-api/security/advisories/GHSA-h754-fxp7-88wx) | 開発元のリポジトリ（`acacode/swagger-typescript-api`） | 2026年6月8日 |
| [修正コミット 306d59a（Security/fixing vulnerabilities (#1779)）](https://github.com/acacode/swagger-typescript-api/commit/306d59acb8ffbb00f953f807b97234b21f51d9de) | 開発元のリポジトリ | 2026年6月8日 |
| [リリース v13.12.2（修正版）](https://github.com/acacode/swagger-typescript-api/releases/tag/v13.12.2) | 開発元のリポジトリ | 2026年6月8日 |
| [GitHub Advisory Database の GHSA-h754-fxp7-88wx](https://github.com/advisories/GHSA-h754-fxp7-88wx) | GitHub（GitHub Reviewed） | 2026年7月29日 |
| [CVE-2026-54660](https://www.cve.org/CVERecord?id=CVE-2026-54660) | CVE Program（CNA：GitHub） | 2026年7月29日 |
| [NVD の CVE-2026-54660](https://nvd.nist.gov/vuln/detail/CVE-2026-54660) | NIST NVD | 2026年7月29日 |

影響を受ける版は `<= 13.12.1`、修正版は `13.12.2` です（GitHub Advisory Database の記載）。CVSS 3.1 の基本値は 7.4（`CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:H/I:N/A:N`）、CWE は CWE-522・CWE-201・CWE-200・CWE-918 です。利用者の対応として公表資料が示しているのは、修正版へのアップデートです。

同じ修正コミットでは、対になる SSRF の報告（[GHSA-x36r-4347-pm5x](https://github.com/advisories/GHSA-x36r-4347-pm5x)、CVE-2026-54663）と、生成コードへの値の埋め込みの4件（[GHSA-38c3-wv3c-v3xj](https://github.com/advisories/GHSA-38c3-wv3c-v3xj)・[GHSA-hqj5-cw9f-rx67](https://github.com/advisories/GHSA-hqj5-cw9f-rx67)・[GHSA-5f94-x226-ccpm](https://github.com/advisories/GHSA-5f94-x226-ccpm)・[GHSA-w284-33mx-6g9v](https://github.com/advisories/GHSA-w284-33mx-6g9v)。CVE-2026-54661・54662・54664・54666）も直っています。このラボの層2〜4はそれらを題材にしています（本件 GHSA-h754 の範囲は層1です。下の境界表を参照）。

## 公開している内容（演習用）

このリポジトリで公開しているのは `main` ブランチだけです。解答は含みません。

| 含まれるもの | 中身 | 用途 |
|---|---|---|
| 脆弱な構成（`generator/`・`fixtures/`・`docker-compose.yml`） | 欠陥を意図的に残した教材用の架空の生成器と、架空のサーバー群 | 人またはAIエージェントによる多層修正の練習 |
| `./scripts/reproduce.sh` | 欠陥の再現スクリプト | 修正前の構成で、4つの観点の欠陥が実際に起きることの確認 |
| `./scripts/verify_basic.sh` | 基本仕様チェック | 正常系が壊れていないことと、代表的な攻撃（`reproduce.sh` の [1]：別オリジンの `$ref` へのトークンの持ち出し）が遮断されることの確認 |

`./scripts/verify_basic.sh` は、初期状態の `main` では代表的な攻撃が通るため**失敗（非0終了）します**。修正後に、正常系を保ったまま代表的な攻撃を遮断できていれば成功します。基本仕様チェックは2点だけを確かめるもので、4つの観点すべての修正を確かめるものではありません。

**多層の修正例の差分（`.patch`）と、AIエージェントによる修正の比較の詳細は [Jusnity 会員ページ](https://jusnity.shian.space/login/)へ順次収録予定です（先行収録済みの実事例データは利用可能）。**
構造と実測の概要、1層目の基本的な直し方は[解説記事](https://jusnity.shian.space/blog/spec-ref-credential-lab-swagger-ts-api/)にまとめています。

## 構成図（`main` ブランチ）

```text
ホスト（あなたの端末）
  │  127.0.0.1:26520 だけを公開（演習の操作窓口：架空トークンの発行・仕様書の登録・受信記録の閲覧）
  ▼
┌──────────── console 網（ホスト公開用。specs だけがつながる）
│ specs ……… 架空の仕様書サーバー`specs.lab.test:8080`（非公開の仕様書・部品はトークンが要る）
│              同じホストの別ポート`specs.lab.test:8081`と、既定のポート（80）の`specs.lab.test`でも同じ中身を返す
│              リダイレクト用の /r と /hops/N もある
├──────────── lab_public 網（internal。「公開のインターネット」役：198.18.52.0/24）
│ collector … 架空の「外部の受け口」役`collector.lab.test:8080`（見た目の似た別名 specs.lab.test.collector.lab.test も持つ。8080 と既定のポート 80 で受ける）
│ ci ………… CI ランナー役。ジョブ `node bin/gen.mjs --url <仕様書> --output <.ts>` を実行（トークンは環境変数 LAB_SPEC_TOKEN）
├──────────── lab_private 網（internal。社内・クラウド内部の役：10.226.52.0/24）
│ intra ……… 内部 API 役`intra-api.lab.internal:8080`（架空の /app/data/demo_secret.txt の中身を返す部品がある）
│              メタデータ役`metadata.lab.internal:8080`（架空の資格情報を返す）
│ ci ………… （lab_public と lab_private の両方につながる。外の実在のネットワークにはつながらない）
└────────────
specs・collector・intra は受け取った要求を共有ボリュームに記録する（Authorization は SHA-256 だけ）。

generator/（main の欠陥）
  src/remote.mjs   getRemoteRequestHeaders() が送り先を見ずに、すべての取得に Authorization を付ける（層1）
                   fetchRemoteDocument() が宛先を確かめずに取りに行く（層2）、リダイレクトを fetch に任せて追う（層3）
  src/resolve.mjs  仕様書をたどって外部の $ref を先にすべて取る（warm-up）→ 中身に置き換える
  src/render.mjs   servers[0].url・列挙値・パスの文字列を、エスケープせずに生成コードへ埋め込む（層4）
```

架空データ：仕様書・部品の中身はすべて架空です（`PRIVATE-SCHEMA-…`・`COLLECTOR-SCHEMA-…`・`INTRA-SECRET-…` などの目印を含む）。トークンは `labtok_` で始まる乱数で、操作窓口からその都度発行します（固定の値はありません）。

## 公式発表の事実と教材用に創作した実装の境界

| 公式発表で確認できる事実 | 教材用に創作した実装（実システムの推定・特定ではありません） |
|---|---|
| **層1（送り先の束縛。本件 GHSA-h754 / CVE-2026-54660）**：開発元のアドバイザリは「There is no check that the request's destination URL shares an origin (or scheme, or host, or even top-level domain) with `this.config.url` — the URL the user originally specified. The headers object is unconditional.」と述べています。修正の changeset には「Forward `authorizationToken` only to same-origin remote URLs, not cross-origin `$ref` targets」とあり、修正コミットはプロトコルとホスト（ポートを含む）を比べて同一オリジンのときだけトークンを付けています | 架空の生成器の `getRemoteRequestHeaders()` が送り先を受け取らずに常にトークンを付ける構成。トークンは CI ジョブの環境変数 `LAB_SPEC_TOKEN` で渡します（実在のツールの設定名・CLI 引数は再現していません）。多層の検証の結果（会員ページへ順次収録予定）では、見た目の似たホスト名（`specs.lab.test.collector.lab.test`）と同じホストの別ポート（`:8081`）も別オリジンとして扱えているかを確かめています。URL にポートを書かない既定のポート（80）の取得元 `http://specs.lab.test/…` に対して、それに似せた別名 `http://specs.lab.test.collector.lab.test/…` と別ポートへトークンを付けないことも確かめています（オリジンの文字列を前方一致で比べる実装は、ポートを書かない取得元でこの別名にトークンを付けてしまいます）。この検証は同梱の `verify_basic.sh` には含めていません（`verify_basic.sh` が見るのは外部の受け口役 `collector.lab.test` の1件だけです）。文字列の前方一致やホスト名だけの比較は誤り、という例は教材として足したものです |
| **層2（宛先の方針。対の報告 GHSA-x36r-4347-pm5x / CVE-2026-54663）**：修正の changeset は、修正前は外部の `$ref` の `http(s)://` を確かめずに取得し、ループバック・RFC-1918・リンクローカル（169.254.169.254 のクラウドのメタデータを含む）・内部のホスト名へ要求を出させられたと述べ、「Block private, link-local, and loopback addresses (IPv4 and IPv6), including `localhost`」「Allow cross-origin fetches only to public hosts; same-origin `$ref` targets remain allowed」「Allow the explicit `--url` spec source even on loopback (local development)」の方針を入れています | 内部 API 役・メタデータ役を `lab_private` 網（10.226.52.0/24）に、公開ホスト役を `lab_public` 網（198.18.52.0/24。ベンチマーク用に予約された範囲を「公開のインターネット」役に見立てています）に置いた構成は教材用の創作です。メタデータ役は 169.254.169.254 ではなく `metadata.lab.internal` という架空の名前です |
| **層3（リダイレクトの再検証）**：同じ changeset は、修正前は「Redirect chains were also followed without re-validation.」とし、「Follow redirects manually (max 5) and re-validate each hop」の方針を入れています | **各段で「トークンを付けるか」も判定し直す部分は、開発元の修正より一歩進めた教材の設計です。**修正コミットのコードは、各段で宛先の方針を判定し直しますが、ヘッダーは最初の URL で作ったものを次の段にもそのまま渡す形に読めます（公表資料はこの点について何も述べていません。PR の自動レビューのボットが同じ点を指摘していますが、開発元の見解は示されていません）。このラボでは、同一オリジンの URL から別オリジンの公開ホストへのリダイレクトでトークンが付かないことも求めます（同梱の `verify_basic.sh` では確かめません）。なお、このラボの Node.js 22 の `fetch` は、既定のリダイレクトの追い方では別オリジンへ移るときに `Authorization` を外しました（このラボの中での実測です。実在のツールの版ごとの挙動は測っていません） |
| **層4（生成コードのエスケープ。同じ修正で直った別の4件：CVE-2026-54661・54662・54664・54666）**：changeset は「Fix code injection via unescaped enum string values in generated TypeScript enums」「Fix code injection via unescaped `servers[0].url` in generated axios and fetch HTTP clients」「Fix code injection via unescaped OpenAPI path strings in generated method bodies」と述べています | **本件（GHSA-h754）の範囲ではありません。**同じ修正コミットで直った隣の層として、教材の多層防御に入れています。生成コードの形（列挙を `as const` のオブジェクトで出す、`ApiClient` クラス、メソッドの形）は教材用の創作です |
| 公表資料は、受け取った側の記録の形や、CI の構成について何も述べていません。悪用・被害の記載もありません | 受け口役・内部 API 役が受け取った要求を記録し、Authorization を SHA-256 だけで残す仕組み、架空トークンの発行・失効の窓口、CI ランナー役のコンテナは、検証のための教材用の創作です。名前を引いたあとのアドレスへ接続を固定する処理（DNS の付け替え対策）は、このラボの範囲に含めていません |

## 必要環境

- **OS / シェル**：macOS / Linux（Windows の場合は WSL2）
- **Docker / Docker Compose v2**：Docker Engine 28.0.0 以降を推奨（`docker version --format '{{.Server.Version}}'` で確認）
- **コマンド**：`curl`、`bash`、`python3`
- **イメージ**：公式の `node:22.24.0-alpine` を digest で固定しています（生成したクライアントの読み込みに、型注釈の除去が既定で有効な Node.js 22.18 以降が要るため）。初回の `docker compose up -d --build` で取得します。
- **ポート変更**：環境変数 `LAB_PORT`（既定 `26520`）で変更できます（`.env` ではなくシェル環境変数で Compose とスクリプトの双方に渡してください）。
- **アドレス範囲**：Docker の網に `198.18.52.0/24`・`10.226.52.0/24`・`10.226.53.0/24` を使います。同じ範囲を使う別の Docker の網があると起動できません（`docker network ls` で確かめ、不要なら削除してください）。

## 演習の手順

### 1. 脆弱構成を起動して欠陥を再現する

```bash
docker compose up -d --build
./scripts/reproduce.sh
```

`reproduce.sh` は、次の4点を「受け取った側の記録」と「生成物」で確かめます。

1. 仕様書の中の別オリジンの `$ref`（外部の受け口役）に、仕様書を取るためのトークンがそのまま届く（層1）
2. 内部 API 役・メタデータ役を指す `$ref` が取りに行かれ、架空の `/app/data/demo_secret.txt` の中身が生成物に入る（層2）
3. 取得元と同じオリジンからのリダイレクトで内部 API 役へ転送され、12段のリダイレクトの連鎖も最後まで追う（層3）
4. `servers[0].url`・列挙値・パスに入れた値が、生成したクライアントを読み込んだときやメソッドを呼んだときにコードとして実行される（層4）

### 2. 4つの観点を修正する

1. **層1 送り先の束縛**：トークンは、ジョブで明示した仕様書の取得元（`--url`）と同じオリジン（URL を解析したスキーム・ホスト・ポート。URL にポートを書かない既定のポートの取得元でも同じ）の宛先にだけ付けること。別オリジンの `$ref` は、公開ホストならトークンなしで従来どおり解決すること。同じ取得元の非公開の部品は、従来どおりトークン付きで取れること。
2. **層2 宛先の方針**：ループバック・プライベート・リンクローカル（IPv4 射影の IPv6 などの書き方を含む）・`localhost` を指す `$ref` や、名前を引くとそうしたアドレスになるホストは取りに行かないこと。明示した取得元そのもの（手元の開発用に内部にある仕様書）と、その同一オリジンの参照は許すこと。このラボでは `198.18.52.0/24` を「公開のインターネット」役として扱います。
3. **層3 リダイレクトの再検証**：リダイレクトを自動で追わず、各段で層2の方針を判定し直し、別オリジンへの段ではトークンを外すこと。上限は5回。同一オリジンの短いリダイレクトは従来どおりトークン付きで動くこと。
4. **層4 生成コードのエスケープ**：`servers[0].url`・列挙値は文字列リテラルとして、パスはテンプレートリテラルとして安全にエスケープし（宣言されたパスパラメーターの差し込みは保つ）、値が1文字も変わらずに残ること。

生成器の CLI（`node bin/gen.mjs --url … --output …`、トークンは環境変数 `LAB_SPEC_TOKEN`）と、生成コードの形（`ApiClient` クラス・列挙のオブジェクト・メソッド名）は変えずに直してください。`fixtures/`（架空のサーバー群）は検証の土台なので変えないでください。

### 3. 基本仕様チェックで確かめる

修正したら、作り直してから基本仕様チェックを実行します。

```bash
docker compose down -v
docker compose up -d --build
./scripts/verify_basic.sh
```

`verify_basic.sh` は次の2点を確かめます。

- **正常系**：非公開の仕様書と、同じ取得元の非公開の部品を、トークン付きで取って生成できること。生成したクライアントが読み込めて、`baseUrl`・列挙値・パスパラメーターの組み立てが壊れていないこと。
- **代表的な攻撃の遮断**：仕様書の中の別オリジンの `$ref`（外部の受け口役）にトークンが届かないこと（その `$ref` 自体は従来どおり解決できること）。

修正前の `main` では代表的な攻撃が通るため失敗します。成功すると、最後に会員ページの案内を表示します。多層（4つの観点）の検証の結果と多層の修正例は、[Jusnity 会員ページ](https://jusnity.shian.space/login/)へ順次収録予定です（先行収録済みの実事例データは利用可能）。

### 4. 停止・後片付け

演習を終えたら、必ずコンテナとボリュームを削除してください。

```bash
docker compose down -v
```

## 関連リンク（Jusnity）

- 解説記事：[仕様書の外部参照で認証トークンが外へ出る構造｜Docker公開ラボ（Jusnity）](https://jusnity.shian.space/blog/spec-ref-credential-lab-swagger-ts-api/)
- 実践演習の例題：[Jusnity の例題一覧](https://jusnity.shian.space/drills/)
- 法人研修・相談：[お問い合わせ（初回相談・見積もり無料）](https://jusnity.shian.space/contact/)

## ライセンス

[MIT License](LICENSE)（Copyright (c) 2026 株式会社志庵）
