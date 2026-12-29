<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="24 小时里的 Helios 小城：太阳沿着桌面的时钟移动，日光扫过楼群，随后夜晚降临"></picture>

<h1 align="center">属于你的 AI 中枢，就运行在你的 Mac 上</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<b>简体中文</b> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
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
<a href="#do"><b>能做什么</b></a> &nbsp;
<a href="#try"><b>试一试</b></a> &nbsp;
<a href="#need"><b>需要什么</b></a> &nbsp;
<a href="#works"><b>支持的工具</b></a> &nbsp;
<a href="#privacy"><b>隐私</b></a> &nbsp;
<a href="#questions"><b>常见问题</b></a>
</p>

Helios 把聊天、编程智能体、笔记、日历、邮件和市场行情都接到同一个 Brain 上，而这个 Brain 就在你的 Mac 里。无论打开 Mac 应用、手机还是终端，你接上的都是同一段对话。 **[两分钟试一试](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="书桌上的小型 Mac，显示器和手机上运行着 Helios"></picture>

<p align="center"><sub>桌面场景由 AI 生成，屏幕上的应用是真实的，使用示例数据。</sub></p>

<a id="do"></a>

## 你可以交给它的事

| 你说 | 你得到 |
| --- | --- |
| “哪些邮件需要回复？” | 需要回复的两封、发件人，以及可以提议的时间 |
| “给我的长跑找个时间。” | 日历上的一个建议时间和理由，你批准后才会写入 |
| “给 Marcus 写条生日短信。” | 参考你笔记里关于 Marcus 的内容写成的草稿，发不发由你决定 |
| “今晚把失败的测试修好。” | 早上可以审查的报告和补丁 |
| “我这个月花了多少钱？” | 由你 Mac 上的模型回答，财务信息不会交给云端模型 |
| `/debate gpt+claude 评审这个方案。` | 模型辩论后的一份答案，并附上仍未解决的异议 |

下面是 Helios 里的一个星期二。每张图都是真实应用在示例数据上的样子，并会跟随你在 GitHub 上使用的浅色或深色主题。

> 以英文版 [README](../../README.md) 为准。应用界面和下列文档目前为英文。

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## 你还没起床，简报已经写好了

名叫 Herald 的智能体在 5:30 写好简报：今天的日程、需要回复的邮件、一直想联系的人，以及其他智能体昨晚做了什么。也可以让 Helios 读给你听。

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="晨间简报：当天时间线、四个日程和三位该联系的人"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## 把代码交出去

打开一个文件夹，项目聊天就会在里面工作，可以使用 Claude、Codex、本地模型或其他编程工具。它带有检查点、Git 审查、终端和后续消息队列。工具支持时，运行途中也能调整方向。

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="项目聊天：一个请求、它带来的代码改动和接下来的步骤"></picture>

### 也可以留在终端里

在任意文件夹运行 `helios`，连接的都是同一个 Brain。修改文件或运行命令之前，它会先问你。加上 `-p` 就能在脚本里使用。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Helios 终端客户端：修改文件和运行测试之前先询问，然后说明改了什么"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## 问问什么在等你

下一个日程还有八分钟，还有两件事在等你处理，所以 Command center 会先告诉你这些。按住 Ctrl 说话，或者直接打字。任务、日历、行情和联系人都围绕在光球四周。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Command center：点一下批准安装，再输入问题，得到关于两封邮件的回答"></picture>

### 只需点头一次

Herald 在周六农夫市集之前为 19 英里长跑找到了时间。打开建议，看看理由，然后批准。在你批准之前，日历不会有任何变化。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="日历：打开一个长跑建议，查看理由并批准"></picture>

### 别忘了朋友

Marcus 周五生日，你们已经五周没见了。点一下就能得到一份草稿，它还知道 Marcus 正在备战半程马拉松。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="总览页：点一下就为朋友写好生日短信草稿"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## 让模型互相辩论

在聊天里输入 `/debate`，选两到三个评审模型。每个模型先写一份草稿，再阅读其他草稿，并为最好的一份辩护。Helios 会把它们合并，并列出始终没有解决的异议。

<img src="assets/debate.zh-CN.svg" width="100%" alt="三个模型各自起草，互相批评最多三轮，最后得出一个答案。">

```text
/debate gpt+claude+gemini 为今天下午的招聘会写一段 30 秒的自我介绍。
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## 带着它出门

日历上有一次六英里的轻松跑。拖动天空下方的时间轴看看天气，然后出发。Brain 留在 Mac 上，手机通过你自己的 Tailscale 网络连接，并用通行密钥登录。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="天气页面：拖动时间轴，太阳、月亮、云和温度随之变化"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="三部手机上的 Helios：简报、Command center 和智能体的房间"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## 去睡吧，智能体来上夜班

每个工作领域都有一栋楼，每层楼都有一个团队。蓝色表示智能体正在工作，橙色表示它在等你。晚上把任务交出去，早上看报告。查看补丁不会改动你的代码。

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Helios HQ 内部：智能体在三层楼的办公桌之间走动，其中一个在等待批准"></picture>

## 同一个应用里还有

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="行情与实时图表"></picture><br>行情与实时图表</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="智能体汇报工作的频道"></picture><br>智能体汇报工作的频道</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="所有正在运行或等待的任务"></picture><br>所有正在运行或等待的任务</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="求职申请与截止日期"></picture><br>求职申请与截止日期</td></tr>
</table>

<a id="privacy"></a>

## 清楚什么会离开你的 Mac

每个请求在执行之前，Helios 都会按这些规则检查。

<img src="assets/rules.zh-CN.svg" width="100%" alt="私密笔记只交给本地模型，邮件先在本地摘要，发送需要通行密钥，购买一律拒绝。">

- **私密笔记留在本地。** 标记为本地的笔记，例如财务、健康和人际关系，只由你 Mac 上的模型读取。
- **批准权在你手里。** 批准需要通行密钥或 Mac 应用中的确认，只针对一个操作，只能用一次，10 分钟后失效。
- **财务数据只读。** 购买、转账和交易一律拒绝，即使有批准也不行。
- **不对公网开放。** Brain 只绑定 `127.0.0.1`，Mac 应用和终端使用只有你能打开的套接字。
- **密钥只放在 `.env`。** Git 会忽略这个文件。不要把凭据写进受版本控制的文件、知识库、日志或命令参数。

## 整体结构

<img src="assets/flow.zh-CN.svg" width="100%" alt="手机、Mac 应用和终端连接同一个 Brain，由它连接模型、知识库和各项服务。">

| 文件夹 | 作用 |
| --- | --- |
| [`brain/`](../../brain) | Brain：聊天、模型、登录、权限、知识库、连接器、任务和智能体会话。使用 Node 24 和 TypeScript，无需构建。 |
| [`app/`](../../app) | 桌面和手机共用的界面，用原生 JavaScript 编写，组装成单个页面。 |
| [`desktop/`](../../desktop) | macOS 的 Electron 应用，包含菜单栏、悬浮光球和项目终端。 |
| [`cli/`](../../cli) | `helios` 终端客户端，基于 Ink。 |
| [`ops/`](../../ops) | 由你自己运行的安装、备份和 launchd 脚本。 |

<a id="try"></a>

## 两分钟先逛一圈

下面的命令会用示例数据打开应用，不需要账号、Brain 或密钥。你需要 macOS、Node.js 24 和 Python 3。

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

打开后，按 `⌘K` 搜索，打开 **Agents** 逛逛智能体之城，在 **Settings** 里更换外观。

## 正式运行

先启动 Brain，再在另一个终端窗口中构建并打开 Mac 应用。这些命令默认使用 Homebrew 安装的 `node@24`。

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

要使用 `helios` 命令，请在克隆的文件夹里运行下面这行。`~/.local/bin` 需要在 `PATH` 中。

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

笔记默认保存在 `~/Helios/Vault`，可以用 `HELIOS_VAULT` 更改。如果该文件夹位于 Git 仓库或云同步文件夹中，Brain 会拒绝启动。本地模型、语音和外部服务都是可选的，需要分别设置。手机访问、备份和登录时自动启动请参阅 [`ops/README.md`](../../ops/README.md)。

<a id="need"></a>

## 用到什么再装什么

不必一次全部配置好。除非另有说明，每一行都不依赖下面的内容。

| 你添加 | 你得到 |
| --- | --- |
| 什么都不加 | 使用示例数据的完整应用 |
| 已登录的 `claude` 或 `codex` 命令 | 聊天、项目聊天、`/debate` 和终端客户端 |
| `llama-server` 和一个本地模型 | 私密笔记、晨间简报、邮件摘要，以及离线时的回答 |
| Google 登录 | 日历和文档。邮件还需要本地模型 |
| Tailscale | 手机上的 Helios，支持通行密钥和提醒 |
| Whisper 和 Kokoro，或 Voicebox | 语音输入和语音回复，全部在你的 Mac 上处理 |

<a id="works"></a>

## 配合你已经在用的工具

| 用途 | 支持 |
| --- | --- |
| 聊天 | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| 编程 | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| 代码审查 | GitHub, GitLab, Bitbucket |
| 日常 | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| 健康 | Apple Health, Strava, Garmin |
| 财务与项目 | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| 语音 | Whisper, Kokoro, Voicebox |

除 Google 日历和 Gmail 外，已连接的服务都是只读的。只有在你编辑或批准时，Helios 才会写入这两项。

<a id="questions"></a>

## 常见问题

<details>
<summary><b>需要付费吗？</b></summary>

Helios 本身没有订阅费。它通过官方命令行工具使用你已有的 Claude 和 ChatGPT 套餐，也可以使用 Mac 上的模型，或 Groq、Gemini 和 OpenRouter 的免费额度。它从不索要 Anthropic 或 OpenAI 的 API 密钥。

</details>

<details>
<summary><b>需要什么样的 Mac？</b></summary>

使用云端模型时，能运行 macOS 和 Node.js 24 即可。本地模型需要与其大小相当的内存：默认模型的下载大小为 111 GB，你也可以在应用里从 Hugging Face 选择更小的 GGUF 模型。

</details>

<details>
<summary><b>达到套餐上限会怎样？</b></summary>

选择 **Auto** 时，Helios 会改用本地模型；如果没有加载本地模型，则改用免费服务。如果你指定了 Claude 或 Codex，它会等到额度重置。

</details>

<details>
<summary><b>可以离线使用吗？</b></summary>

可以，只要加载了本地模型。聊天、笔记和搜索照常工作，各项服务会在恢复联网后同步。

</details>

<details>
<summary><b>智能体会不经询问就改我的文件吗？</b></summary>

项目默认在修改文件和运行命令之前先询问，你可以为每个项目调整。在你用 `ops/grant-folder.sh` 授权的文件夹里，Cursor、OpenCode、Hermes 和 Antigravity 无需询问即可工作。

</details>

<details>
<summary><b>支持 Windows 或 Linux 吗？</b></summary>

不支持。Brain 依赖 macOS 沙盒。不过你可以在 Tailscale 网络中的其他设备上用浏览器打开 Helios。

</details>

<details>
<summary><b>Brain 启动不了，该检查什么？</b></summary>

确认 `node --version` 显示 24，并且知识库不在 Git 仓库或同步文件夹里。终端会显示具体原因。启动后，`curl -s 127.0.0.1:4100/api/health` 会有响应。

</details>

## 检查你的改动

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

快速检查包括类型、应用构建、Brain 测试和浏览器冒烟测试。完整检查还包括 Rust 工具、CLI、浏览器、Electron、运维和语音测试。测试只使用临时数据，不会碰你的知识库或真实账号。贡献代码前请先阅读 [`AGENTS.md`](../../AGENTS.md)。

## 更多文档

- [`docs/guide.md`](../../docs/guide.md): 日常使用：上传、队列、快捷键、远程 Brain
- [`docs/cli.md`](../../docs/cli.md): 终端客户端及其权限规则
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): 悬浮光球、听写和屏幕上下文
- [`desktop/README.md`](../../desktop/README.md): Mac 应用
- [`ops/README.md`](../../ops/README.md): 运行、备份与恢复
- [`app/DESIGN.md`](../../app/DESIGN.md): 界面的外观与行为
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): 应用需要 Brain 提供的数据
- [`AGENTS.md`](../../AGENTS.md): 开发流程与安全规则

Helios 是为单个所有者打造的个人项目，不是托管服务。涉及 macOS 服务、文件夹权限、凭据或网络的步骤，都由你亲自执行。
