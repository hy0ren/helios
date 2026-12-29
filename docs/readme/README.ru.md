<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="Город Helios за 24 часа: солнце обходит часы на столе, дневной свет проходит по зданиям, потом наступает ночь"></picture>

<h1 align="center">Ваш собственный центр ИИ на вашем собственном Mac</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
<a href="README.ko.md">한국어</a> &nbsp;
<a href="README.es.md">Español</a> &nbsp;
<a href="README.fr.md">Français</a> &nbsp;
<a href="README.de.md">Deutsch</a> &nbsp;
<a href="README.pt-BR.md">Português</a> &nbsp;
<a href="README.it.md">Italiano</a> &nbsp;
<b>Русский</b> &nbsp;
<a href="README.hi.md">हिन्दी</a> &nbsp;
<a href="README.ar.md">العربية</a> &nbsp;
<a href="README.tr.md">Türkçe</a> &nbsp;
<a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
<a href="#do"><b>Что умеет</b></a> &nbsp;
<a href="#try"><b>Попробовать</b></a> &nbsp;
<a href="#need"><b>Что нужно</b></a> &nbsp;
<a href="#works"><b>С чем работает</b></a> &nbsp;
<a href="#privacy"><b>Приватность</b></a> &nbsp;
<a href="#questions"><b>Вопросы</b></a>
</p>

