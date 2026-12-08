#!/usr/bin/env bash
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "กรุณารันสคริปต์นี้ด้วย sudo: sudo bash install_pi.sh"
  exit 1
fi

APP_DIR="/opt/printkiosk-agent"
ENV_FILE="/etc/default/printkiosk-agent"
SERVICE_FILE="/etc/systemd/system/printkiosk-agent.service"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=== 1. อัปเดตแพ็กเกจและติดตั้ง CUPS + Python ==="
apt-get update
apt-get install -y python3-venv python3-pip cups cups-client

# อนุญาตให้เข้าหน้าเว็บ CUPS จากเครื่องอื่นในวง LAN เพื่อแอดเครื่องพิมพ์ได้
cupsctl --remote-admin --remote-any --share-printers || true
systemctl enable --now cups

# เพิ่ม user ปกติเข้ากลุ่ม lpadmin
TARGET_USER="${SUDO_USER:-pi}"
if id "$TARGET_USER" &>/dev/null; then
  usermod -aG lpadmin "$TARGET_USER" || true
fi

echo "=== 2. ติดตั้ง Print Kiosk Pi Agent ==="
mkdir -p "$APP_DIR"
cp "$SCRIPT_DIR/pi_agent.py" "$APP_DIR/pi_agent.py"
cp "$SCRIPT_DIR/requirements.txt" "$APP_DIR/requirements.txt"

python3 -m venv "$APP_DIR/venv"
"$APP_DIR/venv/bin/pip" install --upgrade pip
"$APP_DIR/venv/bin/pip" install -r "$APP_DIR/requirements.txt"

echo "=== 3. ตั้งค่า Environment ==="
if [[ ! -f "$ENV_FILE" ]]; then
  read -rp "ใส่ URL ของ Backend (เช่น http://192.168.1.100:8000): " INPUT_URL
  read -rp "ใส่ AGENT_SECRET (ค่าเริ่มต้น pi-secret-key-change-me): " INPUT_SECRET
  read -rp "ใส่ชื่อเครื่องพิมพ์ใน CUPS (ค่าเริ่มต้น kiosk_printer): " INPUT_PRINTER

  cat > "$ENV_FILE" <<EOF
KIOSK_SERVER_URL=${INPUT_URL:-http://192.168.1.100:8000}
PI_AGENT_SECRET=${INPUT_SECRET:-pi-secret-key-change-me}
PRINTER_NAME=${INPUT_PRINTER:-kiosk_printer}
AGENT_ID=raspberry-pi-4
EOF
  chmod 600 "$ENV_FILE"
else
  echo "พบไฟล์ $ENV_FILE อยู่แล้ว ข้ามการสร้างใหม่"
fi

echo "=== 4. สร้าง systemd service ให้รันอัตโนมัติตอนเปิดเครื่อง ==="
cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=Print Kiosk Raspberry Pi Agent
After=network-online.target cups.service
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=$ENV_FILE
ExecStart=$APP_DIR/venv/bin/python -u $APP_DIR/pi_agent.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now printkiosk-agent

echo ""
echo "=== ติดตั้งเสร็จสมบูรณ์! ==="
echo "ดู log การทำงาน: sudo journalctl -u printkiosk-agent -f"
echo "จัดการเครื่องพิมพ์ CUPS ได้ที่: http://$(hostname -I | awk '{print $1}'):631"
