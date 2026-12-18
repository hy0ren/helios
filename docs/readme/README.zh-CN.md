<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.webp"><img src="assets/hero.webp" width="100%" alt="Helios 光球在一座由智能体大楼组成的小城上方旋转"></picture>

<h1 align="center">属于你的 AI 中枢，就运行在你的 Mac 上</h1>

<p align="center"><a href="../../README.md">English</a> &nbsp; <b>简体中文</b> &nbsp; <a href="README.ja.md">日本語</a> &nbsp; <a href="README.ko.md">한국어</a> &nbsp; <a href="README.es.md">Español</a> &nbsp; <a href="README.fr.md">Français</a> &nbsp; <a href="README.de.md">Deutsch</a></p>

Helios 把聊天、编程智能体、笔记、日历、邮件和市场行情都接到同一个 Brain 上，而这个 Brain 就在你的 Mac 里。无论打开 Mac 应用、手机还是终端，你接上的都是同一段对话。

> 以英文版 [README](../../README.md) 为准。应用界面和下列文档目前为英文。

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/overview-still.webp"><img src="assets/overview.webp" width="100%" alt="Command center：光球说话时，任务、日历和行情在四周更新"></picture>

<p align="center"><sub>本页的每个画面都来自真实应用，使用的是内置示例数据。</sub></p>

## 一天开始之前，先看清今天

每天早上都有一份简报在等你：当天的日程、需要回复的邮件、一直想联系的人，以及智能体昨晚做了什么。也可以让 Helios 读给你听。在天气页面拖动时间轴，天空会变成那个时刻的样子。

<table>
<tr>
<td width="50%"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.webp"><img src="assets/weather.webp" width="100%" alt="天气页面：拖动时间轴，太阳、云和温度随之变化"></picture></td>
<td width="50%"><img src="assets/briefing.webp" width="100%" alt="晨间简报：当天时间线、该联系的人和待处理的邮件"></td>
</tr>
</table>

## 看着智能体干活

每个工作领域都有一栋楼。蓝色楼层表示智能体正在工作，橙色楼层表示它在等你。晚上把任务交出去，早上看报告和补丁。查看补丁不会改动你的代码。

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/city-still.webp"><img src="assets/city.webp" width="100%" alt="Agent city：五栋大楼，亮灯的楼层表示正在工作的智能体"></picture>

## 打开文件夹，直接开工

项目聊天在真实的代码文件夹中进行，可以使用 Claude、Codex、本地模型和其他编程工具。它带有检查点、Git 审查、终端和后续消息队列，使用支持的工具时，运行途中也能调整方向。

<img src="assets/chat.webp" width="100%" alt="项目聊天中的一次代码改动及其结果">

## 让模型互相辩论

在聊天里输入 `/debate`，选两到三个评审模型。每个模型先写一份草稿，再阅读其他草稿，并为最好的一份辩护。Helios 会把它们合并，最多进行三轮，并列出始终没有解决的异议。

```text
/debate gpt+claude 为社区花园写一页项目简介。
```

## 离开书桌也能用

Brain 一直留在 Mac 上。手机通过你自己的 Tailscale 网络连接，并用通行密钥登录。Mac 应用提供菜单栏和悬浮光球，在终端输入 `helios`，就会在当前文件夹打开一个会话。

<img src="assets/phones.webp" width="100%" alt="三部手机上的 Helios：简报、Command center 和天气">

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

## 两分钟先逛一圈

下面的命令会用示例数据打开应用，不需要账号、Brain 或密钥。你需要 macOS、Node.js 24 和 Python 3。

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

## 正式运行

先启动 Brain，再在另一个终端窗口中构建并打开 Mac 应用。这些命令默认使用 Homebrew 安装的 `node@24`。

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

笔记默认保存在 `~/Helios/Vault`，可以用 `HELIOS_VAULT` 更改。如果该文件夹位于 Git 仓库或云同步文件夹中，Brain 会拒绝启动。本地模型、语音和外部服务都是可选的，需要分别设置。手机访问、备份和登录时自动启动请参阅 [`ops/README.md`](../../ops/README.md)。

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
