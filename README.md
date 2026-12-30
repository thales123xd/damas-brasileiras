# Damas Brasil — Damas Brasileiras Online

Jogo completo de **damas brasileiras (64 casas)** com regras oficiais, captura obrigatória e Lei da Maioria. O site/jogo é feito em **HTML, CSS e JavaScript puros** (sem frameworks e sem dependências npm no servidor); o **Damas Brasil Launcher** empacota tudo num aplicativo de desktop instalável (Windows) com login, novidades, botão Jogar e atualização automática.

**Launcher (novo):**

- Janela própria decorada (tema azul-marinho, madeira e dourado) com **login**, **novidades**, botão **JOGAR** e verificação de atualizações.
- **Janela do jogo como app nativo**: sem moldura do Windows, com barra própria de arrastar/minimizar/maximizar/fechar integrada ao topo do jogo, sem menu de navegador. A interface sempre vem empacotada no aplicativo — mesmo com servidor remoto configurado, o app não carrega o site de fora; o servidor remoto é usado só para contas, clube e partidas online.
- **Tudo dentro do app**: Academia Tática (desafios diários, Rush e ranking), perfil público, aparência do tabuleiro (temas e coordenadas), clube, análise e PGN funcionam no aplicativo, online ou offline.
- **Novo sistema de login**: apelido + senha (somente). O apelido é único: tentar criar outra conta com o mesmo nome — mesmo mudando maiúsculas/minúsculas — é bloqueado.
- **Instalador NSIS** (“Avançar > Instalar”) com atalhos na área de trabalho e menu Iniciar, gerado por `electron-builder`.
- **Atualização automática** via `electron-updater` (baixa a nova versão em segundo plano e oferece “Reiniciar e instalar”).
- **Dados persistentes e no seu SSD**: contas, sessão, configuração e backups ficam em `%APPDATA%\Damas Brasil` ou na pasta que você escolher no seu SSD (botão **Escolher pasta das contas**), fora da pasta de instalação — atualizar ou reinstalar o aplicativo **não apaga** contas, ELO, amigos nem histórico.
- **Sem serviços de terceiros**: todas as contas ficam em um único `accounts.json` local, com senhas em hash scrypt + sal; nada de nuvem, banco externo ou login social.
- O jogo roda dentro do launcher usando o **servidor local embutido** (offline, este aparelho) ou um **servidor remoto** configurado (online entre pessoas).

**Jogo e site:**

- **2 jogadores no mesmo dispositivo** (partida local) e **contra a CPU** em 5 níveis (Fácil, Médio, Difícil, Mestre e Treinador) com escolha de cor
- **Online por link de convite** (salas com código de 5 caracteres, relógio autoritativo no servidor, reconexão, proposta de empate, revanche com troca de cores e vitória por desconexão)
- **Calculadora de lances pós-partida** e **Modo Treinador**
- **Contas de jogador** (apelido + senha), **Clube** com ranking ELO, amigos, desafios, matchmaking, torneios e temporadas
- **Academia Tática** (três desafios novos por dia, Rush Tático de 3 minutos e ranking de treino), **perfil público** com honras e conquistas e **aparência do tabuleiro** (Clássico, Madeira, Oceano e Contraste, com coordenadas opcionais)
- Relógio, sons, animações, destaques de captura, desfazer, histórico de lances e **download da partida em PGN/PDN**

---

## Como rodar

### Site/servidor (zero dependências)

Requisitos: **Node.js 18 ou superior** (para o servidor do site não é preciso `npm install`).

```bash
npm start
# site em http://localhost:3000
```

Ou diretamente:

```bash
node server.js
```

### Launcher (aplicativo instalável)

O launcher usa Electron (dependências de desenvolvimento) para gerar o executável. Requer **Node.js 22+** e internet na primeira instalação:

```bash
npm install          # baixa Electron, electron-builder e electron-updater
npm run launcher     # abre o launcher em modo desenvolvimento
npm run dist         # gera o instalador em dist/DamasBrasil-Setup-2.1.1.exe
npm run icon         # regenera ícones e arte lateral do instalador
```

O instalador gerado fica em `dist/` (fora do Git). Ele instala por usuário em `%LOCALAPPDATA%\Programs\Damas Brasil`, cria atalhos e **não remove os dados** ao atualizar. Não há certificado de assinatura de código: o Windows SmartScreen pode mostrar um aviso na primeira execução (“Mais informações → Executar assim mesmo”).

Para os testes automatizados (motor, IA, servidor, clube, contas/login e utilitários do launcher):

```bash
npm test
# 73 testes
```

### Jogar sem o servidor

Abrindo `index.html` direto no navegador (ou hospedando só os arquivos estáticos), os modos **Local** e **Contra a CPU** funcionam normalmente. O modo **Online** precisa do `server.js` (HTTP + WebSocket na mesma porta), pois é ele que controla salas, lances e relógios.

### Variáveis de ambiente do servidor

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP/WebSocket |
| `HOST` | `0.0.0.0` | Interface de escuta |
| `CLAIM_MS` | `8000` | Tempo (ms) de desconexão até o adversário poder encerrar a partida por abandono |
| `MIN_TIME_CONTROL` | `60` | Tempo mínimo aceito (segundos) para o relógio de uma sala |
| `ACCOUNTS_FILE` | `data/accounts.json` | Arquivo JSON onde ficam contas e sessões (senhas com hash scrypt + sal). Também aceita `--accounts-file <caminho>` na linha de comando |

