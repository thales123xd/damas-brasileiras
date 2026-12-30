# Imagem do servidor de jogo do Damas Brasil (HTTP + WebSocket, sem dependências npm).
# Funciona em qualquer host de containers (Fly.io, Northflank, Koyeb, Cloud Run, VPS...).
FROM node:22-alpine

WORKDIR /app

# Só o necessário para o site (inclui os arquivos do PWA offline).
COPY index.html server.js package.json manifest.webmanifest sw.js offline.html ./
COPY css ./css
COPY js ./js
COPY lib ./lib
COPY icons ./icons

# Contas, sessões e clube ficam neste arquivo. Monte um volume persistente em /data
# (docker-compose.yml e fly.toml já fazem isso).
ENV NODE_ENV=production \
    PORT=3000 \
    ACCOUNTS_FILE=/data/accounts.json

# Roda como root dentro do container para conseguir gravar em volumes montados por
# qualquer PaaS (Fly.io, Northflank etc.), que normalmente chegam com dono root.
RUN mkdir -p /data

VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
