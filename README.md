# Damas Brasil — site de damas brasileiras online

Site completo (e instalável como PWA) para jogar **damas brasileiras de 64 casas** com as regras oficiais: captura obrigatória, Lei da Maioria, dama voadora, coroação e vitória por bloqueio/peças. Roda em qualquer navegador, no PC ou no celular, sem instalar nada — e pode ser instalado como aplicativo para jogar offline.

O projeto não tem dependências npm de runtime: basta **Node.js 18+** para rodar o servidor HTTP + WebSocket (`server.js`).

## Funcionalidades

### Jogo
- Motor oficial de damas brasileiras de 64 casas (`js/engine.js`), com validação de lances, capturas em cadeia, Lei da Maioria, dama voadora, coroação, empates e PGN/PDN (GameType 26).
- **Local** no mesmo aparelho, com desfazer e relógio.
- **Contra a CPU** em cinco níveis: Fácil, Médio, Difícil, Mestre e **Treinador** (avalia cada lance seu, com dicas e classificação dos erros).
- **Online em tempo real** por WebSocket: sala por link/código, partida ranqueada com ELO (matchmaking), desafios entre amigos e torneios do clube.
- Tempos de jogo: 1, 3, 5, 10, 15, 30 minutos ou sem limite.
- Aparência do tabuleiro: 4 temas (Clássico, Madeira, Oceano, Contraste) e coordenadas opcionais.
- Análise pós-partida (calculadora de lances, classificação de lances) e sons.

### Novidades do site
- **PWA / offline**: `manifest.webmanifest`, service worker (`sw.js`), página `offline.html`, ícones em `icons/` e botão **Instalar**. O jogo local, a CPU, as lições e o progresso funcionam sem internet; o online volta quando a conexão retorna.
- **Academia de Lições (Aprender)**: 6 lições interativas com 12 passos no tabuleiro (captura obrigatória, Lei da Maioria, dama voadora, coroação, cadeias de captura e finais), com dica, ver solução, avanço salvo no navegador e correção imediata.
- **Lobby público**: salas marcadas como públicas aparecem na página inicial para qualquer jogador entrar (aguardando adversário) ou assistir (em andamento). É possível criar sala privada desmarcando a opção.
- **Espectadores**: assista a qualquer sala pública em tempo real, com relógio, lances, status e contagem de quem está assistindo. Espectadores não jogam nem propõem empate.
- **Chat da sala**: jogadores e espectadores conversam durante a partida (até 60 mensagens guardadas na sala, limite de 240 caracteres e intervalo mínimo entre mensagens).
- **Desempenho local**: estatísticas de partidas (vitórias/derrotas/empates, aproveitamento, online, CPU, por nível), histórico das últimas partidas, ofensiva (dias seguidos), missões diárias e conquistas locais — tudo no `localStorage`, sem precisar de conta. Dá para zerar o progresso local.
- **Atalhos do app**: o manifest inclui atalhos para `?acao=cpu`, `?acao=tatica` e `?acao=aprender` (também `?acao=local`).

### Clube e contas
- Conta por **apelido + senha** (sem login social; senha com hash scrypt + sal e sessão por token Bearer).
- Ranking e temporadas, perfil público com histórico, conquistas, honras e títulos, amigos (pedidos/aceite/remoção), desafios online e torneios.
- **Academia Tática**: Tática do Dia (3 desafios), Rush Tático de 3 minutos e ranking de treino.
- Persistência em um único JSON (`data/accounts.json` por padrão), com backup e gravação atômica.

## Rodar localmente

Requisitos: Node.js 18 ou superior. Não há `npm install` necessário (o `package-lock.json` existe só para metadados).

```bash
npm start            # inicia em http://localhost:3000
npm test             # roda a suíte de testes (node --test tests/)
```

Variáveis de ambiente do servidor:

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `PORT` (ou `SERVER_PORT`) | `3000` | Porta HTTP/WebSocket (aceita também `SERVER_PORT`, usado por Bot-Hosting/HidenCloud) |
| `HOST` | `0.0.0.0` | Interface de escuta |
| `ACCOUNTS_FILE` | `data/accounts.json` | Arquivo JSON de contas, clube, ELO, torneios e sessões |
| `MIN_TIME_CONTROL` | `60` | Tempo mínimo (s) aceito em salas online |
| `CLAIM_MS` | `8000` | Espera (ms) para encerrar partida por desconexão do adversário |

