<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.webp"><img src="assets/hero.webp" width="100%" alt="에이전트 건물이 모인 작은 도시 위에서 회전하는 Helios 오브"></picture>

<h1 align="center">내 Mac에서 돌아가는 나만의 AI 허브</h1>

<p align="center"><a href="../../README.md">English</a> &nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp; <a href="README.ja.md">日本語</a> &nbsp; <b>한국어</b> &nbsp; <a href="README.es.md">Español</a> &nbsp; <a href="README.fr.md">Français</a> &nbsp; <a href="README.de.md">Deutsch</a></p>

Helios는 채팅, 코딩 에이전트, 노트, 캘린더, 이메일, 시장 정보를 하나의 Brain으로 연결합니다. 이 Brain은 내 Mac 안에 있습니다. Mac 앱, 휴대폰, 터미널 어디에서 열어도 같은 대화를 이어 갈 수 있습니다.

> 기준 문서는 영어 [README](../../README.md)입니다. 앱 화면과 아래 문서는 현재 영어로 제공됩니다.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/overview-still.webp"><img src="assets/overview.webp" width="100%" alt="Command center: 오브가 말하는 동안 작업, 캘린더, 시장 정보가 주변에서 갱신됨"></picture>

<p align="center"><sub>이 페이지의 모든 화면은 내장 샘플 데이터로 실행한 실제 앱입니다.</sub></p>

## 하루가 시작되기 전에 오늘을 봅니다

아침이면 브리핑이 준비되어 있습니다. 오늘 일정, 답장이 필요한 이메일, 연락하려던 사람, 밤사이 에이전트가 한 일이 담깁니다. Helios에게 읽어 달라고 할 수도 있습니다. 날씨 페이지에서 타임라인을 끌면 하늘이 그 시각의 모습으로 바뀝니다.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.webp"><img src="assets/weather.webp" width="100%" alt="날씨 페이지: 타임라인을 끌면 해와 구름, 기온이 바뀜"></picture></td>
<td width="50%"><img src="assets/briefing.webp" width="100%" alt="아침 브리핑: 하루 일정, 연락할 사람, 처리할 이메일"></td>
</tr>
</table>

## 에이전트가 일하는 모습을 봅니다

업무 영역마다 건물이 하나씩 있습니다. 파란 층에서는 에이전트가 일하고 있고, 주황색 층에서는 나를 기다리고 있습니다. 밤에 작업을 맡기고 아침에 보고서와 패치를 확인하세요. 패치를 보기만 해서는 내 코드가 바뀌지 않습니다.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/city-still.webp"><img src="assets/city.webp" width="100%" alt="Agent city: 불 켜진 층으로 어떤 에이전트가 일하는지 보여 주는 건물 다섯 채"></picture>

## 폴더를 열고 바로 만듭니다

프로젝트 채팅은 실제 코드 폴더에서 Claude, Codex, 로컬 모델, 그 밖의 코딩 도구와 함께 작동합니다. 체크포인트, Git 리뷰, 터미널, 후속 메시지 대기열이 있고, 지원하는 도구에서는 실행 중에도 방향을 바꿀 수 있습니다.

<img src="assets/chat.webp" width="100%" alt="코드 변경과 결과가 보이는 프로젝트 채팅">

## 모델끼리 토론하게 합니다

채팅에서 `/debate`를 입력하고 검토할 모델을 두세 개 고르세요. 각 모델이 초안을 쓰고, 서로의 초안을 읽은 뒤, 가장 좋은 것을 주장합니다. Helios가 이를 합쳐 최대 세 라운드를 진행하고, 끝내 풀리지 않은 이견도 보여 줍니다.

```text
/debate gpt+claude 동네 텃밭 프로젝트 기획서를 한 페이지로 써 줘.
```

## 책상을 떠나도 됩니다

Brain은 Mac에 그대로 있습니다. 휴대폰은 내 Tailscale 네트워크로 연결하고 패스키로 로그인합니다. Mac 앱에는 메뉴 막대와 떠 있는 오브가 있고, 터미널에서 `helios`를 입력하면 현재 폴더에서 세션이 열립니다.

<img src="assets/phones.webp" width="100%" alt="휴대폰 세 대에 표시된 Helios: 브리핑, Command center, 날씨">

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

## 2분 만에 둘러보기

샘플 데이터로 앱을 엽니다. 계정도, Brain도, 키도 필요 없습니다. macOS, Node.js 24, Python 3가 필요합니다.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

## 실제로 실행하기

먼저 Brain을 시작한 다음, 다른 터미널에서 Mac 앱을 빌드하고 엽니다. 명령은 Homebrew의 `node@24`를 기준으로 합니다.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

노트는 `~/Helios/Vault`에 저장되며 `HELIOS_VAULT`로 바꿀 수 있습니다. 그 폴더가 Git 저장소나 클라우드 동기화 폴더 안에 있으면 Brain이 시작되지 않습니다. 로컬 모델, 음성, 외부 서비스는 선택 사항이며 각각 설정해야 합니다. 휴대폰 접속, 백업, 로그인 시 자동 시작은 [`ops/README.md`](../../ops/README.md)를 참고하세요.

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
