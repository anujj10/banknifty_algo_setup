#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${1:-/opt/banknifty}"
SERVICE_NAME="banknifty-ui"

cd "$APP_DIR"

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git python3 python3-venv python3-pip build-essential ufw

if [[ "$(swapon --show | wc -l)" -eq 0 ]]; then
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q "/swapfile" /etc/fstab || echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

python3 -m venv "$APP_DIR/.venv"
"$APP_DIR/.venv/bin/python" -m pip install --upgrade pip
"$APP_DIR/.venv/bin/python" -m pip install -r "$APP_DIR/algo_bot/requirements.txt"

npm install
npm run build

cat > /etc/systemd/system/${SERVICE_NAME}.service <<SERVICE
[Unit]
Description=Bank Nifty Algo UI
After=network.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=BOT_PYTHON=${APP_DIR}/.venv/bin/python
EnvironmentFile=-${APP_DIR}/algo_bot/control.env
ExecStart=/bin/bash -lc 'npm run start -- -H "\${PUBLIC_UI_HOST:-127.0.0.1}" -p 3000'
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
SERVICE

systemctl daemon-reload
systemctl enable ${SERVICE_NAME}
systemctl restart ${SERVICE_NAME}

ufw allow OpenSSH >/dev/null || true
if [[ -f "${APP_DIR}/algo_bot/control.env" ]] && grep -q "^PUBLIC_UI_HOST=0.0.0.0" "${APP_DIR}/algo_bot/control.env"; then
  ufw allow 3000/tcp >/dev/null || true
fi
ufw --force enable >/dev/null || true

systemctl --no-pager --full status ${SERVICE_NAME} || true