### Contas no SSD / outra pasta

Aponte o servidor para o arquivo de contas onde quiser (inclusive num SSD), por variável de ambiente ou argumento:

```bash
ACCOUNTS_FILE="D:\DamasBrasil\accounts.json" npm start
node server.js --accounts-file "D:\DamasBrasil\accounts.json"
```

O servidor cria a pasta se não existir e mantém backups ao lado do arquivo. Assim, contas, ELO e clube sobrevivem a atualizações do site.

## PWA e modo offline

- Sirva o site por **HTTPS** (ou `localhost`) para o service worker ser registrado; em `http://` fora de localhost o jogo funciona, mas sem cache offline.
- O service worker guarda os arquivos do jogo em cache (`damas-brasil-v3.0.0`) e nunca intercepta `/api/*`, `/health` ou `/ws`.
- Para atualizar o cache após mudar arquivos do jogo, incremente `VERSION` em `sw.js` (e os `?v=` no `index.html`).
- No celular/desktop, use o botão **Instalar** ou “Adicionar à tela inicial”.

## Protocolo WebSocket (`/ws`)

Mensagens JSON. Além das mensagens de partida já existentes (`create`, `join`, `move`, `resign`, `offer-draw`, `draw-response`, `rematch`, `claim`, `leave`, `auth`, `queue-join`/`queue-leave`, `challenge-*`), o servidor aceita:

| Cliente → servidor | Resposta / efeito |
| --- | --- |
| `{ "type": "lobby" }` | `{ "type": "lobby", "rooms": [...] }` com salas públicas abertas (`code`, `status`, `timeControl`, `host`, `guest`, `rated`, `spectators`, `connected`) |
| `{ "type": "spectate", "code": "ABC12" }` | `{ "type": "spectating", ..., "state", "clocks", "names", "chat", "spectators" }`; depois recebe `state`/`presence`/`start` com `spectating: true` e o chat |
| `{ "type": "chat", "text": "..." }` | `{ "type": "chat", "from", "color", "spectator", "text", "at" }` para jogadores e espectadores da sala |
| `{ "type": "create", "timeControl": 300, "public": true }` | `room-created` traz `public`; `public: false` esconde a sala do lobby |
| `{ "type": "leave" }` | Sai da sala ou deixa de assistir; espectadores recebem `sem-sala` se a sala for encerrada |

Espectadores contam como presença para a limpeza de salas (uma partida assistida não é descartada) e recebem `presence` com a contagem `spectators`.

## Hospedagem

O servidor é um único processo Node sem dependências. Opções prontas no repositório:

- **VPS / Oracle Cloud Always Free**: `deploy/install-ubuntu.sh` instala Node, cria o serviço systemd e configura Caddy com HTTPS automático. Também estão em `deploy/` o `damas-brasil.service` e o `Caddyfile`.
- **Docker / Fly.io**: `Dockerfile`, `docker-compose.yml` e `fly.toml`. Use um volume persistente em `/data` (o compose e o fly já configuram `ACCOUNTS_FILE=/data/accounts.json`).
- **Render**: `render.yaml` (lembre-se de anexar disco persistente; o disco free é efêmero).
- Para jogar com amigos na mesma rede local, rode `npm start` e acesse `http://SEU-IP:3000`; para fora da rede, use um host acima ou redirecionamento/VPN (HTTPS é recomendado para o PWA e obrigatório para clipboard em alguns navegadores).

As contas e o clube ficam no arquivo JSON apontado por `ACCOUNTS_FILE`. Em hospedagens com disco efêmero, monte um volume persistente para não perder os dados em reinícios/deploys.

### Oracle Cloud Always Free (passo a passo)

