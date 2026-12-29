<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/hero-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/hero-still.light.webp"><img src="assets/hero.webp" width="100%" alt="A cidade do Helios em 24 horas: o sol dá a volta no relógio da mesa, a luz atravessa os prédios e a noite chega"></picture>

<h1 align="center">Sua própria central de IA, no seu próprio Mac</h1>

<p align="center">
<a href="../../README.md">English</a> &nbsp;
<a href="README.zh-CN.md">简体中文</a> &nbsp;
<a href="README.ja.md">日本語</a> &nbsp;
<a href="README.ko.md">한국어</a> &nbsp;
<a href="README.es.md">Español</a> &nbsp;
<a href="README.fr.md">Français</a> &nbsp;
<a href="README.de.md">Deutsch</a> &nbsp;
<b>Português</b> &nbsp;
<a href="README.it.md">Italiano</a> &nbsp;
<a href="README.ru.md">Русский</a> &nbsp;
<a href="README.hi.md">हिन्दी</a> &nbsp;
<a href="README.ar.md">العربية</a> &nbsp;
<a href="README.tr.md">Türkçe</a> &nbsp;
<a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
<a href="#do"><b>O que faz</b></a> &nbsp;
<a href="#try"><b>Experimente</b></a> &nbsp;
<a href="#need"><b>O que precisa</b></a> &nbsp;
<a href="#works"><b>Funciona com</b></a> &nbsp;
<a href="#privacy"><b>Privacidade</b></a> &nbsp;
<a href="#questions"><b>Perguntas</b></a>
</p>

