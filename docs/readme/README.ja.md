<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.webp"><img src="assets/hero.webp" width="100%" alt="エージェントのビルが並ぶ小さな街の上で回る Helios のオーブ"></picture>

<h1 align="center">自分の Mac で動く、自分だけの AI ハブ</h1>

<p align="center"><a href="../../README.md">English</a> &nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp; <b>日本語</b> &nbsp; <a href="README.ko.md">한국어</a> &nbsp; <a href="README.es.md">Español</a> &nbsp; <a href="README.fr.md">Français</a> &nbsp; <a href="README.de.md">Deutsch</a></p>

Helios は、チャット、コーディングエージェント、ノート、カレンダー、メール、市場情報を 1 つの Brain にまとめます。Brain はあなたの Mac の中にあります。Mac アプリでもスマートフォンでもターミナルでも、同じ会話の続きから始められます。

> 正本は英語版の [README](../../README.md) です。アプリの画面と以下の文書は現在英語です。

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/overview-still.webp"><img src="assets/overview.webp" width="100%" alt="Command center。オーブが話す間に、ジョブ、予定、市場が周囲で更新される"></picture>

<p align="center"><sub>このページの画面はすべて、内蔵のサンプルデータで動かした実際のアプリです。</sub></p>

## 始まる前に、今日が見える

朝にはブリーフィングが届いています。今日の予定、返信が必要なメール、連絡しようと思っていた人、夜の間にエージェントがしたことが並びます。Helios に読み上げてもらうこともできます。天気ページでタイムラインを動かすと、空がその時刻に変わります。

<table>
<tr>
<td width="50%"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.webp"><img src="assets/weather.webp" width="100%" alt="天気ページ。タイムラインを動かすと太陽、雲、気温が変わる"></picture></td>
<td width="50%"><img src="assets/briefing.webp" width="100%" alt="朝のブリーフィング。1 日の流れ、連絡したい人、対応が必要なメール"></td>
</tr>
</table>

## エージェントの仕事ぶりを眺める

仕事の分野ごとにビルが建ちます。青い階ではエージェントが作業中で、オレンジの階ではあなたを待っています。夜にタスクを渡しておけば、朝にはレポートとパッチを確認できます。パッチを見るだけなら、手元のコードは変わりません。

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/city-still.webp"><img src="assets/city.webp" width="100%" alt="Agent city。5 つのビルの明かりで、どのエージェントが作業中か分かる"></picture>

## フォルダーを開いて、すぐ作り始める

プロジェクトチャットは実際のコードフォルダーで動きます。Claude、Codex、ローカルモデル、その他のコーディングツールを使えます。チェックポイント、Git レビュー、ターミナル、後続メッセージのキューがあり、対応するツールなら実行中に方向を変えることもできます。

<img src="assets/chat.webp" width="100%" alt="コードの変更と結果が表示されたプロジェクトチャット">

## モデル同士に議論させる

チャットで `/debate` と入力し、レビュアーを 2 つか 3 つ選びます。それぞれが下書きを書き、互いの下書きを読み、最も良いものを推します。Helios がそれらを統合し、最大 3 ラウンド行い、解決しなかった異論も示します。

```text
/debate gpt+claude 地域の菜園のための企画書を 1 ページで書いて。
```

## 机を離れても使える

Brain は Mac に置いたままです。スマートフォンは自分の Tailscale ネットワーク経由で接続し、パスキーでサインインします。Mac アプリにはメニューバーと浮かぶオーブがあり、ターミナルで `helios` と入力すると、今いるフォルダーでセッションが始まります。

<img src="assets/phones.webp" width="100%" alt="3 台のスマートフォンに表示した Helios。ブリーフィング、Command center、天気">

## 何が Mac の外に出るのかを把握する

Helios は、すべてのリクエストを実行前に次のルールで確認します。

<img src="assets/rules.ja.svg" width="100%" alt="非公開ノートはローカルモデルだけが扱い、メールは手元で要約し、送信にはパスキーが必要で、購入は常に拒否します。">