1. Crie uma conta em `cloud.oracle.com` (Always Free). Crie uma instância **VM.Standard.A1.Flex** (ou **VM.Standard.E2.1.Micro**) com **Ubuntu 22.04/24.04**; baixe ou cadastre uma chave SSH pública.
2. Na VCN da instância, abra em **Security List → Ingress Rules**: TCP `80` e TCP `443` para `0.0.0.0/0` (a porta 22 já vem aberta para SSH).
3. Do Windows (ou Linux), com o repositório atualizado, rode:
   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\deploy-oracle.ps1 -Ip SEU_IP_PUBLICO
   # ou com domínio próprio:
   powershell -ExecutionPolicy Bypass -File deploy\deploy-oracle.ps1 -Ip SEU_IP_PUBLICO -Domain damas.seudominio.com
   ```
   O script envia os arquivos versionados por `scp` e executa `deploy/install-ubuntu.sh`: instala Node 22, copia o site para `/opt/damas-brasil`, guarda contas em `/var/lib/damas-brasil/accounts.json`, cria o serviço systemd `damas-brasil`, instala o Caddy (HTTPS automático) e libera 80/443 no firewall da VM (iptables/ufw/firewalld).
4. Sem domínio próprio, o endereço é `https://SEU_IP_PUBLICO.sslip.io` (HTTPS válido). Teste com `curl https://SEU_IP_PUBLICO.sslip.io/health`.
5. Para atualizar depois: rode o mesmo `deploy-oracle.ps1` novamente (os dados em `/var/lib/damas-brasil` são preservados).

Observação: a Oracle pode recolher instâncias Always Free consideradas ociosas (política de 7 dias com uso baixo de CPU/rede/memória). Se quiser reduzir esse risco, mantenha algum tráfego/uso leve na VM ou use a instância para outros serviços pequenos. Em contas Always Free, o tráfego de saída tem 10 TB/mês.

## Estrutura

```
├── index.html              # interface completa (jogo, aprender, tática, clube, regras, progresso)
├── server.js               # servidor HTTP estático + API REST de contas/clube + WebSocket (sem dependências)
├── css/styles.css          # estilos
├── js/
│   ├── engine.js           # regras oficiais de damas brasileiras (64 casas)
│   ├── ai.js               # IA (5 níveis) e worker (ai-worker.js)
│   ├── analysis.js         # análise de lances/tática
│   ├── audio.js            # efeitos sonoros
│   ├── tactics.js          # Academia Tática: Tática do Dia, Rush e estatísticas
│   ├── lessons.js          # Academia de Lições (Aprender)
│   ├── progress.js         # desempenho local, missões diárias, conquistas e ofensiva
│   └── app.js              # interface, PWA, lobby, espectadores, chat
├── icons/                  # ícones do PWA
├── manifest.webmanifest    # manifest do PWA
├── sw.js                   # service worker (cache offline)
├── offline.html            # página de fallback offline
├── tests/                  # testes automatizados (node --test)
├── deploy/                 # script/systemd/Caddy para VPS
├── Dockerfile, docker-compose.yml, fly.toml, render.yaml
└── lib/                    # módulos auxiliares do servidor, se houver
```

## Testes

```bash
npm test
```

Suíte atual: **80 testes** cobrindo motor/IA, Tática, contas/clube/ELO, torneios, WebSocket (salas, reconexão, empate, revanche, lobby público, espectadores, chat), lições, progresso local e PWA/arquivos estáticos.

## Limitações e segurança

- Não há recuperação de senha por e-mail; contas são apelido + senha.
- O servidor não implementa TLS nem rate limit HTTP próprio: em produção, use HTTPS atrás de um proxy reverso (Caddy/nginx/plataforma) e, se necessário, um limitador.
- A API usa CORS aberto (`*`) porque a autenticação é por token Bearer, sem cookies; as rotas antigas de login social (`/api/auth/google`, `/api/auth/providers`) respondem `404`.
- O chat tem limites básicos (240 caracteres, 400 ms entre mensagens, histórico curto por sala) e sanitização de caracteres de controle; não há moderação automática de conteúdo.
- O modo offline cobre o jogo local, CPU, lições e progresso; partidas online, clube, tática sincronizada e perfil público precisam do servidor.
- Contas/dados ficam em `ACCOUNTS_FILE`; faça backup desse arquivo (o servidor já mantém cópias em `backups/`).