O Helios reúne seus chats, agentes de código, notas, agenda, e-mail e mercados em um só Brain que vive no seu Mac. Abra no app para Mac, no celular ou no terminal e continue a mesma conversa. **[Experimente em dois minutos](#try)**

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/desk-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/desk-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/desk.dark.webp"><img src="assets/desk.light.webp" width="100%" alt="Uma mesa com um Mac pequeno mostrando o Helios em um monitor e um celular"></picture>

<p align="center"><sub>A mesa foi gerada por IA. O app nas telas é real, com dados de exemplo.</sub></p>

<a id="do"></a>

## O que você pode delegar

| Você diz | O que recebe |
| --- | --- |
| “Quais e-mails precisam de resposta?” | Os dois que precisam, quem enviou e um horário para oferecer |
| “Ache espaço para meu treino longo.” | Um horário proposto na agenda e o motivo. Ele é marcado quando você aprova |
| “Escreva uma mensagem de aniversário para Marcus.” | Um rascunho que usa o que suas notas dizem sobre Marcus. Você decide se envia |
| “Corrija hoje à noite os testes que falham.” | Um relatório e um patch para revisar de manhã |
| “Quanto gastei este mês?” | A resposta de um modelo no seu Mac. Suas finanças não vão para um modelo na nuvem |
| `/debate gpt+claude Revise este plano.` | Uma resposta debatida pelos modelos, com as objeções que restarem |

Esta é uma terça-feira com o Helios. Cada imagem é o app de verdade com seus dados de exemplo, no tema claro ou escuro que você usa no GitHub.

> A versão de referência é o [README](../../README.md) em inglês. O app e os documentos abaixo estão em inglês por enquanto.

<img src="assets/sun-0530.svg" width="100%" alt="05:30">

## O resumo fica pronto antes de você

Herald, um dos agentes, escreve às 5:30: seus eventos, o e-mail que precisa de resposta, as pessoas para quem você queria ligar e o que os outros agentes fizeram durante a noite. Peça ao Helios para ler em voz alta.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/briefing.dark.webp"><img src="assets/briefing.light.webp" width="100%" alt="O resumo da manhã: a linha do dia, quatro eventos e três pessoas para contatar"></picture>

<img src="assets/sun-0910.svg" width="100%" alt="09:10">

## Entregue o código

Abra uma pasta e um chat de projeto trabalha dentro dela com Claude, Codex, um modelo local ou outra ferramenta de código. Você tem pontos de controle, revisão de Git, um terminal e mensagens na fila. Quando a ferramenta permite, dá para corrigir o rumo durante a execução.

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/chat.dark.webp"><img src="assets/chat.light.webp" width="100%" alt="Um chat de projeto: um pedido, a mudança no código e o próximo passo"></picture>

### Ou fique no terminal

Execute `helios` em qualquer pasta e você fala com o mesmo Brain. Ele pergunta antes de editar um arquivo ou executar um comando. Adicione `-p` para usar em um script.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/terminal-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/terminal-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/terminal.dark.webp"><img src="assets/terminal.light.webp" width="100%" alt="O cliente de terminal do Helios: pergunta antes de editar um arquivo e rodar os testes e depois diz o que mudou"></picture>

```sh
helios
git diff | helios -p "review this"
```

<img src="assets/sun-0952.svg" width="100%" alt="09:52">

## Pergunte o que precisa de você

Seu próximo evento é em oito minutos e duas coisas esperam por você, então o Command center começa por aí. Segure Ctrl e fale, ou digite. Tarefas, agenda, mercados e pessoas ficam ao redor do orbe.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/ask-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/ask-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/ask.dark.webp"><img src="assets/ask.light.webp" width="100%" alt="O Command center: um clique aprova uma instalação, e uma pergunta digitada recebe resposta sobre dois e-mails"></picture>

### Diga sim uma vez

Herald achou espaço para as 19 milhas de sábado antes da feira. Abra a proposta, leia o motivo e aprove. Até lá, nada muda na sua agenda.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/calendar-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/calendar-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/calendar.dark.webp"><img src="assets/calendar.light.webp" width="100%" alt="A agenda: um treino longo proposto é aberto, explicado e aprovado"></picture>

### Cuide das pessoas

O aniversário de Marcus é na sexta e vocês não se veem há cinco semanas. Com um clique, você tem um rascunho que já sabe do treino para a meia maratona.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/friend-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/friend-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/friend.dark.webp"><img src="assets/friend.light.webp" width="100%" alt="A visão geral: um clique escreve uma mensagem de aniversário para um amigo"></picture>

<img src="assets/sun-1330.svg" width="100%" alt="13:30">

## Faça os modelos discutirem

Digite `/debate` em um chat e escolha dois ou três revisores. Cada um escreve um rascunho, lê os outros e defende o melhor. O Helios junta tudo e mostra as objeções que ficaram sem solução.

<img src="assets/debate.pt-BR.svg" width="100%" alt="Três modelos escrevem separadamente, criticam uns aos outros por até três rodadas e chegam a uma resposta.">

```text
/debate gpt+claude+gemini Escreva uma apresentação de 30 segundos para a feira de carreiras desta tarde.
```

<img src="assets/sun-1800.svg" width="100%" alt="18:00">

## Leve com você

Há seis milhas leves na agenda. Arraste a linha do tempo sob o céu para ver a previsão e saia. O Brain fica no Mac, e o celular chega até ele pela sua própria rede Tailscale, com uma passkey.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/weather-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/weather-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/weather.dark.webp"><img src="assets/weather.light.webp" width="100%" alt="A página do tempo: arrastar a linha do tempo move o sol, a lua, as nuvens e a temperatura"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="assets/phones.dark.webp"><img src="assets/phones.light.webp" width="100%" alt="O Helios em três celulares: o resumo, o Command center e a sala de um agente"></picture>

<img src="assets/sun-2315.svg" width="100%" alt="23:15">

## Vá dormir, os agentes fazem o turno da noite

Cada área de trabalho tem um prédio, e cada andar tem uma equipe. Azul é um agente trabalhando e laranja é um agente esperando por você. Deixe uma tarefa para a noite e leia o relatório de manhã. Ver um patch nunca muda seu código.

<picture><source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="assets/rooms-still.dark.webp"><source media="(prefers-reduced-motion: reduce)" srcset="assets/rooms-still.light.webp"><source media="(prefers-color-scheme: dark)" srcset="assets/rooms.dark.webp"><img src="assets/rooms.light.webp" width="100%" alt="Dentro do Helios HQ: agentes andam entre mesas em três andares, e um espera aprovação"></picture>

## Mais no mesmo app

<table>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-markets.dark.webp"><img src="assets/more-markets.light.webp" width="100%" alt="Mercados com gráficos ao vivo"></picture><br>Mercados com gráficos ao vivo</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-team.dark.webp"><img src="assets/more-team.light.webp" width="100%" alt="Canais onde os agentes publicam o trabalho"></picture><br>Canais onde os agentes publicam o trabalho</td></tr>
<tr><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-jobs.dark.webp"><img src="assets/more-jobs.light.webp" width="100%" alt="Todas as tarefas, em execução ou em espera"></picture><br>Todas as tarefas, em execução ou em espera</td><td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/more-work.dark.webp"><img src="assets/more-work.light.webp" width="100%" alt="Candidaturas e prazos"></picture><br>Candidaturas e prazos</td></tr>
</table>

<a id="privacy"></a>

## Saiba o que sai do seu Mac

O Helios confere cada pedido com estas regras antes de executar.

<img src="assets/rules.pt-BR.svg" width="100%" alt="Notas privadas ficam nos modelos locais, o e-mail é resumido no Mac, enviar pede sua passkey e compras são recusadas.">

- **Notas privadas ficam em casa.** Notas marcadas como locais, como dinheiro, saúde e pessoas, só são lidas pelos modelos do seu Mac.
- **Quem aprova é você.** É preciso sua passkey ou uma confirmação no app para Mac. Vale para uma ação, uma única vez, e expira em 10 minutos.
- **Dinheiro é somente leitura.** Compras, transferências e operações são recusadas, mesmo com aprovação.
- **Nada fica exposto ao público.** O Brain usa só `127.0.0.1`, e o app para Mac e o terminal usam um socket que só você pode abrir.
- **Segredos ficam no `.env`.** O Git ignora esse arquivo. Não coloque credenciais em arquivos versionados, no cofre, em logs ou em argumentos de comando.

## Como tudo se encaixa

<img src="assets/flow.pt-BR.svg" width="100%" alt="O celular, o app para Mac e o terminal se conectam a um só Brain, que fala com os modelos, o cofre e os serviços.">

| Pasta | O que é |
| --- | --- |
| [`brain/`](../../brain) | O Brain: chat, modelos, login, permissões, cofre, conectores, tarefas e sessões de agentes. Node 24 e TypeScript, sem etapa de build. |
| [`app/`](../../app) | A interface para computador e celular, em JavaScript puro, montada em uma única página. |
| [`desktop/`](../../desktop) | O app Electron para macOS, com barra de menus, orbe flutuante e terminal de projeto. |
| [`cli/`](../../cli) | O cliente de terminal `helios`, feito com Ink. |
| [`ops/`](../../ops) | Scripts de instalação, backup e launchd que você mesmo executa. |

<a id="try"></a>

## Dê uma volta em dois minutos

Isto abre o app com dados de exemplo. Não precisa de conta, de Brain nem de chaves. Você precisa de macOS, Node.js 24 e Python 3.

```sh
git clone https://github.com/hy0ren/helios.git
cd helios
npm install
python3 app/assemble.py --out app/dist/index.html
open app/dist/index.html
```

Com o app aberto, pressione `⌘K` para buscar, abra **Agents** para visitar a cidade e mude a aparência em **Settings**.

## Use para valer

Inicie o Brain e, em outro terminal, compile e abra o app para Mac. Os comandos esperam o `node@24` do Homebrew.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm start
```

```sh
npm ci --prefix desktop
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run desktop
```

Para ter o comando `helios`, execute isto na pasta clonada. `~/.local/bin` precisa estar no seu `PATH`.

```sh
mkdir -p ~/.local/bin
ln -sfn "$PWD/cli/bin/helios" ~/.local/bin/helios
```

Suas notas ficam em `~/Helios/Vault`, a menos que você defina `HELIOS_VAULT`. O Brain não inicia se essa pasta estiver dentro de um repositório Git ou de uma pasta sincronizada com a nuvem. Modelos locais, voz e serviços conectados são opcionais, e cada um tem sua própria configuração. Para acesso pelo celular, backups e início automático, siga [`ops/README.md`](../../ops/README.md).

<a id="need"></a>

## Adicione só o que precisar

Você não precisa configurar tudo de uma vez. Cada linha funciona sem as de baixo, a menos que esteja indicado.

| Você adiciona | Você recebe |
| --- | --- |
| Nada | O app inteiro com dados de exemplo |
| O comando `claude` ou `codex`, com login feito | Chat, chats de projeto, `/debate` e o cliente de terminal |
| `llama-server` e um modelo local | Notas privadas, o briefing da manhã, resumos de e-mail e respostas offline |
| Login do Google | Sua agenda e seus documentos. O e-mail também precisa do modelo local |
| Tailscale | Helios no celular, com chave de acesso e alertas |
| Whisper e Kokoro, ou Voicebox | Ditado e respostas faladas, processados no seu Mac |

<a id="works"></a>

## Funciona com o que você já usa

| Para | Funciona com |
| --- | --- |
| Chat | Claude, Codex, Antigravity, Groq, Gemini, OpenRouter, llama.cpp |
| Código | Claude, Codex, Cursor, OpenCode, Hermes, Antigravity |
| Revisão de código | GitHub, GitLab, Bitbucket |
| Dia a dia | Google Calendar, Gmail, Google Drive, Apple Contacts, Apple Notes, Apple Reminders, Todoist, iMessage |
| Saúde | Apple Health, Strava, Garmin |
| Dinheiro e projetos | Plaid, GitHub, LinkedIn, YouTube Analytics, Etsy |
| Voz | Whisper, Kokoro, Voicebox |

Os serviços conectados são somente leitura, exceto Google Agenda e Gmail. O Helios escreve neles quando você edita ou aprova algo.

<a id="questions"></a>

## Perguntas

<details>
<summary><b>Preciso pagar?</b></summary>

O Helios não tem assinatura própria. Ele usa os planos do Claude e do ChatGPT que você já tem pelas ferramentas de linha de comando deles, modelos no seu Mac ou os níveis gratuitos de Groq, Gemini e OpenRouter. Ele nunca pede uma chave de API da Anthropic ou da OpenAI.

</details>

<details>
<summary><b>De que Mac eu preciso?</b></summary>

Com modelos na nuvem, um que rode macOS e Node.js 24. Um modelo local precisa de memória compatível com o tamanho dele: o padrão é um download de 111 GB, e você pode escolher no app um modelo GGUF menor do Hugging Face.

</details>

<details>
<summary><b>O que acontece quando chego ao limite do plano?</b></summary>

No **Auto**, o Helios passa para o modelo local, ou para um provedor gratuito se nenhum estiver carregado. Se você escolheu Claude ou Codex, ele espera o limite ser renovado.

</details>

<details>
<summary><b>Funciona offline?</b></summary>

Sim, com um modelo local carregado. Chat, notas e busca continuam funcionando, e os serviços se atualizam quando a conexão volta.

</details>

<details>
<summary><b>Um agente pode mudar meus arquivos sem perguntar?</b></summary>

Os projetos começam em um modo que pergunta antes de edições e comandos, e você pode mudar isso em cada um. Em uma pasta liberada com `ops/grant-folder.sh`, Cursor, OpenCode, Hermes e Antigravity trabalham sem perguntar.

</details>

<details>
<summary><b>Funciona no Windows ou no Linux?</b></summary>

Não. O Brain depende do sandbox do macOS. Ainda assim, você pode abrir o Helios no navegador de outro dispositivo da sua rede Tailscale.

</details>

<details>
<summary><b>O Brain não inicia. O que devo verificar?</b></summary>

Confira se `node --version` mostra 24 e se o seu cofre não está em um repositório Git nem em uma pasta sincronizada. O motivo aparece no terminal. Em execução, `curl -s 127.0.0.1:4100/api/health` responde.

</details>

## Confira suas mudanças

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check:fast
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run check
PATH=/opt/homebrew/opt/node@24/bin:$PATH npm run eval:ai
```

A verificação rápida cobre tipos, a montagem do app, os testes do Brain e um teste básico no navegador. A completa inclui as ferramentas em Rust, a CLI, o navegador, o Electron, operações e voz. Os testes usam dados temporários, nunca seu cofre ou uma conta real. Leia [`AGENTS.md`](../../AGENTS.md) antes de contribuir.

## Leia mais

- [`docs/guide.md`](../../docs/guide.md): O dia a dia: uploads, filas, atalhos e Brains remotos
- [`docs/cli.md`](../../docs/cli.md): O cliente de terminal e suas permissões
- [`docs/desktop-companion.md`](../../docs/desktop-companion.md): O orbe flutuante, o ditado e o contexto da tela
- [`desktop/README.md`](../../desktop/README.md): O app para Mac
- [`ops/README.md`](../../ops/README.md): Execução, backup e restauração
- [`app/DESIGN.md`](../../app/DESIGN.md): A aparência e o comportamento da interface
- [`app/DATA-CONTRACTS.md`](../../app/DATA-CONTRACTS.md): Os dados que o app espera do Brain
- [`AGENTS.md`](../../AGENTS.md): Fluxo de desenvolvimento e regras de segurança

O Helios é um projeto pessoal feito para um único dono. Não é um serviço hospedado, e as etapas que mexem com serviços do macOS, acesso a pastas, credenciais ou rede ficam para você executar.