---

## Damas Brasil Launcher

### O que é

`launcher/main.js` abre uma janela própria do Electron (sem barra nativa, com controles personalizados) com:

- **Novidades** (cartões com as últimas atualizações, embutidos em `launcher/news.json`).
- **Entrar / Criar conta** com apelido + senha, com validação e mensagens claras. O servidor recusa apelido já existente (`409 apelido-em-uso`), comparando sem diferenciar maiúsculas/minúsculas. Este é o único método de login — não há login social nem por e-mail.
- **JOGAR**: valida a sessão em `GET /api/me` e abre a janela do jogo já autenticada, sem moldura, com controles de janela próprios no topo (arrastar, minimizar, maximizar e fechar). O `game-preload.js` injeta a conta no `localStorage` e informa a URL do servidor remoto (quando houver) antes da interface empacotada carregar; a interface vem sempre do servidor local embutido no app. Ao fechar o jogo, o launcher volta e atualiza os dados da conta.
- **Atualizações**: verifica ao abrir (e pelo botão “Verificar atualizações”), baixa em segundo plano e mostra o botão “Reiniciar e instalar”.
- **Rodapé**: versão, servidor em uso e botões **Escolher pasta das contas** (escolhe qualquer pasta/SSD para guardar `accounts.json` e backups) e **Abrir pasta das contas** (abre a pasta atual).

### Onde ficam os dados (e por que atualizar não apaga nada)

Tudo fica em `%APPDATA%\Damas Brasil\` (ou `%APPDATA%\damas-brasil\`, conforme o nome do app no Electron):

| Arquivo/pasta | Conteúdo |
| --- | --- |
| `data\accounts.json` (ou `<dataDir>\accounts.json`) | Contas, sessões, clube, ELO, amigos, torneios, temporadas |
| `data\backups\accounts-AAAA-MM-DD.json` (ou `<dataDir>\backups\...`) | Backup automático diário (mantém os 7 mais recentes) |
| `session.json` | Sessão lembrada do launcher (apelido + token) para entrar direto |
| `config.json` | Configuração editável (veja abaixo) |

O instalador/atualizador substitui apenas os arquivos do programa (em `%LOCALAPPDATA%\Programs\Damas Brasil`); a pasta de dados do usuário nunca é sobrescrita. O `deleteAppDataOnUninstall` fica `false` de propósito.

### Contas no seu próprio SSD (sem serviços de terceiros)

Não é preciso nenhum serviço externo, banco de dados, login social ou nuvem: **todas as contas ficam num único arquivo JSON** (`accounts.json`, com senhas em hash scrypt + sal) que você pode guardar onde quiser.

- **No launcher:** clique em **Escolher pasta das contas** no rodapé e selecione uma pasta no seu SSD (ex.: `D:\DamasBrasil`). O launcher copia o `accounts.json` atual para lá, grava `"dataDir": "D:\\DamasBrasil"` no `config.json` e passa a salvar contas e backups (`D:\DamasBrasil\backups\`) direto nessa pasta. Atualizações/reinstalações do app não mexem nela.
- **Sem o launcher (servidor próprio):** rode o servidor apontando para o arquivo no SSD, por variável de ambiente ou argumento:

```bash
# Windows (PowerShell)
$env:ACCOUNTS_FILE = "D:\DamasBrasil\accounts.json"; node server.js
# ou
node server.js --accounts-file "D:\DamasBrasil\accounts.json"
```

- **Jogar online usando o seu PC (sem hospedagem de terceiros):** o `node server.js` já escuta em todas as interfaces (`HOST=0.0.0.0`) usando esse mesmo `accounts.json`. Libere a porta `3000` no Firewall do Windows e, para amigos fora da sua rede, faça o redirecionamento de porta no roteador (ou use uma VPN/rede local). Amigos em rede local acessam `http://SEU-IP-LOCAL:3000`; no launcher, configure `serverUrl` com esse endereço. Feche o servidor ou desligue o PC quando não quiser que fique disponível.

### `config.json` do launcher

Criado automaticamente na primeira execução:

```json
{
  "serverUrl": "",
  "updateFeedUrl": "",
  "dataDir": ""
}
```

- `dataDir`: pasta onde ficam `accounts.json` e a subpasta `backups/`. Vazio usa `%APPDATA%\Damas Brasil\data`. Pode ser qualquer pasta do seu computador/SSD, ex.: `"D:\\DamasBrasil"`. Também dá para escolher pelo botão **Escolher pasta das contas** no rodapé do launcher (que copia o `accounts.json` atual para a nova pasta e passa a usá-la na hora).
- `serverUrl`: vazio usa o servidor local embutido (`http://localhost:<porta livre>`). Preencha com a URL pública (ex.: `https://damas-brasil.exemplo.com`) para jogar online com outras pessoas: contas, clube, perfil, ranking e partidas online passam a usar esse servidor, mas a interface continua sendo a empacotada no app (o servidor remoto só precisa responder `/api/*`, `/health` e `/ws`; a API libera CORS com autenticação por token Bearer).
- `updateFeedUrl`: URL de um feed `electron-updater` genérico (ex.: `https://github.com/SEU_USUARIO/SEU_REPO/releases/latest/download`). Vazio usa o feed definido no build (`package.json → build.publish`). Também pode ser definido por `DAMAS_UPDATE_URL`.
- Configurações antigas de Google OAuth que ainda existam no `config.json` são simplesmente ignoradas.

