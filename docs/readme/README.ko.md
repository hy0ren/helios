<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="24시간 동안의 Helios 도시: 해가 테이블 시계를 따라 돌고, 햇빛이 건물을 가로지른 뒤 밤이 옴"></picture>

<h1 align="center">내 Mac에서 돌아가는 나만의 AI 허브</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
<b>한국어</b> &nbsp;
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
<a href="#do"><b>할 수 있는 일</b></a> &nbsp;
<a href="#try"><b>체험하기</b></a> &nbsp;
<a href="#need"><b>필요한 것</b></a> &nbsp;
<a href="#works"><b>지원 서비스</b></a> &nbsp;
<a href="#privacy"><b>개인정보</b></a> &nbsp;
<a href="#questions"><b>질문</b></a>
</p>

Helios는 채팅, 코딩 에이전트, 노트, 캘린더, 이메일, 시장 정보를 하나의 Brain으로 연결합니다. 이 Brain은 내 Mac 안에 있습니다. Mac 앱, 휴대폰, 터미널 어디에서 열어도 같은 대화를 이어 갈 수 있습니다. **[2분 만에 써 보기](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="작은 Mac이 놓인 책상. 모니터와 휴대폰에 Helios가 떠 있음"></picture>

<p align="center"><sub>책상 장면은 AI로 만든 이미지입니다. 화면 속 앱은 샘플 데이터로 실행한 실제 앱입니다.</sub></p>

<a id="do"></a>

## 맡길 수 있는 일

| 이렇게 말하면 | 이렇게 돌아옵니다 |
| --- | --- |
| “답장이 필요한 이메일이 뭐야?” | 답장이 필요한 두 통과 보낸 사람, 제안할 만한 시간 |
| “장거리 달리기 시간을 찾아 줘.” | 캘린더에 표시된 제안 시간과 이유. 승인하면 등록됩니다 |
| “Marcus에게 보낼 생일 문자를 써 줘.” | 노트에 있는 Marcus 이야기를 살린 초안. 보낼지는 직접 정합니다 |
| “실패하는 테스트를 오늘 밤에 고쳐 줘.” | 아침에 검토할 보고서와 패치 |
| “이번 달에 얼마 썼어?” | Mac에 있는 모델의 답변. 금융 정보는 클라우드 모델로 가지 않습니다 |
| `/debate gpt+claude 이 계획을 검토해 줘.` | 모델들이 토론한 답변 하나와 남은 이견 |

Helios와 함께하는 어느 화요일입니다. 모든 그림은 샘플 데이터로 실행한 실제 앱이며, GitHub에서 쓰는 밝은 테마나 어두운 테마에 맞춰 표시됩니다.

> 기준 문서는 영어 [README](../../README.md)입니다. 앱 화면과 아래 문서는 현재 영어로 제공됩니다.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## 일어나기 전에 브리핑이 준비됩니다

에이전트 Herald가 5:30에 작성합니다. 오늘 일정, 답장이 필요한 이메일, 연락하려던 사람, 밤사이 다른 에이전트가 한 일이 담깁니다. Helios에게 읽어 달라고 할 수도 있습니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="아침 브리핑: 하루 일정과 연락할 사람 세 명"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## 코드를 맡깁니다

폴더를 열면 프로젝트 채팅이 그 안에서 작동합니다. Claude, Codex, 로컬 모델, 그 밖의 코딩 도구를 쓸 수 있습니다. 체크포인트, Git 리뷰, 터미널, 후속 메시지 대기열이 있고, 지원하는 도구에서는 실행 중에도 방향을 바꿀 수 있습니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="프로젝트 채팅: 요청, 그에 따른 코드 변경, 다음 단계"></picture>

### 터미널에서도 그대로

어느 폴더에서든 `helios`를 실행하면 같은 Brain에 연결됩니다. 파일을 고치거나 명령을 실행하기 전에 먼저 묻습니다. `-p`를 붙이면 스크립트에서도 쓸 수 있습니다.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Helios 터미널 클라이언트: 파일 수정과 테스트 실행 전에 묻고, 무엇이 바뀌었는지 알려 줌"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## 지금 필요한 일을 물어봅니다

다음 일정까지 8분, 나를 기다리는 일이 두 가지입니다. Command center는 그것부터 알려 줍니다. Ctrl을 누른 채 말하거나 글로 입력하세요. 작업, 캘린더, 시장, 사람 정보가 오브를 둘러쌉니다.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Command center: 클릭 한 번으로 설치를 승인하고, 질문을 입력해 이메일 두 통에 대한 답을 받음"></picture>

### 승인은 한 번만

Herald가 토요일 파머스 마켓 전에 19마일을 달릴 시간을 찾았습니다. 제안을 열어 이유를 읽고 승인하세요. 그 전에는 캘린더가 바뀌지 않습니다.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="캘린더: 장거리 달리기 제안을 열어 이유를 보고 승인함"></picture>

### 사람을 챙깁니다

Marcus의 생일은 금요일이고, 못 본 지 5주가 됐습니다. 한 번 클릭하면 하프 마라톤 훈련 이야기까지 담은 초안이 나옵니다.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="개요 화면: 클릭 한 번으로 친구에게 보낼 생일 문자 초안을 만듦"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## 모델끼리 토론하게 합니다

채팅에서 `/debate`를 입력하고 검토할 모델을 두세 개 고르세요. 각 모델이 초안을 쓰고, 서로의 초안을 읽은 뒤, 가장 좋은 것을 주장합니다. Helios가 이를 합치고, 끝내 풀리지 않은 이견도 보여 줍니다.

<img src="assets/debate.ko.svg" width="100%" alt="세 모델이 따로 초안을 쓰고, 최대 세 라운드 동안 서로 비평한 뒤 하나의 답을 냅니다.">

```text
/debate gpt+claude+gemini 오늘 오후 채용 박람회에서 쓸 30초 자기소개를 써 줘.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## 들고 나갑니다

캘린더에 가벼운 6마일 달리기가 있습니다. 하늘 아래 타임라인을 끌어 날씨를 확인하고 출발하세요. Brain은 Mac에 남고, 휴대폰은 내 Tailscale 네트워크와 패스키로 연결됩니다.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="날씨 페이지: 타임라인을 끌면 해와 달, 구름, 기온이 바뀜"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="휴대폰 세 대에 표시된 Helios: 브리핑, Command center, 에이전트의 방"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## 이제 주무세요. 야간 근무는 에이전트가 합니다

업무 영역마다 건물이 있고, 층마다 팀이 있습니다. 파란색은 일하는 중, 주황색은 나를 기다리는 중입니다. 밤에 작업을 맡기고 아침에 보고서를 읽으세요. 패치를 보기만 해서는 코드가 바뀌지 않습니다.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Helios HQ 내부: 세 개 층에서 에이전트가 책상 사이를 걷고, 하나는 승인을 기다림"></picture>

## 같은 앱에서 더

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="시장과 실시간 차트"></picture><br>시장과 실시간 차트</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="에이전트가 작업을 알리는 채널"></picture><br>에이전트가 작업을 알리는 채널</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="실행 중이거나 대기 중인 모든 작업"></picture><br>실행 중이거나 대기 중인 모든 작업</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="지원 현황과 마감일"></picture><br>지원 현황과 마감일</td></tr>
</table>

<a id="privacy"></a>

## 무엇이 Mac 밖으로 나가는지 압니다

Helios는 모든 요청을 실행하기 전에 다음 규칙으로 확인합니다.

<img src="assets/rules.ko.svg" width="100%" alt="비공개 노트는 로컬 모델만 다루고, 이메일은 로컬에서 요약하며, 전송에는 패스키가 필요하고, 구매는 항상 거부합니다.">

- **비공개 노트는 로컬에 남습니다.** 돈, 건강, 사람처럼 로컬로 표시된 노트는 내 Mac의 모델만 읽습니다.
- **승인은 내가 합니다.** 패스키나 Mac 앱의 확인이 필요하고, 한 가지 작업에 한 번만 쓸 수 있으며, 10분 뒤 만료됩니다.
- **금융 정보는 읽기 전용입니다.** 구매, 이체, 거래는 승인이 있어도 거부됩니다.
- **외부에 공개되지 않습니다.** Brain은 `127.0.0.1`에만 바인딩되고, Mac 앱과 터미널은 나만 열 수 있는 소켓을 사용합니다.
- **비밀 값은 `.env`에 둡니다.** Git은 이 파일을 무시합니다. 인증 정보를 추적되는 파일, 볼트, 로그, 명령 인수에 넣지 마세요.

## 전체 구조

<img src="assets/flow.ko.svg" width="100%" alt="휴대폰, Mac 앱, 터미널이 하나의 Brain에 연결되고, Brain이 모델과 볼트, 서비스와 통신합니다.">

| 폴더 | 역할 |
| --- | --- |
| [`brain/`](../../brain) | Brain. 채팅, 모델, 로그인, 권한, 볼트, 커넥터, 작업, 에이전트 세션을 맡습니다. Node 24와 TypeScript를 쓰며 빌드 단계가 없습니다. |
| [`app/`](../../app) | 데스크톱과 휴대폰이 함께 쓰는 화면. 순수 JavaScript로 작성하고 한 페이지로 조립합니다. |
| [`desktop/`](../../desktop) | macOS용 Electron 앱. 메뉴 막대, 떠 있는 오브, 프로젝트 터미널이 있습니다. |
| [`cli/`](../../cli) | Ink로 만든 `helios` 터미널 클라이언트. |
| [`ops/`](../../ops) | 직접 실행하는 설치, 백업, launchd 스크립트. |

<a id="try"></a>

## 2분 만에 둘러보기

샘플 데이터로 앱을 엽니다. 계정도, Brain도, 키도 필요 없습니다. macOS, Node.js 24, Python 3가 필요합니다.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

앱이 열리면 `⌘K`로 검색하고, **Agents**에서 도시를 둘러보고, **Settings**에서 모양을 바꿔 보세요.

## 실제로 실행하기

먼저 Brain을 시작한 다음, 다른 터미널에서 Mac 앱을 빌드하고 엽니다. 명령은 Homebrew의 `node@24`를 기준으로 합니다.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

`helios` 명령을 쓰려면 복제한 폴더에서 다음을 실행하세요. `~/.local/bin`이 `PATH`에 있어야 합니다.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

노트는 `~/Helios/Vault`에 저장되며 `HELIOS_VAULT`로 바꿀 수 있습니다. 그 폴더가 Git 저장소나 클라우드 동기화 폴더 안에 있으면 Brain이 시작되지 않습니다. 로컬 모델, 음성, 외부 서비스는 선택 사항이며 각각 설정해야 합니다. 휴대폰 접속, 백업, 로그인 시 자동 시작은 [`ops/README.md`](../../ops/README.md)를 참고하세요.

<a id="need"></a>

## 필요한 것만 추가하세요

한 번에 모두 설정할 필요는 없습니다. 따로 적혀 있지 않으면 각 줄은 아래 줄 없이도 작동합니다.

| 추가하는 것 | 쓸 수 있는 것 |
| --- | --- |
| 없음 | 샘플 데이터로 실행되는 전체 앱 |
| 로그인된 `claude` 또는 `codex` 명령 | 채팅, 프로젝트 채팅, `/debate`, 터미널 클라이언트 |
| `llama-server`와 로컬 모델 | 비공개 노트, 아침 브리핑, 이메일 요약, 오프라인 답변 |
| Google 로그인 | 캘린더와 문서. 이메일에는 로컬 모델도 필요합니다 |
| Tailscale | 휴대폰에서 쓰는 Helios. 패스키와 알림 지원 |
| Whisper와 Kokoro 또는 Voicebox | Mac에서 처리되는 받아쓰기와 음성 답변 |

<a id="works"></a>

## 이미 쓰는 도구와 함께

| 용도 | 지원 |
| --- | --- |
| 채팅 | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| 코딩 | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| 코드 리뷰 | GitHub, GitLab, Bitbucket |
| 일상 | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| 건강 | Apple Health, Strava, Garmin |
| 돈과 프로젝트 | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| 음성 | Whisper, Kokoro, Voicebox |

연결된 서비스는 읽기 전용입니다. Google 캘린더와 Gmail만 예외로, 직접 수정하거나 승인할 때 Helios가 기록합니다.

<a id="questions"></a>

## 질문

<details>
<summary><b>비용이 드나요?</b></summary>

Helios 자체에는 구독료가 없습니다. 이미 쓰고 있는 Claude와 ChatGPT 요금제를 공식 명령줄 도구로 사용하거나, Mac에 있는 모델 또는 Groq, Gemini, OpenRouter의 무료 한도를 사용합니다. Anthropic이나 OpenAI API 키는 요구하지 않습니다.

</details>

<details>
<summary><b>어떤 Mac이 필요한가요?</b></summary>

클라우드 모델만 쓴다면 macOS와 Node.js 24가 실행되는 Mac이면 됩니다. 로컬 모델에는 크기에 맞는 메모리가 필요합니다. 기본 모델은 다운로드가 111 GB이며, 앱에서 Hugging Face의 더 작은 GGUF 모델을 고를 수 있습니다.

</details>

<details>
<summary><b>요금제 한도에 도달하면 어떻게 되나요?</b></summary>

**Auto**에서는 로컬 모델로 넘어가고, 불러온 로컬 모델이 없으면 무료 제공자를 사용합니다. Claude나 Codex를 직접 골랐다면 한도가 초기화될 때까지 기다립니다.

</details>

<details>
<summary><b>오프라인에서도 되나요?</b></summary>

네, 로컬 모델을 불러왔다면 됩니다. 채팅, 노트, 검색은 계속 작동하고 서비스는 다시 온라인이 되면 동기화됩니다.

</details>

<details>
<summary><b>에이전트가 묻지 않고 파일을 바꿀 수 있나요?</b></summary>

프로젝트는 수정과 명령 전에 묻는 모드로 시작하며, 프로젝트마다 바꿀 수 있습니다. `ops/grant-folder.sh`로 허용한 폴더에서는 Cursor, OpenCode, Hermes, Antigravity가 묻지 않고 작업합니다.

</details>

<details>
<summary><b>Windows나 Linux에서 실행되나요?</b></summary>

아니요. Brain은 macOS 샌드박스를 사용합니다. 대신 Tailscale 네트워크에 있는 다른 기기의 브라우저에서 Helios를 열 수 있습니다.

</details>

<details>
<summary><b>Brain이 시작되지 않으면 무엇을 확인하나요?</b></summary>

`node --version`이 24인지, 볼트가 Git 저장소나 동기화 폴더 안에 있지 않은지 확인하세요. 이유는 터미널에 표시됩니다. 실행 중이면 `curl -s 127.0.0.1:4100/api/health`가 응답합니다.

</details>

## 변경 사항 확인하기

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

빠른 검사는 타입, 앱 빌드, Brain 테스트, 브라우저 스모크 테스트를 실행합니다. 전체 검사에는 Rust 도구, CLI, 브라우저, Electron, 운영, 음성 테스트가 추가됩니다. 테스트는 임시 데이터만 쓰며 볼트나 실제 계정은 건드리지 않습니다. 기여하기 전에 [`AGENTS.md`](../../AGENTS.md)를 읽어 주세요.

## 더 읽기

- [`docs/guide.md`](../../docs/guide.md): 일상적인 사용법: 업로드, 대기열, 단축키, 원격 Brain
- [`docs/cli.md`](../../docs/cli.md): 터미널 클라이언트와 권한 규칙
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): 떠 있는 오브, 받아쓰기, 화면 컨텍스트
- [`desktop/README.md`](../../desktop/README.md): Mac 앱
- [`ops/README.md`](../../ops/README.md): 실행, 백업, 복원
- [`app/DESIGN.md`](../../app/DESIGN.md): 인터페이스의 모양과 동작
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): 앱이 Brain에서 받는 데이터
- [`AGENTS.md`](../../AGENTS.md): 개발 방식과 보안 규칙

Helios는 한 명의 소유자를 위해 만든 개인 프로젝트이며 호스팅 서비스가 아닙니다. macOS 서비스, 폴더 권한, 인증 정보, 네트워크를 바꾸는 단계는 직접 실행해야 합니다.
