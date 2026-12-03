import os
import platform
import subprocess
import tempfile
import time
import requests

# ตั้งค่า URL ของเซิร์ฟเวอร์เว็บไซต์หลัก และรหัสลับให้ตรงกับไฟล์ backend/.env
SERVER_URL = os.getenv("KIOSK_SERVER_URL", "http://192.168.1.100:8000")
AGENT_SECRET = os.getenv("PI_AGENT_SECRET", "pi-secret-key-change-me")
PRINTER_NAME = os.getenv("PRINTER_NAME", "kiosk_printer")
AGENT_ID = os.getenv("AGENT_ID", "raspberry-pi-4")


def check_cups_printer() -> tuple[bool, str, list[str]]:
    """ตรวจสอบสถานะเครื่องพิมพ์จริงผ่าน CUPS บน Raspberry Pi (Linux)"""
    if platform.system().lower() != "linux":
        return True, "", []
    try:
        res = subprocess.run(
            ["lpstat", "-p", PRINTER_NAME],
            capture_output=True,
            text=True,
            timeout=5,
        )
        output = (res.stdout + " " + res.stderr).lower()
        if res.returncode != 0 or "disabled" in output or "offline" in output:
            if "jam" in output:
                return False, "media-jam", ["media-jam-error"]
            if "empty" in output or "out of paper" in output:
                return False, "media-empty", ["media-empty-error"]
            return False, "offline", ["offline-report"]
        return True, "", []
    except Exception as exc:
        return False, "offline", [str(exc)]


def print_pdf_via_usb(pdf_path: str, copies: int, color_mode: str) -> str:
    """สั่งพิมพ์ไฟล์ PDF ออกทางสาย USB ด้วยคำสั่ง lp ของ CUPS"""
    if platform.system().lower() != "linux":
        # กรณีรันทดสอบสคริปต์นี้บน Windows PC ก่อนย้ายลงบอร์ดจริง
        time.sleep(4)
        return f"win-print-{int(time.time())}"

    color_opt = " Gray" if color_mode == "mono" else "RGB"
    cmd = [
        "lp",
        "-d",
        PRINTER_NAME,
        "-n",
        str(copies),
        "-o",
        f"ColorModel={color_opt}",
        "-o",
        "fit-to-page",
        pdf_path,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip() or "CUPS lp command failed")
    return res.stdout.strip()


def run_agent():
    headers = {"X-Agent-Secret": AGENT_SECRET}
    print(f"[Pi Agent] กำลังรอรับคำสั่งพิมพ์จาก {SERVER_URL} -> เครื่องพิมพ์ {PRINTER_NAME}")

    while True:
        try:
            online, fault, reasons = check_cups_printer()
            resp = requests.post(
                f"{SERVER_URL}/api/agent/poll",
                json={
                    "agent_id": AGENT_ID,
                    "online": online,
                    "fault": fault,
                    "reasons": reasons,
                },
                headers=headers,
                timeout=10,
            )
            resp.raise_for_status()
            job = resp.json().get("job")

            if job:
                order_id = job["order_id"]
                copies = job["copies"]
                color_mode = job["color_mode"]
                print(f"[Pi Agent] รับงานพิมพ์ใหม่: {order_id} ({copies} ชุด, โหมด {color_mode})")

                tmp_fd, tmp_path = tempfile.mkstemp(suffix=".pdf", prefix=f"kiosk_{order_id}_")
                os.close(tmp_fd)
                try:
                    # 1. ดาวน์โหลดไฟล์ PDF ลง /tmp ชั่วคราว
                    pdf_res = requests.get(
                        f"{SERVER_URL}/api/agent/orders/{order_id}/pdf",
                        headers=headers,
                        timeout=30,
                    )
                    pdf_res.raise_for_status()
                    with open(tmp_path, "wb") as f:
                        f.write(pdf_res.content)

                    requests.post(
                        f"{SERVER_URL}/api/agent/orders/{order_id}/status",
                        json={"progress_pct": 65, "state": "printing"},
                        headers=headers,
                        timeout=10,
                    )

                    # 2. สั่งพิมพ์ออกเครื่องพิมพ์ USB
                    cups_job = print_pdf_via_usb(tmp_path, copies, color_mode)

                    # 3. แจ้งกลับเว็บไซต์ว่าพิมพ์เสร็จสมบูรณ์
                    requests.post(
                        f"{SERVER_URL}/api/agent/orders/{order_id}/status",
                        json={"backend_job_id": cups_job, "progress_pct": 100, "state": "completed"},
                        headers=headers,
                        timeout=10,
                    )
                    print(f"[Pi Agent] พิมพ์สำเร็จ: {order_id} ({cups_job})")
                except Exception as job_err:
                    print(f"[Pi Agent] พิมพ์ล้มเหลว {order_id}: {job_err}")
                    requests.post(
                        f"{SERVER_URL}/api/agent/orders/{order_id}/status",
                        json={"progress_pct": 0, "state": "failed", "reason": str(job_err)},
                        headers=headers,
                        timeout=10,
                    )
                finally:
                    # 4. ลบไฟล์ PDF ชั่วคราวทิ้งทันที ป้องกันพื้นที่ Raspberry Pi เต็ม
                    if os.path.exists(tmp_path):
                        os.unlink(tmp_path)
                        print(f"[Pi Agent] ลบไฟล์ชั่วคราวเรียบร้อย: {tmp_path}")

        except Exception as e:
            print(f"[Pi Agent] รอการเชื่อมต่อเซิร์ฟเวอร์... ({e})")

        time.sleep(2)


if __name__ == "__main__":
    run_agent()