### Atualização automática e custo zero

- **Atualizações**: o `.github/workflows/launcher-release.yml` gera o instalador no GitHub Actions a cada tag `v*` e publica `DamasBrasil-Setup-<versão>.exe`, `latest.yml` e `.blockmap` em **GitHub Releases** (gratuito). O launcher instalado procura novas versões sozinho. Configure `updateFeedUrl` com `https://github.com/<usuário>/<repo>/releases/latest/download` (ou ajuste `build.publish.url` no `package.json` e rode `npm run dist`).
- **Jogo offline 24/7**: com o servidor embutido, o launcher funciona sem internet e sem servidor externo; contas e dados ficam no próprio PC.
- **Jogo online 24/7**: aponte `serverUrl` para um servidor Node publicado com disco persistente (veja **Hospedagem gratuita**: Oracle Cloud Always Free ou Fly.io Free, com `deploy/install-ubuntu.sh`, `Dockerfile` e `fly.toml` prontos). O plano free do Render dorme e tem disco efêmero. O launcher em si não depende desse servidor para abrir, atualizar ou manter os dados locais.

### Autenticação (apelido + senha)

| Rota | Corpo | Resposta |
| --- | --- | --- |
| `POST /api/register` | `{ "nickname", "password" }` | `{ ok, token, nickname, rating }`; apelido repetido devolve `409 apelido-em-uso` (sem diferenciar maiúsculas/minúsculas) |
| `POST /api/login` | `{ "nickname", "password" }` | `{ ok, token, nickname, rating }`; credenciais erradas devolvem `401 credenciais-invalidas` |
| `GET /api/me` | — (token `Bearer`) | `{ ok, nickname, rating, profile }` |
| `POST /api/logout` | `{ "token" }` ou `Bearer` | `{ ok: true }` |

As senhas são guardadas com hash scrypt + sal; contas e sessões ficam em `ACCOUNTS_FILE`. O antigo login com Google (rotas `/api/auth/google` e `/api/auth/providers`, botão no launcher e OAuth) foi removido: essas rotas agora respondem `404`. As rotas `/api/*` e `/health` respondem com `Access-Control-Allow-Origin: *` (e `OPTIONS` devolve `204`) para o app de desktop poder usar um servidor remoto mantendo a interface local.

### Limitações do launcher

- Instalador só para **Windows x64** configurado (NSIS). O código Electron é multiplataforma; para macOS/Linux seria preciso adicionar os alvos no `package.json` e assinar/notarizar.
- Sem certificado de assinatura, o Windows pode exibir aviso do SmartScreen.
- O login é somente por apelido + senha; não há login social, e-mail ou recuperação de senha (basta criar outra conta).
- O launcher não tem atualização delta obrigatória nem rollback automático; o `electron-updater` baixa o instalador completo da nova versão.

---

## Regras implementadas

- Tabuleiro 8×8, 12 peças por lado em casas escuras; **as brancas começam**.
- Peças (homens) andam uma casa na diagonal **para frente** e **capturam para frente e para trás**.
- **Captura obrigatória**: havendo captura, ela deve ser feita.
- **Lei da Maioria**: entre todas as capturas possíveis, é obrigatório escolher uma que capture o **maior número de peças**. Homens e damas valem igualmente para a contagem.
- Capturas múltiplas são feitas em sequência, e a peça deve completar todos os saltos da sequência escolhida.
- **Dama (dama voadora)**: ao parar na última fileira (coroação), a peça vira dama e passa a deslizar qualquer número de casas na diagonal, capturando a distância com aterrissagem em qualquer casa livre após a peça capturada. Um homem que apenas **atravessa** a fileira de coroação durante uma captura múltipla **não** é promovido.
- **Fim de jogo**: vence quem capturar todas as peças adversárias ou deixar o adversário sem lances legais; também há vitória por **tempo esgotado**, **desistência** e **abandono online**.
- **Empates**:
  - Três repetições da mesma posição;
  - 20 lances de cada lado só com damas, sem captura nem movimento de homem;
  - Finais regulamentares: dama contra dama (após 2 lances de cada lado); 2 damas contra 1 dama; 2 damas contra 2 damas; 2 damas contra dama + homem; dama + homem contra 1 dama; dama + homem contra dama + homem; e dama sozinha na diagonal longa contra 3 damas, 2 damas + homem ou dama + 2 homens (após 5 lances de cada lado);
  - Acordo mútuo (online).

A validação das regras fica em `js/engine.js`, usado igualmente pelo navegador, pelo Web Worker da CPU e pelo servidor.

---

## Modos de jogo

### Partida local
Dois jogadores alternam lances no mesmo tabuleiro. O relógio corre para o lado da vez. A opção **Desistir** pergunta qual lado abandona.

### Contra a CPU
- **Fácil**: joga rápido, com imprecisão proposital.
- **Médio**: busca mais profunda (limite de ~0,65 s).
- **Difícil**: busca mais profunda e estável (limite de ~1,5 s).
- **Mestre**: CPU mais forte, com busca profunda (limite de ~2,2 s).
- **Treinador**: joga em nível forte e, após cada lance seu, mostra ao vivo a classificação (Genial, Brilhante, Impreciso, Fracasso ou Boa), com a melhor alternativa quando houve erro.

