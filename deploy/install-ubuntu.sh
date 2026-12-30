#!/usr/bin/env bash
# Instala o Damas Brasil como serviço 24/7 numa VM Ubuntu/Debian (testado para Oracle Cloud Always Free).
#
# Uso, dentro da pasta do projeto (com git clone feito na VM):
#   sudo bash deploy/install-ubuntu.sh                    # usa https://SEU_IP.sslip.io
#   sudo bash deploy/install-ubuntu.sh damas.seudominio.com   # usa seu domínio (DNS apontando para a VM)
#
# O que ele faz:
#   - instala Node.js 22 (NodeSource) se necessário
#   - copia o site/servidor para /opt/damas-brasil
#   - guarda contas/clube em /var/lib/damas-brasil/accounts.json (fora do código, sobrevive a updates)
#   - cria o serviço systemd "damas-brasil" (inicia sozinho e reinicia se cair)
#   - instala o Caddy como proxy HTTPS automático (portas 80/443)
set -euo pipefail

APP_DIR=/opt/damas-brasil
DATA_DIR=/var/lib/damas-brasil
SERVICE_USER=damas
DOMAIN="${1:-}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ "$(id -u)" -ne 0 ]; then
  echo "Rode com sudo: sudo bash deploy/install-ubuntu.sh [dominio]" >&2
  exit 1
fi

echo "==> Instalando Node.js 22 (se necessário)"
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
  if [ "${MAJOR:-0}" -ge 22 ]; then NEED_NODE=0; fi
fi
if [ "$NEED_NODE" -eq 1 ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y curl ca-certificates gnupg
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> Copiando arquivos para $APP_DIR"
mkdir -p "$APP_DIR" "$DATA_DIR"
cp -r "$REPO_DIR/index.html" "$REPO_DIR/server.js" "$REPO_DIR/package.json" "$REPO_DIR/manifest.webmanifest" "$REPO_DIR/sw.js" "$REPO_DIR/offline.html" "$APP_DIR/"
rm -rf "$APP_DIR/css" "$APP_DIR/js" "$APP_DIR/lib" "$APP_DIR/icons"
cp -r "$REPO_DIR/css" "$REPO_DIR/js" "$REPO_DIR/lib" "$REPO_DIR/icons" "$APP_DIR/"

if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
fi
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"
chown -R root:root "$APP_DIR"

echo "==> Criando serviço systemd"
cat > /etc/systemd/system/damas-brasil.service <<EOF
[Unit]
Description=Damas Brasil (servidor de jogo online)
After=network.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=ACCOUNTS_FILE=$DATA_DIR/accounts.json
ExecStart=/usr/bin/env node server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now damas-brasil
systemctl restart damas-brasil
sleep 1
systemctl --no-pager --lines=5 status damas-brasil || true

echo "==> Instalando Caddy (HTTPS automático)"
if ! command -v caddy >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

if [ -z "$DOMAIN" ]; then
  IP="$(curl -4 -fsS https://api.ipify.org || true)"
  if [ -z "$IP" ]; then echo "Não consegui descobrir o IP público; passe o domínio como argumento." >&2; exit 1; fi
  DOMAIN="${IP}.sslip.io"
fi

cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
  encode zstd gzip
  reverse_proxy 127.0.0.1:3000
}
EOF
systemctl enable --now caddy
systemctl reload caddy

echo "==> Liberando TCP 80 e 443 no firewall da VM"
# Oracle Cloud Ubuntu images trazem regras de iptables bloqueando 80/443 por padrão.
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow 80/tcp || true
  ufw allow 443/tcp || true
fi
if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-service=http || true
  firewall-cmd --permanent --add-service=https || true
  firewall-cmd --reload || true
fi
if command -v iptables >/dev/null 2>&1; then
  iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport 80 -j ACCEPT || true
  iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport 443 -j ACCEPT || true
  if command -v netfilter-persistent >/dev/null 2>&1; then
    netfilter-persistent save || true
  elif command -v apt-get >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent >/dev/null 2>&1 || true
    command -v netfilter-persistent >/dev/null 2>&1 && netfilter-persistent save || true
  fi
fi

echo
echo "Pronto! Endereço público: https://$DOMAIN"
echo "Teste: curl -fsS https://$DOMAIN/health"
echo "Abra as portas TCP 80 e 443 na rede/security list do provedor (na Oracle: VCN -> Security List -> Ingress Rules)."
echo "Acesse https://$DOMAIN no navegador e instale o site como aplicativo (PWA) se quiser jogar offline."
