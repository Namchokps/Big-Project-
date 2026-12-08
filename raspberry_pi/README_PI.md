# คู่มือติดตั้ง Print Kiosk Agent บน Raspberry Pi 4 Model B

## ขั้นตอนที่ 1: ลง OS ลง SD Card (ทำบน Windows)
1. เปิดโปรแกรม **Raspberry Pi Imager**
2. **Choose Device:** เลือก `Raspberry Pi 4`
3. **Choose OS:** เลือก `Raspberry Pi OS (other)` -> **`Raspberry Pi OS Lite (64-bit)`** (ตัวเบา ไม่มี GUI)
4. **Choose Storage:** เลือก SD Card ที่ต่อไว้
5. กด **Next** -> **Edit Settings**:
   - ตั้ง **Hostname** (เช่น `printkiosk-pi`)
   - ตั้ง **Username / Password** (เช่น `pi` / รหัสผ่านของคุณ)
   - ตั้งค่า **Wi-Fi** (SSID + Password + Country `TH`)
   - แท็บ **Services**: เปิด **Enable SSH** (Use password authentication)
6. กด **Save** และ **Yes** เพื่อ Flash ลง SD Card

---

## ขั้นตอนที่ 2: นำโค้ดลง Pi และติดตั้งอัตโนมัติ
1. เสียบ SD Card เข้า Raspberry Pi 4 B แล้วเปิดเครื่อง (รอประมาณ 1-2 นาที)
2. เปิด PowerShell บน Windows แล้วคัดลอกโฟลเดอร์ `raspberry_pi` ไปที่ Pi:
   ```powershell
   scp -r c:\Users\tyxm\Desktop\Big-Project\raspberry_pi pi@printkiosk-pi.local:~/
   ```
3. SSH เข้าไปที่ Pi แล้วรันสคริปต์ติดตั้ง:
   ```bash
   ssh pi@printkiosk-pi.local
   cd ~/raspberry_pi
   sudo bash install_pi.sh
   ```
   *(สคริปต์จะถาม URL ของ Backend เช่น `http://192.168.1.100:8000`, `AGENT_SECRET` และชื่อเครื่องพิมพ์)*

---

## ขั้นตอนที่ 3: เพิ่มเครื่องพิมพ์ USB ใน CUPS
1. เสียบสาย USB เครื่องพิมพ์เข้ากับ Raspberry Pi 4 B
2. เปิดเบราว์เซอร์ไปที่ `http://printkiosk-pi.local:631` (หรือใช้ IP ของ Pi)
3. ไปที่ **Administration** -> **Add Printer** (ล็อกอินด้วย user/pass ของ Pi)
4. เลือกเครื่องพิมพ์ USB ที่เจอ แล้วตั้งชื่อให้ตรงกับ `PRINTER_NAME` (ค่าเริ่มต้นคือ `kiosk_printer`)

---

## คำสั่งเช็กสถานะบน Pi
- ดู log การทำงานของ Agent:
  ```bash
  sudo journalctl -u printkiosk-agent -f
  ```
- เช็กสถานะเครื่องพิมพ์:
  ```bash
  lpstat -p kiosk_printer
  ```
