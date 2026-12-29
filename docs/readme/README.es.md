<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="La ciudad de Helios durante 24 horas: el sol recorre el reloj de la mesa, la luz cruza los edificios y llega la noche"></picture>

<h1 align="center">Tu propio centro de IA, en tu propio Mac</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
<a href="README.ko.md">한국어</a> &nbsp;
<b>Español</b> &nbsp;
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
<a href="#do"><b>Qué hace</b></a> &nbsp;
<a href="#try"><b>Pruébalo</b></a> &nbsp;
<a href="#need"><b>Qué necesitas</b></a> &nbsp;
<a href="#works"><b>Compatible con</b></a> &nbsp;
<a href="#privacy"><b>Privacidad</b></a> &nbsp;
<a href="#questions"><b>Preguntas</b></a>
</p>

Helios reúne tus chats, agentes de programación, notas, calendario, correo y mercados en un solo Brain que vive en tu Mac. Ábrelo en la app de Mac, en el teléfono o en la terminal y sigues la misma conversación. **[Pruébalo en dos minutos](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="Un escritorio con un Mac pequeño que muestra Helios en un monitor y un teléfono"></picture>

<p align="center"><sub>El escritorio está generado con IA. La app de las pantallas es real, con datos de ejemplo.</sub></p>

<a id="do"></a>

## Lo que puedes delegar

| Tú dices | Lo que recibes |
| --- | --- |
| «¿Qué correos necesitan respuesta?» | Los dos que la necesitan, quién los envió y una hora que proponer |
| «Busca hueco para mi tirada larga.» | Una hora propuesta en tu calendario y el motivo. Se reserva cuando la apruebas |
| «Escribe un mensaje de cumpleaños para Marcus.» | Un borrador que usa lo que tus notas dicen de Marcus. Tú decides si se envía |
| «Arregla esta noche las pruebas que fallan.» | Un informe y un parche para revisar por la mañana |
| «¿Cuánto he gastado este mes?» | Una respuesta de un modelo en tu Mac. Tus finanzas no van a un modelo en la nube |
| `/debate gpt+claude Revisa este plan.` | Una respuesta debatida por los modelos, con las objeciones que queden |

Así es un martes con Helios. Cada imagen es la app real con sus datos de ejemplo, en el tema claro u oscuro que uses en GitHub.

> La versión de referencia es el [README](../../README.md) en inglés. La app y los documentos siguientes están en inglés por ahora.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## El informe está listo antes que tú

Herald, uno de los agentes, lo escribe a las 5:30: tus eventos, el correo que necesita respuesta, las personas a las que querías llamar y lo que hicieron los demás agentes durante la noche. Puedes pedirle a Helios que te lo lea.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="El informe de la mañana: el día en una línea, cuatro eventos y tres personas por contactar"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## Entrega el código

Abre una carpeta y un chat de proyecto trabaja dentro con Claude, Codex, un modelo local u otra herramienta de programación. Tienes puntos de control, revisión de Git, una terminal y mensajes en cola. Si la herramienta lo admite, puedes corregir el rumbo mientras trabaja.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="Un chat de proyecto: una petición, el cambio de código y lo que viene después"></picture>

### O quédate en la terminal

Ejecuta `helios` en cualquier carpeta y hablarás con el mismo Brain. Pregunta antes de editar un archivo o ejecutar un comando. Añade `-p` para usarlo en un script.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="El cliente de terminal de Helios: pregunta antes de editar un archivo y ejecutar las pruebas, y luego explica qué cambió"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## Pregunta qué te necesita

Tu próximo evento es en ocho minutos y hay dos cosas esperándote, así que el Command center empieza por ahí. Mantén pulsado Ctrl y habla, o escribe. Las tareas, el calendario, los mercados y las personas rodean el orbe.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="El Command center: un clic aprueba una instalación y una pregunta escrita recibe respuesta sobre dos correos"></picture>

### Di que sí una vez

Herald encontró hueco para las 19 millas del sábado antes del mercado. Abre la propuesta, lee el motivo y apruébala. Hasta entonces, nada toca tu calendario.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="El calendario: se abre, se explica y se aprueba una tirada larga propuesta"></picture>

### Cuida a tu gente

El cumpleaños de Marcus es el viernes y hace cinco semanas que no os veis. Con un clic tienes un borrador que ya sabe lo de su media maratón.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="El resumen: un clic redacta un mensaje de cumpleaños para un amigo"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## Haz que los modelos discutan

Escribe `/debate` en un chat y elige dos o tres revisores. Cada uno escribe un borrador, lee los demás y defiende el mejor. Helios los combina y te muestra las objeciones que quedaron sin resolver.

<img src="assets/debate.es.svg" width="100%" alt="Tres modelos escriben por separado, se critican hasta tres rondas y terminan con una sola respuesta.">

```text
/debate gpt+claude+gemini Escribe una presentación de 30 segundos para la feria de empleo de esta tarde.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## Llévatelo contigo

En el calendario hay seis millas suaves. Arrastra la línea temporal bajo el cielo para ver qué tiempo hará y sal. El Brain se queda en el Mac, y el teléfono llega a él por tu propia red de Tailscale con una passkey.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="La página del tiempo: al arrastrar la línea temporal cambian el sol, la luna, las nubes y la temperatura"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="Helios en tres teléfonos: el informe, el Command center y la sala de un agente"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## A dormir, los agentes tienen el turno de noche

Cada área de trabajo tiene un edificio y cada planta, un equipo. Azul es un agente trabajando y naranja es uno que te espera. Deja una tarea para la noche y lee el informe por la mañana. Mirar un parche nunca cambia tu código.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Dentro de Helios HQ: los agentes caminan entre escritorios en tres plantas y uno espera permiso"></picture>

## Más en la misma app

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="Mercados con gráficos en vivo"></picture><br>Mercados con gráficos en vivo</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="Canales donde los agentes publican su trabajo"></picture><br>Canales donde los agentes publican su trabajo</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="Todas las tareas, en marcha o en espera"></picture><br>Todas las tareas, en marcha o en espera</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="Candidaturas y fechas límite"></picture><br>Candidaturas y fechas límite</td></tr>
</table>

<a id="privacy"></a>

## Sabe qué sale de tu Mac

Helios comprueba cada petición con estas reglas antes de ejecutarla.

<img src="assets/rules.es.svg" width="100%" alt="Las notas privadas se quedan en modelos locales, el correo se resume en el Mac, enviar pide tu passkey y las compras se rechazan.">

- **Las notas privadas se quedan en casa.** Las notas marcadas como locales, como dinero, salud y personas, solo las leen los modelos de tu Mac.
- **Tú das el permiso.** Hace falta tu passkey o una confirmación en la app de Mac. Vale para una acción, una sola vez, y caduca a los 10 minutos.
- **El dinero es de solo lectura.** Las compras, transferencias y operaciones se rechazan, incluso con permiso.
- **Nada escucha en público.** El Brain solo usa `127.0.0.1`, y la app de Mac y la terminal usan un socket que solo tú puedes abrir.
- **Los secretos van en `.env`.** Git ignora ese archivo. No pongas credenciales en archivos versionados, la bóveda, los registros ni los argumentos de comandos.

## Cómo encaja todo

<img src="assets/flow.es.svg" width="100%" alt="El teléfono, la app de Mac y la terminal se conectan a un solo Brain, que habla con los modelos, la bóveda y los servicios.">

| Carpeta | Qué es |
| --- | --- |
| [`brain/`](../../brain) | El Brain: chat, modelos, acceso, permisos, bóveda, conectores, tareas y sesiones de agentes. Node 24 y TypeScript, sin compilación. |
| [`app/`](../../app) | La interfaz para escritorio y teléfono, en JavaScript puro, montada en una sola página. |
| [`desktop/`](../../desktop) | La app de Electron para macOS, con barra de menús, orbe flotante y terminal de proyecto. |
| [`cli/`](../../cli) | El cliente de terminal `helios`, hecho con Ink. |
| [`ops/`](../../ops) | Scripts de instalación, copias de seguridad y launchd que ejecutas tú. |

<a id="try"></a>

## Date una vuelta en dos minutos

Esto abre la app con datos de ejemplo. No necesita cuenta, Brain ni claves. Hacen falta macOS, Node.js 24 y Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Cuando se abra, pulsa `⌘K` para buscar, abre **Agents** para visitar la ciudad y cambia el aspecto en **Settings**.

## Úsalo de verdad

Inicia el Brain y, en otra terminal, compila y abre la app de Mac. Los comandos esperan el `node@24` de Homebrew.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Para tener el comando `helios`, ejecuta esto en la carpeta clonada. `~/.local/bin` debe estar en tu `PATH`.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

Tus notas viven en `~/Helios/Vault`, salvo que definas `HELIOS_VAULT`. El Brain no arranca si esa carpeta está dentro de un repositorio de Git o de una carpeta sincronizada con la nube. Los modelos locales, la voz y los servicios conectados son opcionales y cada uno necesita su configuración. Para el acceso desde el teléfono, las copias de seguridad y el inicio automático, sigue [`ops/README.md`](../../ops/README.md).

<a id="need"></a>

## Añade solo lo que necesites

No hace falta configurarlo todo de una vez. Cada fila funciona sin las de abajo, salvo que se indique lo contrario.

| Añades | Obtienes |
| --- | --- |
| Nada | Toda la app con datos de ejemplo |
| El comando `claude` o `codex`, con la sesión iniciada | Chat, chats de proyecto, `/debate` y el cliente de terminal |
| `llama-server` y un modelo local | Notas privadas, el informe matutino, resúmenes de correo y respuestas sin conexión |
| Tu cuenta de Google | Tu calendario y tus documentos. El correo también necesita el modelo local |
| Tailscale | Helios en el teléfono, con clave de acceso y avisos |
| Whisper y Kokoro, o Voicebox | Dictado y respuestas habladas, procesados en tu Mac |

<a id="works"></a>

## Funciona con lo que ya usas

| Para | Compatible con |
| --- | --- |
| Chat | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| Código | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Revisión de código | GitHub, GitLab, Bitbucket |
| Día a día | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Salud | Apple Health, Strava, Garmin |
| Dinero y proyectos | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Voz | Whisper, Kokoro, Voicebox |

Los servicios conectados son de solo lectura, excepto Google Calendar y Gmail. Helios escribe en ellos cuando editas o apruebas algo.

<a id="questions"></a>

## Preguntas

<details>
<summary><b>¿Tengo que pagar?</b></summary>

Helios no tiene suscripción propia. Usa los planes de Claude y ChatGPT que ya tienes mediante sus herramientas de línea de comandos, modelos en tu Mac o los niveles gratuitos de Groq, Gemini y OpenRouter. Nunca pide una clave de API de Anthropic ni de OpenAI.

</details>

<details>
<summary><b>¿Qué Mac necesito?</b></summary>

Con modelos en la nube, uno que ejecute macOS y Node.js 24. Un modelo local necesita memoria acorde a su tamaño: el predeterminado es una descarga de 111 GB, y puedes elegir en la app un modelo GGUF más pequeño de Hugging Face.

</details>

<details>
<summary><b>¿Qué pasa si llego al límite de mi plan?</b></summary>

En **Auto**, Helios pasa a tu modelo local, o a un proveedor gratuito si no hay ninguno cargado. Si elegiste Claude o Codex, espera a que se restablezca el límite.

</details>

<details>
<summary><b>¿Funciona sin conexión?</b></summary>

Sí, con un modelo local cargado. El chat, las notas y la búsqueda siguen funcionando, y los servicios se ponen al día cuando vuelves a tener conexión.

</details>

<details>
<summary><b>¿Puede un agente cambiar mis archivos sin preguntar?</b></summary>

Los proyectos empiezan en un modo que pregunta antes de editar o ejecutar comandos, y puedes cambiarlo en cada uno. En una carpeta que autorices con `ops/grant-folder.sh`, Cursor, OpenCode, Hermes y Antigravity trabajan sin preguntar.

</details>

<details>
<summary><b>¿Funciona en Windows o Linux?</b></summary>

No. El Brain depende del sandbox de macOS. Aun así, puedes abrir Helios en el navegador de otro dispositivo de tu red de Tailscale.

</details>

<details>
<summary><b>El Brain no arranca. ¿Qué reviso?</b></summary>

Comprueba que `node --version` indique 24 y que tu bóveda no esté dentro de un repositorio Git ni de una carpeta sincronizada. El motivo aparece en la terminal. Cuando está en marcha, `curl -s 127.0.0.1:4100/api/health` responde.

</details>

## Comprueba tus cambios

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

La comprobación rápida cubre los tipos, el montaje de la app, las pruebas del Brain y una prueba básica en el navegador. La completa añade las herramientas en Rust, la CLI, el navegador, Electron, operaciones y voz. Las pruebas usan datos temporales, nunca tu bóveda ni una cuenta real. Lee [`AGENTS.md`](../../AGENTS.md) antes de contribuir.

## Más documentación

- [`docs/guide.md`](../../docs/guide.md): El uso diario: archivos, colas, atajos y Brains remotos
- [`docs/cli.md`](../../docs/cli.md): El cliente de terminal y sus permisos
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): El orbe flotante, el dictado y el contexto de pantalla
- [`desktop/README.md`](../../desktop/README.md): La app de Mac
- [`ops/README.md`](../../ops/README.md): Ejecución, copias de seguridad y restauración
- [`app/DESIGN.md`](../../app/DESIGN.md): El aspecto y comportamiento de la interfaz
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): Los datos que la app espera del Brain
- [`AGENTS.md`](../../AGENTS.md): Flujo de desarrollo y reglas de seguridad

Helios es un proyecto personal hecho para una sola persona. No es un servicio alojado, y los pasos que tocan servicios de macOS, acceso a carpetas, credenciales o la red los ejecutas tú.
