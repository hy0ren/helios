<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.webp"><img src="assets/hero.webp" width="100%" alt="El orbe de Helios gira sobre una pequeña ciudad de edificios de agentes"></picture>

<h1 align="center">Tu propio centro de IA, en tu propio Mac</h1>

<p align="center"><a href="../../README.md">English</a> &nbsp; <a href="README.zh-CN.md">简体中文</a> &nbsp; <a href="README.ja.md">日本語</a> &nbsp; <a href="README.ko.md">한국어</a> &nbsp; <b>Español</b> &nbsp; <a href="README.fr.md">Français</a> &nbsp; <a href="README.de.md">Deutsch</a></p>

Helios reúne tus chats, agentes de programación, notas, calendario, correo y mercados en un solo Brain que vive en tu Mac. Ábrelo en la app de Mac, en el teléfono o en la terminal y sigues la misma conversación.

> La versión de referencia es el [README](../../README.md) en inglés. La app y los documentos siguientes están en inglés por ahora.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/overview-still.webp"><img src="assets/overview.webp" width="100%" alt="Command center: el orbe habla mientras se actualizan las tareas, el calendario y los mercados"></picture>

<p align="center"><sub>Todas las pantallas de esta página son de la app real, con los datos de ejemplo que trae incluidos.</sub></p>

## Mira tu día antes de que empiece

Por la mañana te espera un informe con tus eventos, el correo que necesita respuesta, las personas a las que querías llamar y lo que hicieron los agentes durante la noche. Puedes pedirle a Helios que te lo lea. En la página del tiempo, arrastra la línea temporal y el cielo cambia a esa hora.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.webp"><img src="assets/weather.webp" width="100%" alt="La página del tiempo: al arrastrar la línea temporal cambian el sol, las nubes y la temperatura"></picture></td>
<td width="50%"><img src="assets/briefing.webp" width="100%" alt="El informe de la mañana: el día en una línea, personas por contactar y correos pendientes"></td>
</tr>
</table>

## Mira trabajar a tus agentes

Cada área de trabajo tiene un edificio. Una planta azul es un agente trabajando y una naranja te está esperando. Deja una tarea para la noche y por la mañana lee el informe y revisa el parche. Ver un parche no cambia tu código.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/city-still.webp"><img src="assets/city.webp" width="100%" alt="Agent city: cinco edificios cuyas plantas iluminadas muestran qué agentes trabajan"></picture>

## Abre una carpeta y ponte a construir

Un chat de proyecto trabaja en una carpeta de código real con Claude, Codex, un modelo local y otras herramientas de programación. Tienes puntos de control, revisión de Git, una terminal y mensajes en cola. Con las herramientas que lo admiten, también puedes corregir el rumbo mientras trabaja.

<img src="assets/chat.webp" width="100%" alt="Un chat de proyecto con un cambio de código y su resultado">

## Haz que los modelos discutan

Escribe `/debate` en un chat y elige dos o tres revisores. Cada uno escribe un borrador, lee los demás y defiende el mejor. Helios los combina, hace hasta tres rondas y te muestra las objeciones que quedaron sin resolver.

```text
/debate gpt+claude Escribe un resumen de una página para un huerto vecinal.
```

## Aléjate del escritorio

El Brain se queda en el Mac. El teléfono llega a él por tu propia red de Tailscale y entra con una passkey. La app de Mac añade una barra de menús y un orbe flotante, y `helios` en la terminal abre una sesión en la carpeta donde estás.

<img src="assets/phones.webp" width="100%" alt="Helios en tres teléfonos: informe, Command center y tiempo">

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

## Date una vuelta en dos minutos

Esto abre la app con datos de ejemplo. No necesita cuenta, Brain ni claves. Hacen falta macOS, Node.js 24 y Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

## Úsalo de verdad

Inicia el Brain y, en otra terminal, compila y abre la app de Mac. Los comandos esperan el `node@24` de Homebrew.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Tus notas viven en `~/Helios/Vault`, salvo que definas `HELIOS_VAULT`. El Brain no arranca si esa carpeta está dentro de un repositorio de Git o de una carpeta sincronizada con la nube. Los modelos locales, la voz y los servicios conectados son opcionales y cada uno necesita su configuración. Para el acceso desde el teléfono, las copias de seguridad y el inicio automático, sigue [`ops/README.md`](../../ops/README.md).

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