A IA roda em um **Web Worker** (`js/ai-worker.js`) quando a página é servida por HTTP, mantendo a interface fluida; se o Worker não estiver disponível, a mesma busca roda na thread principal. Você pode escolher jogar de Brancas (começa) ou Pretas (a CPU abre). **Desfazer** volta ao estado anterior ao seu último lance (desfazendo também a resposta da CPU).

### Calculadora de lances (pós-partida)

Ao terminar **qualquer partida** (local, contra a CPU ou online), o app inicia automaticamente a análise de todos os lances em segundo plano. O botão **Analisar lances** (no painel de ações e no modal de resultado) abre o resumo com:

- contagem de lances **Genial**, **Brilhante**, **Impreciso**, **Fracasso** e **Boa**;
- lista de todos os lances com a classificação, a perda estimada de vantagem e a melhor jogada da IA quando o lance não foi o melhor;
- possibilidade de recalcular a análise.

Como funciona (`js/analysis.js`): para cada posição antes do lance, a IA (`js/ai.js`, `evaluateAllMoves`) avalia **todos os lances legais** com a mesma profundidade e compara o lance jogado com o melhor. A diferença de avaliação (em centipeões, com pedra = 100) define a nota: perda de pelo menos uma pedra é **Fracasso**; perda relevante menor que isso é **Impreciso**; jogadas dentro da melhor linha recebem **Boa**; um lance claramente superior às alternativas vira **Brilhante**; e **Genial** exige vantagem muito clara sobre a segunda melhor opção com sacrifício ou vitória forçada. A análise é uma heurística de busca (não usa tabelas de finais), então em posições muito complexas a nota pode variar com a profundidade.

### Online por link
1. Escolha o tempo e clique em **Criar sala e convidar**.
2. Compartilhe o link (`http://seu-endereco/?sala=CODIGO`) ou o código de 5 caracteres.
3. Quem entrar pelo link ou digitar o código nasce com as **pretas**; quem criou joga de **brancas**.
4. Durante a partida: **Propor empate** (o adversário aceita ou recusa), **Desistir**, **Sair da sala** (pede confirmação) e **Baixar PGN**.
5. Se um jogador cair, o outro vê o aviso e o botão de encerrar por desconexão é liberado após 8 s. Recarregar a página **reconecta automaticamente** à mesma sala (token guardado em `sessionStorage`).
6. Ao final, **Pedir revanche** reinicia a partida com as cores trocadas.

O servidor é a autoridade sobre lances, relógios, empates e resultado: ele valida cada lance com o mesmo motor de regras e transmite o estado oficial aos dois clientes.

### Contas de jogador (apelido + senha)

As contas são criadas e guardadas pelo próprio `server.js`, sem serviço externo e sem dependências:

- No topo da página, **Entrar** abre a janela de conta com as abas **Entrar** e **Criar conta**. Basta escolher um apelido (3 a 16 caracteres: letras, números, `_` ou `-`, sem espaços) e uma senha (4 a 72 caracteres).
- As contas ficam em `data/accounts.json` (fora do Git, veja `.gitignore`). A senha nunca é gravada em texto puro: o servidor guarda um **hash scrypt** com **sal aleatório** por conta.
- A sessão é um token aleatório guardado no `localStorage` do navegador; ao recarregar a página, o app confirma a sessão em `GET /api/me`.
- Com a conta logada, o **apelido** aparece para o adversário (barra de jogadores, mensagens de status, modal de resultado e cabeçalhos PGN/PDN), inclusive depois da revanche com troca de cores. Quem entra como visitante continua jogando normalmente e aparece como “Você”/“Adversário” para o outro lado.
- Se o apelido logado abrir a mesma sala em outra aba/aparelho, o servidor reconecta essa pessoa à vaga que ela já ocupa na sala (pelo apelido da conta), evitando duplicar o jogador.

Rotas HTTP (JSON):

| Rota | Corpo | Resposta |
| --- | --- | --- |
| `POST /api/register` | `{ "nickname", "password" }` | `{ ok, nickname, token, rating }` (409 se o apelido já existir, sem diferenciar maiúsculas) |
| `POST /api/login` | `{ "nickname", "password" }` | `{ ok, nickname, token, rating }` (401 se apelido ou senha estiverem errados) |
| `GET /api/me` | cabeçalho `Authorization: Bearer <token>` | `{ ok, nickname, rating, profile }` (401 se o token não existir) |
| `POST /api/logout` | `{ "token" }` | `{ ok: true }` (invalida só aquela sessão) |
| `GET /api/ranking` | — | `{ ok, ranking: [{ rank, nickname, rating, games, wins, losses, draws, winRate, currentStreak, tournamentsWon, title, online }] }` |
| `GET /api/seasons` | — | `{ ok, current, past }` (temporada atual com classificação por pontos e temporadas arquivadas) |
| `GET /api/tournaments` | — | `{ ok, tournaments }` (chaves, inscritos, partidas ao vivo e campeões) |
| `GET /api/club/me` | `Authorization: Bearer <token>` | `{ ok, profile, history, friends, incomingRequests, outgoingRequests, challenges }` |
| `POST /api/friends/request` | `{ "token", "nickname" }` | Envia pedido de amizade (mútuo vira amizade na hora) |
| `POST /api/friends/respond` | `{ "token", "nickname", "accept" }` | Aceita ou recusa um pedido recebido |
| `POST /api/friends/remove` | `{ "token", "nickname" }` | Remove amizade e cancela desafios pendentes |
| `POST /api/tournaments/create` | `{ "token", "timeControl" }` | Cria um torneio aberto de 4 jogadores |
| `POST /api/tournaments/join` | `{ "token", "id" }` | Inscreve no torneio; ao completar 4, as semifinais começam |
| `POST /api/tournaments/leave` | `{ "token", "id" }` | Sai de um torneio ainda aberto |