- **非公開ノートは手元に残ります。** お金、健康、人間関係など、ローカル指定のノートを読むのは Mac 上のモデルだけです。
- **承認するのはあなたです。** パスキーか Mac アプリでの確認が必要で、1 つの操作に 1 回だけ使え、10 分で失効します。
- **お金の情報は読み取り専用です。** 購入、送金、取引は、承認があっても拒否されます。
- **外部には公開されません。** Brain は `127.0.0.1` だけで待ち受け、Mac アプリとターミナルはあなただけが開けるソケットを使います。
- **秘密情報は `.env` に置きます。** このファイルは Git の対象外です。認証情報を追跡対象のファイル、Vault、ログ、コマンド引数に書かないでください。

## 全体の構成

<img src="assets/flow.ja.svg" width="100%" alt="スマートフォン、Mac アプリ、ターミナルが 1 つの Brain につながり、Brain がモデル、Vault、各サービスとやり取りします。">

| フォルダー | 役割 |
| --- | --- |
| [`brain/`](../../brain) | Brain。チャット、モデル、サインイン、権限、Vault、コネクター、ジョブ、エージェントのセッションを担当します。Node 24 と TypeScript で、ビルドは不要です。 |
| [`app/`](../../app) | デスクトップとスマートフォン共通の画面。素の JavaScript で書かれ、1 ページにまとめられます。 |
| [`desktop/`](../../desktop) | macOS 用の Electron アプリ。メニューバー、浮かぶオーブ、プロジェクト用ターミナルを備えます。 |
| [`cli/`](../../cli) | Ink で作られた `helios` ターミナルクライアント。 |
| [`ops/`](../../ops) | 自分で実行するセットアップ、バックアップ、launchd のスクリプト。 |

## 2 分で見て回る

サンプルデータでアプリを開きます。アカウントも Brain もキーも要りません。必要なものは macOS、Node.js 24、Python 3 です。

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

## 実際に動かす

Brain を起動し、別のターミナルで Mac アプリをビルドして開きます。コマンドは Homebrew の `node@24` を前提としています。

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

ノートは `~/Helios/Vault` に保存されます。場所は `HELIOS_VAULT` で変更できます。そのフォルダーが Git リポジトリやクラウド同期フォルダーの中にあると、Brain は起動しません。ローカルモデル、音声、外部サービスは任意で、それぞれ設定が必要です。スマートフォンからの接続、バックアップ、ログイン時の自動起動は [`ops/README.md`](../../ops/README.md) を参照してください。

## 変更を確認する

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

簡易チェックでは、型、アプリのビルド、Brain のテスト、ブラウザーの簡単な動作確認を行います。完全なチェックでは、Rust ツール、CLI、ブラウザー、Electron、運用、音声のテストも実行します。テストは一時データだけを使い、Vault や実際のアカウントには触れません。貢献する前に [`AGENTS.md`](../../AGENTS.md) を読んでください。

## もっと読む

- [`docs/guide.md`](../../docs/guide.md): 日々の使い方。アップロード、キュー、ショートカット、リモート Brain
- [`docs/cli.md`](../../docs/cli.md): ターミナルクライアントと権限ルール
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): 浮かぶオーブ、音声入力、画面コンテキスト
- [`desktop/README.md`](../../desktop/README.md): Mac アプリ
- [`ops/README.md`](../../ops/README.md): 運用、バックアップ、復元
- [`app/DESIGN.md`](../../app/DESIGN.md): 画面の見た目と動作の方針
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): アプリが Brain から受け取るデータ
- [`AGENTS.md`](../../AGENTS.md): 開発の進め方とセキュリティルール

Helios は 1 人の所有者のために作られた個人プロジェクトで、ホスティングサービスではありません。macOS のサービス、フォルダーの権限、認証情報、ネットワークに関わる手順は、自分で実行する必要があります。
