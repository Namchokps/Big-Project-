from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(prefix="/api/kiosk", tags=["Kiosk Heartbeat"])

HEARTBEAT_TIMEOUT_SECONDS = 30

kiosk_state = {
    "kiosk_id": "pi-kiosk-01",
    "last_seen": None,
    "printer_ready": False,
    "printer_detail": "ยังไม่ได้รับสัญญาณจาก Raspberry Pi",
}


class HeartbeatPayload(BaseModel):
    kiosk_id: str = "pi-kiosk-01"
    printer_ready: bool = True
    printer_detail: Optional[str] = "เครื่องพิมพ์พร้อมใช้งาน"


@router.post("/heartbeat")
def receive_heartbeat(payload: HeartbeatPayload):
    now = datetime.now(timezone.utc)
    kiosk_state["kiosk_id"] = payload.kiosk_id
    kiosk_state["last_seen"] = now
    kiosk_state["printer_ready"] = payload.printer_ready
    kiosk_state["printer_detail"] = payload.printer_detail or "เครื่องพิมพ์พร้อมใช้งาน"
    return {"status": "ok", "received_at": now.isoformat()}


@router.get("/status")
def get_kiosk_status():
    last_seen: Optional[datetime] = kiosk_state["last_seen"]
    if last_seen is None:
        return {
            "kiosk_id": kiosk_state["kiosk_id"],
            "online": False,
            "printer_ready": False,
            "ready_for_service": False,
            "seconds_since_last_seen": None,
            "last_seen": None,
            "printer_detail": kiosk_state["printer_detail"],
        }

    diff_seconds = int((datetime.now(timezone.utc) - last_seen).total_seconds())
    is_online = diff_seconds <= HEARTBEAT_TIMEOUT_SECONDS
    printer_ready = bool(kiosk_state["printer_ready"]) if is_online else False

    return {
        "kiosk_id": kiosk_state["kiosk_id"],
        "online": is_online,
        "printer_ready": printer_ready,
        "ready_for_service": is_online and printer_ready,
        "seconds_since_last_seen": diff_seconds,
        "last_seen": last_seen.isoformat(),
        "printer_detail": (
            kiosk_state["printer_detail"]
            if is_online
            else "ขาดการติดต่อกับตู้พิมพ์เกินเวลาที่กำหนด"
        ),
    }