No WebSocket, os campos `authToken` em `create`/`join` associam a vaga à conta; `names: { w, b }` (apelido ou `null`) vem em `room-created`, `room-state`, `start`, `state` e `presence`. Para ficar online no clube (presença, desafios, fila e torneios), o cliente envia `{ "type": "auth", "token": "..." }` logo após abrir o `/ws`.

> Para jogar online com outras pessoas pela internet, publique o projeto em qualquer hospedagem que rode Node.js com suporte a WebSocket (Render, Railway, Fly.io etc.) ou use um túnel — veja **Hospedagem gratuita** abaixo. Atrás de HTTPS, o app usa `wss://` automaticamente e o link de convite usa o domínio atual. As salas ficam em memória: reiniciar o servidor encerra as partidas em andamento.

### Clube: ELO, ranking, amigos, torneios e temporadas

O botão **Clube** no topo abre a área social e competitiva:

- **Ranking global**: todos começam com **ELO 1200**. Partidas online entre **duas contas diferentes** valem ELO e pontos na temporada (por link, desafio, fila ranqueada ou torneio); contra visitantes a partida fica sem ELO, mas registra estatísticas no lado da conta. Fator K: 40 nas 10 primeiras partidas, 20 acima de 1800 e 32 nos demais casos.
- **Meu perfil**: ELO atual e pico, posição no ranking, partidas, vitórias/derrotas/empates, aproveitamento (%), sequência de vitórias, melhor sequência, torneios ganhos, honras e **histórico das últimas 100 partidas** (modo, adversário, resultado, variação de ELO, lances e tempo).
- **Amigos e desafios**: adicione amigos pelo apelido, veja quem está online em tempo real, remova amigos e envie **desafios** (válidos por 30 s) que abrem uma sala ranqueada com as cores sorteadas. Pedidos, aceites, recusas e presença chegam por WebSocket.
- **Matchmaking ranqueado**: no cartão Online da tela inicial, escolha o tempo e clique em **Partida ranqueada (ELO)**. A fila agrupa jogadores pelo mesmo tempo e amplia a diferença de ELO aceita conforme a espera (80 pontos a cada 5 s, até 4000).
- **Torneios**: torneios eliminatórios de **4 jogadores** (duas semifinais e a final), com chaveamento aleatório e partidas criadas automaticamente quando os dois jogadores estão online. Empate na chave é rejogado; dois empates seguidos classificam quem tem maior ELO. O campeão ganha uma honra e o contador `tournamentsWon`. Partidas de torneio não têm revanche.
- **Temporadas mensais**: por mês UTC, com rolagem automática. Vitória vale 3 pontos, empate 1 e derrota 0; ao virar o mês, a temporada é arquivada e o líder recebe a honra de campeão.

Os dados do clube ficam no mesmo `data/accounts.json` das contas (contas, sessões, temporadas, torneios e contadores). A lógica pura de ELO, estatísticas, ranking e temporadas fica em `lib/club.js`, sem I/O, e é usada pelo servidor e pelos testes.

---

## Hospedagem gratuita

O site é um único processo Node.js sem dependências e já está pronto para qualquer PaaS ou VPS: escuta em `0.0.0.0:$PORT`, expõe `GET /health` e encerra com `SIGTERM`. Contas e clube ficam em `ACCOUNTS_FILE` (padrão `data/accounts.json`); para produção, aponte para um volume persistente. O projeto inclui `Dockerfile`, `docker-compose.yml`, `fly.toml`, `deploy/install-ubuntu.sh` e `render.yaml`.

> **Resumo honesto:** não existe hospedagem gratuita “mágica” que eu consiga criar sozinho sem uma conta sua. As opções realmente **24/7, sem dormir e com disco persistente** em 2026 são: uma VM do **Oracle Cloud Always Free** (grátis para sempre; pede cartão só para validar identidade) ou o plano **Free do Fly.io** (US$ 5/mês de uso inclusos; pede cartão). Plataformas sem cartão (Render free, Railway trial) dormem e/ou apagam o disco. O código e os arquivos de deploy abaixo deixam qualquer uma delas a um comando de distância.