Helios собирает чаты, агентов для кода, заметки, календарь, почту и рынки в одном Brain, который живёт на вашем Mac. Откройте его в приложении для Mac, на телефоне или в терминале и продолжите тот же разговор. **[Попробовать за две минуты](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="Стол с маленьким Mac: Helios открыт на мониторе и на телефоне"></picture>

<p align="center"><sub>Стол создан с помощью ИИ. Приложение на экранах настоящее, с примерами данных.</sub></p>

<a id="do"></a>

## Что можно поручить

| Вы говорите | Вы получаете |
| --- | --- |
| «На какие письма надо ответить?» | Два таких письма, их отправителей и время, которое можно предложить |
| «Найди время для длинной пробежки.» | Предложенное время в календаре и причину. Запись появится, когда вы её одобрите |
| «Напиши Marcus поздравление с днём рождения.» | Черновик с учётом ваших заметок о Marcus. Отправлять или нет, решаете вы |
| «Почини ночью упавшие тесты.» | Отчёт и патч, которые можно проверить утром |
| «Сколько я трачу в этом месяце?» | Ответ модели на вашем Mac. Финансы не уходят в облачную модель |
| `/debate gpt+claude Проверь этот план.` | Один ответ, о котором модели спорили, и оставшиеся возражения |

Вот один вторник с Helios. На каждой картинке настоящее приложение с примерами данных, в той светлой или тёмной теме, которую вы используете на GitHub.

> Основная версия: английский [README](../../README.md). Приложение и документы ниже пока только на английском.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## Сводка готова раньше вас

Её в 5:30 пишет Herald, один из агентов: ваши встречи, письма, которые ждут ответа, люди, которым вы собирались позвонить, и то, что другие агенты сделали за ночь. Helios может прочитать её вслух.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="Утренняя сводка: шкала дня, четыре события и три человека, с которыми стоит связаться"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## Отдайте код

Откройте папку, и чат проекта будет работать прямо в ней с Claude, Codex, локальной моделью или другим инструментом для кода. Есть контрольные точки, проверка Git, терминал и очередь сообщений. Если инструмент это умеет, курс можно поправить прямо по ходу работы.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="Чат проекта: просьба, изменение в коде и следующий шаг"></picture>

### Или оставайтесь в терминале

Запустите `helios` в любой папке, и вы подключитесь к тому же Brain. Он спрашивает, прежде чем изменить файл или выполнить команду. С ключом `-p` его можно использовать в скриптах.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="Терминальный клиент Helios: спрашивает перед правкой файла и запуском тестов, затем сообщает, что изменилось"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## Спросите, что вас ждёт

Следующая встреча через восемь минут, и два дела ждут вас, поэтому Command center начинает с них. Удерживайте Ctrl и говорите или просто печатайте. Задачи, календарь, рынки и люди расположены вокруг сферы.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="Command center: один клик разрешает установку, затем на вопрос приходит ответ о двух письмах"></picture>

### Достаточно одного «да»

Herald нашёл место для субботних 19 миль до поездки на фермерский рынок. Откройте предложение, прочитайте причину и одобрите. До этого в календаре ничего не изменится.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="Календарь: предложенную длинную пробежку открывают, читают причину и одобряют"></picture>

### Не теряйте людей

У Marcus в пятницу день рождения, а вы не виделись пять недель. Один клик, и готов черновик, в котором учтена подготовка к полумарафону.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="Обзор: один клик создаёт черновик поздравления для друга"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## Пусть модели поспорят

Введите `/debate` в чате и выберите двух или трёх рецензентов. Каждый пишет черновик, читает чужие и отстаивает лучший. Helios объединяет их и показывает возражения, которые так и не сняли.

<img src="assets/debate.ru.svg" width="100%" alt="Три модели пишут черновики отдельно, критикуют друг друга до трёх раундов и приходят к одному ответу.">

```text
/debate gpt+claude+gemini Напиши 30-секундную самопрезентацию для сегодняшней ярмарки вакансий.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## Возьмите с собой

В календаре лёгкая пробежка на шесть миль. Потяните шкалу времени под небом, проверьте погоду и бегите. Brain остаётся на Mac, а телефон подключается к нему через вашу сеть Tailscale с помощью passkey.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="Страница погоды: шкала времени двигает солнце, луну, облака и температуру"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="Helios на трёх телефонах: сводка, Command center и комната агента"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## Ложитесь спать, ночная смена за агентами

У каждой области работы есть здание, а на каждом этаже своя команда. Синий значит, что агент работает, оранжевый значит, что он ждёт вас. Отдайте задачу на ночь и прочитайте отчёт утром. Просмотр патча никогда не меняет ваш код.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Внутри Helios HQ: агенты ходят между столами на трёх этажах, один ждёт разрешения"></picture>

## Ещё в этом приложении

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="Рынки с живыми графиками"></picture><br>Рынки с живыми графиками</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="Каналы, где агенты пишут о своей работе"></picture><br>Каналы, где агенты пишут о своей работе</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="Все задачи: в работе и в ожидании"></picture><br>Все задачи: в работе и в ожидании</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="Отклики на вакансии и сроки"></picture><br>Отклики на вакансии и сроки</td></tr>
</table>

<a id="privacy"></a>

## Знайте, что покидает ваш Mac

Helios проверяет каждый запрос по этим правилам до его выполнения.

<img src="assets/rules.ru.svg" width="100%" alt="Личные заметки читают только локальные модели, почта кратко пересказывается на Mac, отправка требует passkey, покупки отклоняются.">

- **Личные заметки остаются дома.** Заметки с пометкой «локально», например о деньгах, здоровье и людях, читают только модели на вашем Mac.
- **Разрешаете вы.** Нужен ваш passkey или подтверждение в приложении для Mac. Разрешение действует для одного действия, один раз, и истекает через 10 минут.
- **Деньги только для чтения.** Покупки, переводы и сделки отклоняются, даже если вы их разрешили.
- **Наружу ничего не открыто.** Brain слушает только `127.0.0.1`, а приложение для Mac и терминал используют сокет, который можете открыть только вы.
- **Секреты хранятся в `.env`.** Git игнорирует этот файл. Не записывайте учётные данные в отслеживаемые файлы, хранилище, журналы или аргументы команд.

## Как всё устроено

<img src="assets/flow.ru.svg" width="100%" alt="Телефон, приложение для Mac и терминал подключаются к одному Brain, а он работает с моделями, хранилищем и сервисами.">

| Папка | Что это |
| --- | --- |
| [`brain/`](../../brain) | Brain: чат, модели, вход, права, хранилище, коннекторы, задачи и сеансы агентов. Node 24 и TypeScript, без сборки. |
| [`app/`](../../app) | Интерфейс для компьютера и телефона на чистом JavaScript, собранный в одну страницу. |
| [`desktop/`](../../desktop) | Приложение Electron для macOS со строкой меню, парящей сферой и терминалом проекта. |
| [`cli/`](../../cli) | Терминальный клиент `helios` на Ink. |
| [`ops/`](../../ops) | Скрипты установки, резервного копирования и launchd, которые вы запускаете сами. |

<a id="try"></a>

## Осмотритесь за две минуты

Эти команды откроют приложение с примерами данных. Учётная запись, Brain и ключи не нужны. Понадобятся macOS, Node.js 24 и Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Когда приложение откроется, нажмите `⌘K` для поиска, загляните в город в разделе **Agents** и смените оформление в **Settings**.

## Запустите по-настоящему

Запустите Brain, затем во втором терминале соберите и откройте приложение для Mac. Команды рассчитаны на `node@24` из Homebrew.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Чтобы появилась команда `helios`, выполните это в клонированной папке. Каталог `~/.local/bin` должен быть в `PATH`.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

Заметки лежат в `~/Helios/Vault`, если вы не задали `HELIOS_VAULT`. Brain не запустится, если эта папка находится внутри репозитория Git или папки, которая синхронизируется с облаком. Локальные модели, голос и подключённые сервисы необязательны и настраиваются отдельно. О доступе с телефона, резервных копиях и автозапуске читайте в [`ops/README.md`](../../ops/README.md).

<a id="need"></a>

## Добавляйте только нужное

Не обязательно настраивать всё сразу. Каждая строка работает без тех, что ниже, если не указано иное.

| Вы добавляете | Вы получаете |
| --- | --- |
| Ничего | Всё приложение с примерами данных |
| Команду `claude` или `codex` с выполненным входом | Чат, чаты проектов, `/debate` и терминальный клиент |
| `llama-server` и локальную модель | Личные заметки, утреннюю сводку, краткое содержание писем и ответы без интернета |
| Вход через Google | Календарь и документы. Для почты нужна ещё и локальная модель |
| Tailscale | Helios на телефоне с ключом доступа и уведомлениями |
| Whisper и Kokoro или Voicebox | Диктовку и голосовые ответы с обработкой на вашем Mac |

<a id="works"></a>

## Работает с тем, что у вас уже есть

| Для чего | С чем работает |
| --- | --- |
| Чат | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| Код | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Проверка кода | GitHub, GitLab, Bitbucket |
| Каждый день | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Здоровье | Apple Health, Strava, Garmin |
| Деньги и проекты | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Голос | Whisper, Kokoro, Voicebox |

Подключённые сервисы доступны только для чтения, кроме Google Календаря и Gmail. Туда Helios пишет, когда вы что-то изменили или одобрили.

<a id="questions"></a>

## Вопросы

<details>
<summary><b>Нужно ли платить?</b></summary>

У Helios нет своей подписки. Он использует ваши тарифы Claude и ChatGPT через их инструменты командной строки, модели на вашем Mac или бесплатные лимиты Groq, Gemini и OpenRouter. Ключи API Anthropic и OpenAI он никогда не просит.

</details>

<details>
<summary><b>Какой нужен Mac?</b></summary>

Для облачных моделей подойдёт любой с macOS и Node.js 24. Локальной модели нужна память под её размер: модель по умолчанию занимает 111 ГБ при загрузке, но в приложении можно выбрать модель GGUF поменьше с Hugging Face.

</details>

<details>
<summary><b>Что будет, когда закончится лимит тарифа?</b></summary>

В режиме **Auto** Helios перейдёт на локальную модель, а если она не загружена, к бесплатному провайдеру. Если вы сами выбрали Claude или Codex, он дождётся сброса лимита.

</details>

<details>
<summary><b>Работает ли он без интернета?</b></summary>

Да, если загружена локальная модель. Чат, заметки и поиск продолжают работать, а сервисы обновятся, когда появится сеть.

</details>

<details>
<summary><b>Может ли агент менять мои файлы без спроса?</b></summary>

Проекты начинают в режиме, где правки и команды требуют подтверждения. Его можно изменить для каждого проекта. В папке, которую вы открыли через `ops/grant-folder.sh`, Cursor, OpenCode, Hermes и Antigravity работают без вопросов.

</details>

<details>
<summary><b>Работает ли он в Windows или Linux?</b></summary>

Нет. Brain использует песочницу macOS. Но Helios можно открыть в браузере на другом устройстве в вашей сети Tailscale.

</details>

<details>
<summary><b>Brain не запускается. Что проверить?</b></summary>

Убедитесь, что `node --version` показывает 24, а хранилище не лежит в репозитории Git или синхронизируемой папке. Причина выводится в терминале. Когда Brain работает, `curl -s 127.0.0.1:4100/api/health` отвечает.

</details>

## Проверьте свои изменения

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

Быстрая проверка охватывает типы, сборку приложения, тесты Brain и короткий тест в браузере. Полная добавляет инструменты на Rust, CLI, браузер, Electron, эксплуатацию и голос. Тесты работают с временными данными и никогда не трогают ваше хранилище или настоящие учётные записи. Прежде чем вносить вклад, прочитайте [`AGENTS.md`](../../AGENTS.md).

## Читать дальше

- [`docs/guide.md`](../../docs/guide.md): Helios каждый день: файлы, очереди, сочетания клавиш, удалённые Brain
- [`docs/cli.md`](../../docs/cli.md): Терминальный клиент и его права
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): Парящая сфера, диктовка и контекст экрана
- [`desktop/README.md`](../../desktop/README.md): Приложение для Mac
- [`ops/README.md`](../../ops/README.md): Запуск, резервное копирование и восстановление
- [`app/DESIGN.md`](../../app/DESIGN.md): Внешний вид и поведение интерфейса
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): Данные, которые приложение ждёт от Brain
- [`AGENTS.md`](../../AGENTS.md): Процесс разработки и правила безопасности

Helios — личный проект для одного владельца. Это не облачный сервис, и шаги, которые затрагивают службы macOS, доступ к папкам, учётные данные или сеть, вы выполняете сами.
