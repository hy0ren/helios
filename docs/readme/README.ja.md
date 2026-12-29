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

<p align="center">
<a href="#do"><b>できること</b></a> &nbsp;
<a href="#try"><b>試す</b></a> &nbsp;
<a href="#need"><b>必要なもの</b></a> &nbsp;
<a href="#works"><b>対応サービス</b></a> &nbsp;
<a href="#privacy"><b>プライバシー</b></a> &nbsp;
<a href="#questions"><b>よくある質問</b></a>
</p>

Helios は、チャット、コーディングエージェント、ノート、カレンダー、メール、市場情報を 1 つの Brain にまとめます。Brain はあなたの Mac の中にあります。Mac アプリでもスマートフォンでもターミナルでも、同じ会話の続きから始められます。 **[2 分で試す](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="机の上の小さな Mac。モニターとスマートフォンに Helios が表示されている"></picture>

<p align="center"><sub>机の風景は AI で生成したものです。画面のアプリは本物で、サンプルデータで動いています。</sub></p>

<a id="do"></a>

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

### ターミナルでも使える

どのフォルダでも `helios` を実行すれば、同じ Brain につながります。ファイルの編集やコマンドの実行前には確認を求めます。`-p` を付ければスクリプトでも使えます。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Helios のターミナルクライアント。編集とテスト実行の前に確認し、変更内容を報告する"></picture>

```sh
helios
git diff | helios -p "review this"
```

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

<a id="privacy"></a>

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

開いたら、`⌘K` で検索し、**Agents** で街をのぞき、**Settings** で見た目を変えてみてください。

## 実際に動かす

Brain を起動し、別のターミナルで Mac アプリをビルドして開きます。コマンドは Homebrew の `node@24` を前提としています。

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

`helios` コマンドを使うには、クローンしたフォルダで次を実行します。`~/.local/bin` が `PATH` に含まれている必要があります。

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

ノートは `~/Helios/Vault` に保存されます。場所は `HELIOS_VAULT` で変更できます。そのフォルダーが Git リポジトリやクラウド同期フォルダーの中にあると、Brain は起動しません。ローカルモデル、音声、外部サービスは任意で、それぞれ設定が必要です。スマートフォンからの接続、バックアップ、ログイン時の自動起動は [`ops/README.md`](../../ops/README.md) を参照してください。

<a id="need"></a>

## 必要なものだけ追加する

一度にすべて設定する必要はありません。特に記載がなければ、各行は下の行がなくても動きます。

| 追加するもの | 使えるもの |
| --- | --- |
| なし | サンプルデータで動くアプリ全体 |
| サインイン済みの `claude` または `codex` コマンド | チャット、プロジェクトチャット、`/debate`、ターミナルクライアント |
| `llama-server` とローカルモデル | 非公開ノート、朝のブリーフィング、メールの要約、オフラインでの回答 |
| Google でのサインイン | カレンダーとドキュメント。メールにはローカルモデルも必要です |
| Tailscale | スマートフォンで使える Helios。パスキーと通知に対応 |
| Whisper と Kokoro、または Voicebox | Mac 上で処理される音声入力と読み上げ |

<a id="works"></a>

## 使い慣れたツールと一緒に

| 用途 | 対応 |
| --- | --- |
| チャット | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| コーディング | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| コードレビュー | GitHub, GitLab, Bitbucket |
| 日常 | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| 健康 | Apple Health, Strava, Garmin |
| お金とプロジェクト | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| 音声 | Whisper, Kokoro, Voicebox |

接続したサービスは読み取り専用です。例外は Google カレンダーと Gmail で、あなたが編集または承認したときだけ書き込みます。

<a id="questions"></a>

## よくある質問

<details>
<summary><b>料金はかかりますか？</b></summary>

Helios 自体に料金はありません。すでに契約している Claude や ChatGPT のプランを公式のコマンドラインツール経由で使うか、Mac 上のモデル、または Groq、Gemini、OpenRouter の無料枠を使います。Anthropic や OpenAI の API キーを求めることはありません。

</details>

<details>
<summary><b>どんな Mac が必要ですか？</b></summary>

クラウドモデルなら、macOS と Node.js 24 が動く Mac で十分です。ローカルモデルにはサイズに見合うメモリが必要です。標準モデルのダウンロードは 111 GB ですが、アプリ内で Hugging Face からより小さな GGUF モデルを選べます。

</details>

<details>
<summary><b>プランの上限に達したら？</b></summary>

**Auto** ではローカルモデルに切り替わり、読み込まれていなければ無料のプロバイダーを使います。Claude や Codex を自分で選んだ場合は、上限がリセットされるまで待ちます。

</details>

<details>
<summary><b>オフラインで使えますか？</b></summary>

はい。ローカルモデルを読み込んであれば、チャット、ノート、検索はそのまま使えます。各サービスはオンラインに戻ると同期します。

</details>

<details>
<summary><b>エージェントが無断でファイルを変えることは？</b></summary>

プロジェクトは、編集とコマンドの前に確認するモードで始まり、プロジェクトごとに変更できます。`ops/grant-folder.sh` で許可したフォルダでは、Cursor、OpenCode、Hermes、Antigravity が確認なしで作業します。

</details>

<details>
<summary><b>Windows や Linux で動きますか？</b></summary>

いいえ。Brain は macOS のサンドボックスを使います。ただし、同じ Tailscale ネットワークの別の端末からブラウザで Helios を開けます。

</details>

<details>
<summary><b>Brain が起動しません。何を確認すればいいですか？</b></summary>

`node --version` が 24 であることと、Vault が Git リポジトリや同期フォルダの中にないことを確認してください。原因はターミナルに表示されます。起動していれば `curl -s 127.0.0.1:4100/api/health` に応答があります。

</details>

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