| Opção | 24/7 sem dormir? | Disco persistente? | Grátis? | Cartão? | Observação |
| --- | --- | --- | --- | --- | --- |
| **Oracle Cloud Always Free** (recomendado para produção) | Sim | Sim (200 GB) | Sim, para sempre | Só verificação | VM ARM 2 OCPU/12 GB (ou 2 VMs AMD de 1 GB); usar `deploy/install-ubuntu.sh` |
| **Fly.io Free** | Sim (com `auto_stop_machines = "off"`) | Sim (volume, 1 GB) | US$ 5/mês de uso inclusos | Sim | `fly.toml` pronto; 256 MB + 1 GB fica ~US$ 2,34/mês, dentro do crédito |
| **Northflank Sandbox** | Sim | Sim (volume) | Até US$ 20/mês de recursos | Sim (validação) | Alternativa PaaS com container + volume |
| **Bot-Hosting / CoalByte e similares** | Sim (renovação periódica) | Disco pequeno (256–512 MB) | Sim | Não | Serviços de terceiros, menos conhecidos; confira limites e faça backup |
| **Render Free** (`render.yaml`) | Não (dorme após 15 min) | Não (efêmero) | Sim | Não | Bom para testar; contas somem ao dormir/redeploy |
| **Railway** | Não (crédito mensal) | Não no trial | US$ 5 de teste | Não | Serve para demonstração |
| **Cloudflare Tunnel** | Só com o PC ligado | Sim (no seu PC) | Sim | Não | Link muda a cada execução; ótimo para jogar na hora |
| **GitHub Pages / Netlify / Cloudflare Pages** | Sim | — | Sim | Não | **Não roda WebSocket**: só Local e CPU |

### Oracle Cloud Always Free — 24/7 e persistente (recomendado)

A Oracle mantém recursos **Always Free** sem prazo de expiração: 2 VMs AMD (1 GB de RAM) ou 1 VM ARM Ampere A1 com 2 OCPUs e 12 GB de RAM (limite reduzido em agosto de 2026), 200 GB de disco e 10 TB de tráfego. É a opção mais confiável para o servidor online ficar sempre no ar sem pagar nada.

1. Crie a conta em <https://www.oracle.com/cloud/free/> (o cartão é usado só na verificação de identidade; não há cobrança dentro do limite Always Free).
2. Em **Compute → Instances → Create instance**, escolha **Ubuntu** e uma forma *Always Free Eligible* (ex.: `VM.Standard.E2.1.Micro`, mais fácil de conseguir que a ARM). Baixe a chave SSH, deixe o IP público marcado e crie a instância.
3. Em **Networking → VCN → Security List**, adicione regras de entrada (Ingress) TCP `80` e `443` para `0.0.0.0/0`.
4. Conecte por SSH (`ssh -i chave.key ubuntu@IP`), clone o repositório e rode o instalador:
   ```bash
   git clone https://github.com/SEU_USUARIO/SEU_REPO.git damas-brasil
   cd damas-brasil
   sudo bash deploy/install-ubuntu.sh
   # ou, com domínio próprio apontando para o IP:
   # sudo bash deploy/install-ubuntu.sh damas.seudominio.com
   ```
5. O script instala Node.js 22, copia o jogo para `/opt/damas-brasil`, guarda os dados em `/var/lib/damas-brasil/accounts.json`, cria o serviço systemd `damas-brasil` (reinicia sozinho, inicia com a VM) e configura o **Caddy** com HTTPS automático para `https://SEU_IP.sslip.io` (ou seu domínio). Ele imprime a URL no final; teste com `curl https://SUA_URL/health`.
6. No launcher, coloque essa URL em `serverUrl` no `config.json`.

Para atualizar o servidor depois: `git pull` na pasta clonada e rode `sudo bash deploy/install-ubuntu.sh` de novo (os dados em `/var/lib/damas-brasil` não são tocados).

> A Oracle pode recuperar VM Always Free considerada ociosa (CPU, rede e memória abaixo de ~20% por 7 dias). Um jogo com acessos normais não costuma cair nisso; se for usar pouco, prefira o Fly.io ou adicione um monitor de uptime gratuito (ex.: UptimeRobot) apontando para `/health`.

### Fly.io — 24/7 com US$ 5/mês inclusos

1. Crie a conta em <https://fly.io> (o plano Free dá US$ 1 sem cartão por 7 dias; com cartão, US$ 5 de uso todo mês). Instale a CLI: `winget install --id Fly-io.flyctl -e` (ou veja a documentação do Fly).
2. Na pasta do projeto:
   ```bash
   fly auth login
   fly launch --no-deploy --copy-config --name damas-brasil-seu-nome --region gru
   fly volumes create damas_data --region gru --size 1
   fly deploy
   ```
   O `fly.toml` já usa o `Dockerfile`, monta o volume persistente em `/data`, mantém a máquina ligada (`auto_stop_machines = "off"`) e força HTTPS.
3. Use a URL `https://damas-brasil-seu-nome.fly.dev` em `serverUrl`. Confira o gasto em **Billing**: um Machine `shared-cpu-1x` de 256 MB + volume de 1 GB custa cerca de US$ 2,34/mês, dentro dos US$ 5. Se passar do crédito, o Fly passa a cobrar do cartão — dá para colocar um limite de gastos no painel.

### Docker / outros PaaS (Northflank, Koyeb, Cloud Run, VPS)

```bash
docker compose up -d --build
# servidor em http://127.0.0.1:3000 com volume persistente "damas-data" em /data
```

O `Dockerfile` usa `node:22-alpine` e monta `/data` como volume; em qualquer PaaS de containers, exponha a porta `3000`, configure `ACCOUNTS_FILE=/data/accounts.json` e anexe um volume persistente em `/data`. Para HTTPS na frente do container, use o proxy da própria plataforma ou o `deploy/Caddyfile` de exemplo.

### Render — teste rápido (grátis, sem cartão)

