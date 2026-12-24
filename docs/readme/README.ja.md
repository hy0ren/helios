<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="24 時間の Helios の街。太陽が卓上の時計を回り、日の光がビルを横切り、やがて夜が来る"></picture>

<h1 align="center">自分の Mac で動く、自分だけの AI ハブ</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<b>日本語</b> &nbsp;
<a href="README.ko.md">한국어</a> &nbsp;
<a href="README.es.md">Español</a> &nbsp;
<a href="README.fr.md">Français</a> &nbsp;
<a href="README.de.md">Deutsch</a> &nbsp;
<a href="README.pt-BR.md">Português</a> &nbsp;
<a href="README.it.md">Italiano</a> &nbsp;
<a href="README.ru.md">Русский</a> &nbsp;
<a href="README.hi.md">हिन्दी</a> &nbsp;
<a href="README.ar.md">العربية</a> &nbsp;
<a href="README.tr.md">Türkçe</a> &nbsp;
<a href="README.vi.md">Tiếng Việt</a>
</p>

Helios は、チャット、コーディングエージェント、ノート、カレンダー、メール、市場情報を 1 つの Brain にまとめます。Brain はあなたの Mac の中にあります。Mac アプリでもスマートフォンでもターミナルでも、同じ会話の続きから始められます。 **[2 分で試す](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="机の上の小さな Mac。モニターとスマートフォンに Helios が表示されている"></picture>

<p align="center"><sub>机の風景は AI で生成したものです。画面のアプリは本物で、サンプルデータで動いています。</sub></p>

## 任せられること

| あなたの一言 | 返ってくるもの |
| --- | --- |
| 「返信が必要なメールは？」 | 必要な 2 通と差出人、提案できる日時 |
| 「ロング走の時間を見つけて」 | カレンダー上の候補とその理由。承認すると予定に入ります |
| 「Marcus に誕生日メッセージを書いて」 | ノートにある Marcus の情報を生かした下書き。送るかどうかはあなたが決めます |
| 「失敗しているテストを今夜直して」 | 朝に確認できるレポートとパッチ |
| 「今月いくら使った？」 | Mac 上のモデルによる回答。お金の情報はクラウドモデルに渡りません |
| `/debate gpt+claude この計画をレビューして。` | モデル同士が議論した 1 つの答えと、残った異論 |

Helios と過ごす、ある火曜日です。画像はすべてサンプルデータで動く実際のアプリで、GitHub で使っているライトまたはダークのテーマに合わせて表示されます。

> 正本は英語版の [README](../../README.md) です。アプリの画面と以下の文書は現在英語です。

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## 起きる前に、ブリーフィングができている

エージェントの Herald が 5:30 に書き上げます。今日の予定、返信が必要なメール、連絡しようと思っていた人、夜の間にほかのエージェントがしたこと。Helios に読み上げてもらうこともできます。

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="朝のブリーフィング。1 日の流れ、4 つの予定、連絡したい 3 人"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## コードを任せる

フォルダーを開くと、プロジェクトチャットがその中で動きます。Claude、Codex、ローカルモデル、その他のコーディングツールを使えます。チェックポイント、Git レビュー、ターミナル、後続メッセージのキューもあります。対応するツールなら、実行中に方向を変えることもできます。

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="プロジェクトチャット。依頼、それによるコードの変更、次の予定"></picture>

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## いま必要なことを聞く

次の予定まで 8 分、対応待ちが 2 件。Command center はまずそれを伝えます。Ctrl を押しながら話しかけるか、文字で入力してください。ジョブ、予定、市場、人の情報がオーブを囲みます。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Command center。ワンクリックでインストールを承認し、質問を入力すると 2 通のメールについて答えが返る"></picture>

### 承認は一度だけ

Herald が土曜のファーマーズマーケットの前に、19 マイル走の時間を見つけました。提案を開き、理由を読んで承認します。それまでカレンダーは変わりません。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="カレンダー。ロング走の提案を開き、理由を読んで承認する"></picture>

### 大切な人を忘れない

Marcus の誕生日は金曜日で、もう 5 週間会っていません。ワンクリックで、ハーフマラソンの練習のことも踏まえた下書きができます。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="概要ページ。ワンクリックで友人への誕生日メッセージの下書きができる"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## モデル同士に議論させる

チャットで `/debate` と入力し、レビュアーを 2 つか 3 つ選びます。それぞれが下書きを書き、互いの下書きを読み、最も良いものを推します。Helios がそれらを統合し、解決しなかった異論も示します。

<img src="assets/debate.ja.svg" width="100%" alt="3 つのモデルが別々に下書きし、最大 3 ラウンド批評し合って、1 つの答えにまとめます。">

```text
/debate gpt+claude+gemini 今日の午後の就職フェア向けに、30 秒の自己紹介を書いて。
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## そのまま出かける

予定には 6 マイルの軽いランがあります。空の下のタイムラインを動かして天気を確かめたら、出発です。Brain は Mac に残り、スマートフォンは自分の Tailscale ネットワーク経由で、パスキーを使って接続します。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="天気ページ。タイムラインを動かすと太陽、月、雲、気温が変わる"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="3 台のスマートフォンに表示した Helios。ブリーフィング、Command center、エージェントの部屋"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## おやすみなさい。夜勤はエージェントに

仕事の分野ごとにビルがあり、階ごとにチームがいます。青は作業中、オレンジはあなたを待っている印です。夜にタスクを渡し、朝にレポートを読みましょう。パッチを見るだけなら、コードは変わりません。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Helios HQ の中。3 つの階でエージェントが机の間を歩き、1 人が承認を待っている"></picture>

## 同じアプリでできること

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="市場とライブチャート"></picture><br>市場とライブチャート</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="エージェントが報告するチャンネル"></picture><br>エージェントが報告するチャンネル</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="実行中と待機中のすべてのジョブ"></picture><br>実行中と待機中のすべてのジョブ</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="応募と締め切り"></picture><br>応募と締め切り</td></tr>
</table>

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

<a id="try"></a>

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
