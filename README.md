# Print Kiosk System

ระบบตู้บริการพิมพ์เอกสารอัตโนมัติ (Self-Service Print Kiosk) รองรับการอัปโหลดเอกสาร, วิเคราะห์หน้าสี/ขาวดำ/หน้าว่าง, คำนวณราคา, ชำระเงินผ่าน PromptPay QR, จัดการคิวแอดมิน และสั่งพิมพ์ออกเครื่องพิมพ์ USB ผ่าน Raspberry Pi (CUPS)

---

## โครงสร้างโปรเจค

- `backend/` — FastAPI Backend, ระบบวิเคราะห์ไฟล์ PDF/Office/รูปภาพ (`pymupdf`, `numpy`, `pillow`), เชื่อมต่อ PostgreSQL และ MinIO S3
- `frontend/` — React + Vite + Tailwind CSS (หน้าผู้ใช้ `/` และหน้าแอดมิน `/admin`)
- `raspberry_pi/` — Pi Agent (`pi_agent.py`) และสคริปต์ติดตั้ง (`install_pi.sh`) สำหรับสั่งพิมพ์ผ่าน CUPS บน Raspberry Pi
- `docker-compose.yml` — สำหรับรัน MinIO ในโหมดพัฒนา
- `docker-compose.pi.yml` — สำหรับ Deploy ทั้งระบบ (PostgreSQL + MinIO + Backend + Frontend Nginx) ลง Raspberry Pi 4 B

---

## การติดตั้งและใช้งาน (Docker บน Raspberry Pi 4 B)

1. Build ไฟล์ Frontend:
   ```bash
   cd frontend
   npm install
   npm run build
   ```
2. รันระบบทั้งหมดด้วย Docker Compose:
   ```bash
   docker-compose -f docker-compose.pi.yml up -d --build
   ```
3. ติดตั้ง Pi Agent และ CUPS บน Raspberry Pi (ดูรายละเอียดใน [raspberry_pi/README_PI.md](raspberry_pi/README_PI.md)):
   ```bash
   cd raspberry_pi
   sudo bash install_pi.sh
   ```

---

## การเข้าใช้งาน

- **หน้าลูกค้า:** `http://<IP-หรือ-Hostname>` (เช่น `http://printer.local`)
- **หน้าแอดมิน:** `http://<IP-หรือ-Hostname>/admin` (PIN เริ่มต้น: `123456`)
- **จัดการเครื่องพิมพ์ (CUPS):** `http://<IP-หรือ-Hostname>:631`