1. Crie uma conta em <https://render.com> (pode entrar com GitHub) e um repositório no GitHub com o conteúdo desta pasta.
2. No painel do Render: **New → Blueprint** e selecione o repositório. O Render lê o `render.yaml` e cria o serviço `damas-brasil` no plano **free**.
   - Alternativa sem Blueprint: **New → Web Service**, runtime Node, build `npm install --omit=dev`, start `npm start`, health check `/health`.
3. Aguarde o deploy e use a URL gerada (ex.: `https://damas-brasil.onrender.com`). É essa URL que vai no link de convite.

> **Atenção às contas no Render (plano free):** o disco do Render free é efêmero — `data/accounts.json` sobrevive a reinícios comuns do processo, mas **é apagado quando o serviço dorme (15 min sem tráfego), é reimplantado ou recriado**. Para produção, use a Oracle Cloud Always Free ou o Fly.io (acima); no Render, só com Persistent Disk pago apontando para `/opt/render/project/src/data`.

Sem Git instalado na máquina: instale com `winget install --id Git.Git -e`, ou envie os arquivos pelo botão **Add file → Upload files** do GitHub. O GitHub não aceita upload de pastas vazias; envie a pasta `js/`, `css/` e os arquivos da raiz.

### Railway — passo a passo

1. Crie uma conta em <https://railway.com> e instale a CLI: `npm i -g @railway/cli`.
2. Na pasta do projeto: `railway login`, `railway init` e `railway up`. O Railway detecta o `package.json` e usa `npm start` (não precisa de Git).
3. Gere o domínio público em **Settings → Networking → Generate Domain**.

### Cloudflare Tunnel — link público imediato (sem conta)

Com o servidor local rodando (`npm start`), em outro terminal:

```bash
winget install --id Cloudflare.cloudflared -e
cloudflared tunnel --url http://localhost:3000
```

O `cloudflared` mostra uma URL `https://algo.trycloudflare.com` — compartilhe o link `https://algo.trycloudflare.com/?sala=CODIGO`. Funciona enquanto o PC estiver ligado; cada execução gera uma URL nova.

> Todas as opções acima falam WebSocket nativamente na mesma porta HTTPS do site, então o modo Online funciona sem configuração extra.

---

## PGN / PDN

O botão **Baixar PGN** (disponível no painel de ações e no modal de fim de partida) gera um arquivo `.pgn` no formato PDN (Portable Draughts Notation), por exemplo:

```pgn
[Event "Damas Brasil — Partida local"]
[Site "Damas Brasil"]
[Date "2026.12.28"]
[Round "-"]
[White "Brancas"]
[Black "Pretas"]
[Result "1-0"]
[GameType "26,W,8,8,A0,0"]
[Variant "Damas Brasileiras"]
[Rule "Captura obrigatoria; Lei da Maioria; dama voadora"]
[TimeControl "600+0"]
[Termination "Brancas vencem: Desistência"]

1. c3-b4 b6-a5 2. b4-c5 d6xb4 3. a3xc5 1-0
```

Lances de captura usam `x` e incluem todas as casas de pouso (ex.: `h8xd4xa7`), o que torna cada lance inequívoco; a coroação é implícita quando um homem termina o lance na última fileira (ex.: `g7-h8`).

---

## Estrutura do projeto

```
damas-brasileiras/
├── index.html          # marcação da página (home, jogo, modais)
├── css/styles.css      # estilo responsivo (tema escuro + dourado)
├── js/
│   ├── engine.js       # regras oficiais (UMD: navegador, Worker e Node)
│   ├── ai.js           # avaliação + busca alfa-beta, níveis da CPU e avaliação de todos os lances (UMD)
│   ├── ai-worker.js    # Web Worker que executa a IA
│   ├── analysis.js     # calculadora de lances: classificação pós-partida e modo Treinador (UMD)
│   ├── tactics.js      # Academia Tática: puzzles diários, Rush e ranking de treino (UMD)
│   ├── audio.js        # efeitos sonoros via Web Audio API (sem arquivos externos)
│   └── app.js          # interface: tabuleiro, relógios, CPU, online, análise, modais, PGN, tática, perfil e aparência
├── server.js           # servidor HTTP estático + API de contas/clube + WebSocket, sem dependências (também embutido no launcher)
├── lib/
│   └── club.js         # funções puras: ELO, estatísticas, histórico, ranking e temporadas (sem I/O)
├── launcher/           # Damas Brasil Launcher (Electron)
│   ├── main.js         # janela do launcher, servidor embutido, login, atualização automática, persistência
│   ├── preload.js      # API segura (contextBridge) para a tela do launcher
│   ├── game-preload.js # injeta conta + servidor remoto no jogo e monta a barra de janela nativa (app)
│   ├── index.html      # tela do launcher (login, novidades, Jogar, atualizações)
│   ├── launcher.css    # visual decorado (azul-marinho, madeira, dourado)
│   ├── launcher.js     # lógica da tela do launcher
│   ├── net.js          # validação/normalização da URL do servidor (puro, testável)
│   ├── news.json       # cartões de novidades
│   ├── assets/         # ícones do app
│   └── scripts/make-icon.js # gera ícones PNG/ICO e a arte lateral do instalador sem dependências
├── build/              # recursos do instalador (icon.ico/png, installerSidebar.bmp, license.txt)
├── deploy/             # servidor 24/7: install-ubuntu.sh (Oracle/Ubuntu), damas-brasil.service, Caddyfile
├── Dockerfile          # imagem do servidor de jogo (HTTP + WebSocket) com volume /data
├── docker-compose.yml  # servidor + volume persistente para VPS
├── fly.toml            # deploy 24/7 no Fly.io Free com volume persistente
├── render.yaml         # deploy de teste no Render (free)
├── .github/workflows/launcher-release.yml # build + publicação no GitHub Releases ao criar tag v*
├── data/               # criada em tempo de execução; guarda accounts.json (fora do Git)
├── dist/               # instaladores gerados por npm run dist (fora do Git)
├── tests/
│   ├── engine.test.js   # regras, promoção, maioria, empates, PDN
│   ├── ai.test.js       # IA devolve lances legais e respeita limites de tempo
│   ├── analysis.test.js # calculadora de lances, classificações, PDN e modo assíncrono
│   ├── club.test.js     # ELO, estatísticas, ranking, temporadas, perfil público, conquistas e tática
│   ├── tactics.test.js  # puzzles, Tática do Dia, Rush Tático e ranking de treino
│   ├── auth.test.js     # apelido único, senha, sessão persistente, CORS, rotas antigas removidas
│   ├── launcher-net.test.js # normalização de servidor, app nativo (preload/janela) e ausência de login social
│   └── server.test.js   # salas, lances, empates, desistência, revanche, reconexão, tempo, contas, clube
└── package.json
```

### Protocolo online (resumo)

- Endpoint WebSocket: `/ws` na mesma porta do HTTP.
- API de contas e clube: `POST /api/register`, `POST /api/login`, `GET /api/me`, `POST /api/logout`, `GET /api/ranking`, `GET /api/seasons`, `GET /api/tournaments`, `GET /api/club/me`, `GET /api/profile?nick=`, `GET /api/tactics/ranking`, `POST /api/tactics/submit`, `POST /api/friends/request`, `POST /api/friends/respond`, `POST /api/friends/remove`, `POST /api/tournaments/create`, `POST /api/tournaments/join`, `POST /api/tournaments/leave` (JSON; token em `Authorization: Bearer` ou no corpo).
- Cliente → servidor: `create`, `join`, `move`, `resign`, `offer-draw`, `draw-response`, `rematch`, `claim`, `leave`, `ping` (com `authToken` opcional em `create`/`join`), `auth` (token da conta), `queue-join`, `queue-leave`, `challenge-send`, `challenge-respond`, `challenge-cancel`.
- Servidor → cliente: `room-created`, `room-state`, `start`, `state`, `presence`, `draw-offer`, `draw-offer-sent`, `draw-declined`, `draw-declined-ack`, `rematch-offer`, `rematch-waiting`, `error`, `left`, `pong`, `auth-ok`, `presence-update`, `club-update`, `friend-request`, `friend-accepted`, `friend-declined`, `challenge`, `challenge-sent`, `challenge-answered`, `challenge-declined`, `challenge-cancelled`, `challenge-expired`, `queue-state`, `tournament-update`.
- `start`, `state` e `room-state` incluem `rated`, `origin` (`link`, `matchmaking`, `challenge` ou `tournament`), `ratings: { w, b }`, `tournamentId`/`tournamentName`; ao terminar, `state` traz `ratingChanges: { w, b }` (ou `null`) com `ratingBefore`, `ratingAfter` e `delta`.
- Endpoint auxiliar `GET /health` para verificação de disponibilidade.
- Salas expiram após 10 minutos sem jogadores conectados.

---

## Limitações conhecidas

- As salas online são mantidas em memória no processo Node (sem banco de dados); reiniciar o servidor perde as partidas em andamento.
- As contas e os dados do clube (ELO, histórico, amigos, temporadas e torneios) ficam em um arquivo JSON local (`data/accounts.json`), sem banco de dados. Em hospedagens com disco efêmero (como o plano free do Render), eles se perdem quando o serviço dorme ou é reimplantado — veja a nota em **Hospedagem gratuita**. No launcher, os dados ficam em `%APPDATA%\Damas Brasil\data` com backup diário e sobrevivem às atualizações. Não há recuperação de senha por e-mail nem espectadores. Desafios e partidas de torneio exigem que os dois jogadores estejam conectados ao jogo.
- O login é somente por apelido + senha. A unicidade de apelido compara maiúsculas/minúsculas, mas não remove acentos (ex.: `Joao` e `João` são apelidos distintos). Contas antigas criadas apenas com Google (sem senha) não conseguem mais entrar; crie uma conta nova com apelido e senha.
- O servidor não implementa TLS nem limite de taxa de requisições por conta própria; para produção, coloque-o atrás de um proxy reverso (HTTPS) e, se necessário, de um limitador. O launcher fala com o servidor local por `http://localhost` (porta livre) e aceita servidor remoto HTTPS no `config.json`. A API usa CORS aberto (`*`) porque a autenticação é por token Bearer, sem cookies.
- O launcher não tem servidor de atualizações próprio: é preciso publicar os arquivos gerados (`DamasBrasil-Setup-*.exe`, `latest.yml`, `.blockmap`) no GitHub Releases ou em outro feed HTTP configurado.
- O relógio não tem incremento por lance (tempo fixo por lado).
