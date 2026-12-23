try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pass

from contextlib import asynccontextmanager, contextmanager
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
import csv
import hashlib
import hmac
import io
import json
import logging
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from typing import BinaryIO, Literal

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import ClientError
from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    File,
    Header,
    HTTPException,
    Query,
    Response,
    UploadFile,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
import numpy as np
from PIL import Image
import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import BaseModel
from pydantic_settings import BaseSettings, SettingsConfigDict
import pymupdf

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("printkiosk")


# ==================== CONFIG ====================
class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "postgresql://postgres:postgres@localhost:5432/printkiosk"

    s3_endpoint_url: str = "http://127.0.0.1:9000"
    s3_access_key: str = "kioskadmin"
    s3_secret_key: str = "kioskpassword123"
    s3_bucket_name: str = "printkiosk-media"
    s3_region: str = "us-east-1"

    max_upload_mb: int = 20
    max_pages: int = 100
    max_copies: int = 20
    price_mono_satang: int = 200
    price_color_satang: int = 500
    blank_pricing: str = "mono"

    analyze_dpi: int = 75
    preview_dpi: int = 150
    print_gray_dpi: int = 200
    color_chroma_threshold: int = 30
    color_ratio_threshold: float = 0.02
    color_min_pixels: int = 20
    blank_ratio_threshold: float = 0.0005

    shop_name: str = "ระบบบริการพิมพ์เอกสาร"
    promptpay_id: str = "0982255520"
    promptpay_name: str = "ระบบบริการพิมพ์เอกสาร"
    promptpay_account_name: str = "นายนำโชค พันธุ์วิชัย"
    payment_expire_minutes: int = 15


    admin_pin: str = "123456"
    agent_secret: str = "pi-secret-key-change-me"

    printer_backend: Literal["dryrun", "cups", "agent"] = "dryrun"
    printer_name: str = "kiosk_printer"
    dryrun_print_seconds: int = 6
    retention_hours: int = 24


settings = Settings()

OFFICE_EXTS = {".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx"}
import gc
import threading
CONVERT_LOCK = threading.Lock()
TMP_UPLOAD_DIR = Path("/workspace/tmp_uploads")
TMP_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".heic", ".heif"}
ALLOWED_UPLOAD_EXTS = {".pdf"} | OFFICE_EXTS | IMAGE_EXTS


# ==================== HELPERS & SECURITY ====================
def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def token_matches(token: str | None, token_hash: str) -> bool:
    return hmac.compare_digest(hash_token(token or ""), token_hash)


def now_utc(delta: timedelta | None = None) -> datetime:
    return datetime.now(timezone.utc) + (delta or timedelta())


def to_iso(dt: datetime | str | None) -> str | None:
    if dt is None:
        return None
    if isinstance(dt, str):
        return dt
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def mask_promptpay(pp_id: str) -> str:
    digits = "".join(c for c in (pp_id or "") if c.isdigit())
    if len(digits) == 10:
        return f"{digits[:3]}-{digits[3:6]}-{digits[6:]}"
    if len(digits) == 13:
        return f"{digits[:1]}-{digits[1:5]}-{digits[5:10]}-{digits[10:12]}-{digits[12:]}"
    return digits



# ==================== DOCKER S3 STORAGE ====================
def s3_client():
    try:
        cfg = BotoConfig(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        )
    except TypeError:
        cfg = BotoConfig(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
        )
    return boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url,
        aws_access_key_id=settings.s3_access_key,
        aws_secret_access_key=settings.s3_secret_key,
        region_name=settings.s3_region,
        config=cfg,
    )


def init_s3() -> None:
    client = s3_client()
    try:
        client.head_bucket(Bucket=settings.s3_bucket_name)
    except ClientError as e:
        code = str(e.response.get("Error", {}).get("Code", ""))
        if code in ("404", "NoSuchBucket", "NotFound"):
            client.create_bucket(Bucket=settings.s3_bucket_name)
            log.info("Created S3 bucket: %s", settings.s3_bucket_name)
        else:
            raise


def s3_put_bytes(key: str, data: bytes, content_type: str) -> None:
    s3_client().put_object(
        Bucket=settings.s3_bucket_name,
        Key=key,
        Body=data,
        ContentType=content_type,
    )


def s3_get_bytes(key: str) -> bytes:
    obj = s3_client().get_object(Bucket=settings.s3_bucket_name, Key=key)
    return obj["Body"].read()


def s3_delete_keys(keys: list[str]) -> None:
    if not keys:
        return
    client = s3_client()
    for key in keys:
        try:
            client.delete_object(Bucket=settings.s3_bucket_name, Key=key)
        except Exception:
            pass


# ==================== POSTGRESQL POOL & SCHEMA ====================
pool: ConnectionPool | None = None

PG_SCHEMA = """
CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  original_name TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  pdf_object_key TEXT,
  page_count INTEGER,
  status TEXT NOT NULL,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pages (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_no INTEGER NOT NULL,
  detected_type TEXT NOT NULL,
  color_ratio DOUBLE PRECISION NOT NULL,
  preview_object_key TEXT,
  PRIMARY KEY (document_id, page_no)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id),
  token_hash TEXT NOT NULL,
  page_plan JSONB NOT NULL,
  copies INTEGER NOT NULL,
  color_mode TEXT NOT NULL,
  mono_pages INTEGER NOT NULL,
  color_pages INTEGER NOT NULL,
  blank_pages INTEGER NOT NULL,
  price_mono_satang INTEGER NOT NULL,
  price_color_satang INTEGER NOT NULL,
  amount_satang INTEGER NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  print_pdf_key TEXT,
  status TEXT NOT NULL,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, priority DESC, updated_at ASC);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_charge_id TEXT NOT NULL,
  amount_satang INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'THB',
  status TEXT NOT NULL,
  qr_payload TEXT NOT NULL,
  slip_object_key TEXT,
  slip_hash TEXT,
  slip_uploaded_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS print_jobs (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  printer_name TEXT NOT NULL,
  backend_job_id TEXT,
  state TEXT NOT NULL,
  progress_pct INTEGER NOT NULL DEFAULT 0,
  state_reasons TEXT,
  submitted_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  order_id TEXT,
  note TEXT
);
"""

PG_MIGRATIONS = [
    "ALTER TABLE documents ADD COLUMN IF NOT EXISTS pdf_object_key TEXT",
    "ALTER TABLE pages ADD COLUMN IF NOT EXISTS preview_object_key TEXT",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS print_pdf_key TEXT",
    "ALTER TABLE payments ADD COLUMN IF NOT EXISTS slip_object_key TEXT",
    "ALTER TABLE payments ADD COLUMN IF NOT EXISTS slip_hash TEXT",
    "ALTER TABLE payments ADD COLUMN IF NOT EXISTS slip_uploaded_at TIMESTAMPTZ",
    "ALTER TABLE print_jobs ADD COLUMN IF NOT EXISTS progress_pct INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_status_check",
    "ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check",
]


def _check_conn(conn: psycopg.Connection) -> None:
    conn.execute("SELECT 1")


def init_db() -> None:
    global pool
    pool = ConnectionPool(
        conninfo=settings.database_url,
        min_size=1,
        max_size=10,
        kwargs={"row_factory": dict_row, "autocommit": True},
        check=_check_conn,
    )
    with pool.connection() as conn:
        conn.execute(PG_SCHEMA)
        for sql in PG_MIGRATIONS:
            try:
                conn.execute(sql)
            except Exception as e:
                log.warning("Migration skipped (%s): %s", sql, e)

    defaults = {
        "price_mono_satang": str(settings.price_mono_satang),
        "price_color_satang": str(settings.price_color_satang),
        "color_ratio_threshold": str(settings.color_ratio_threshold),
        "max_copies": str(settings.max_copies),
        "shop_name": settings.shop_name,
        "promptpay_id": settings.promptpay_id,
        "promptpay_name": settings.promptpay_name,
        "promptpay_account_name": settings.promptpay_account_name,
        "maintenance_mode": "0",
        "auto_approve_slip": "0",
        "announcement": "",
        "kiosk_url": "http://localhost:5173",
        "admin_pin": settings.admin_pin,
        "last_pi_seen": "",
    }

    with tx() as conn:
        for k, v in defaults.items():
            conn.execute(
                "INSERT INTO system_settings(key, value) VALUES (%s, %s) ON CONFLICT (key) DO NOTHING",
                (k, v),
            )


def close_db() -> None:
    global pool
    if pool:
        pool.close()
        pool = None


@contextmanager
def tx():
    if not pool:
        raise RuntimeError("Database pool not initialized")
    with pool.connection() as conn:
        with conn.transaction():
            yield conn


def query(sql: str, params: tuple = ()) -> list[dict]:
    if not pool:
        raise RuntimeError("Database pool not initialized")
    with pool.connection() as conn:
        return list(conn.execute(sql, params).fetchall())


def query_one(sql: str, params: tuple = ()) -> dict | None:
    rows = query(sql, params)
    return rows[0] if rows else None


def get_setting(key: str, default: str = "") -> str:
    row = query_one("SELECT value FROM system_settings WHERE key=%s", (key,))
    return row["value"] if row else default


def set_setting(conn, key: str, value: str) -> None:
    conn.execute(
        """
        INSERT INTO system_settings(key, value, updated_at)
        VALUES (%s, %s, NOW())
        ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=NOW()
        """,
        (key, str(value)),
    )


def get_runtime_pricing() -> dict:
    mono = int(get_setting("price_mono_satang", str(settings.price_mono_satang)))
    color = int(get_setting("price_color_satang", str(settings.price_color_satang)))
    tol = float(get_setting("color_ratio_threshold", str(settings.color_ratio_threshold)))
    max_cp = int(get_setting("max_copies", str(settings.max_copies)))
    return {
        "price_mono_satang": mono,
        "price_color_satang": color,
        "blank_pricing": settings.blank_pricing,
        "max_copies": max_cp,
        "color_ratio_threshold": tol,
        "color_tolerance_percent": round(tol * 100, 2),
    }


def audit(conn, actor: str, action: str, order_id: str | None = None, note: str | None = None) -> None:
    conn.execute(
        "INSERT INTO audit_log(at, actor, action, order_id, note) VALUES (NOW(), %s, %s, %s, %s)",
        (actor, action, order_id, note),
    )


def _safe_int(val, default: int) -> int:
    try:
        return int(val)
    except (TypeError, ValueError):
        return default


def transition(
    conn,
    order_id: str,
    from_states: list[str],
    to_state: str,
    reason: str | None = None,
    actor: str = "system",
) -> bool:
    cur = conn.execute(
        """
        UPDATE orders
        SET status=%s, failure_reason=COALESCE(%s, failure_reason), updated_at=NOW()
        WHERE id=%s AND status = ANY(%s)
        """,
        (to_state, reason, order_id, from_states),
    )
    ok = cur.rowcount == 1
    if ok:
        audit(conn, actor, f"status->{to_state}", order_id, reason)
        if to_state == "completed":
            ord_row = conn.execute(
                "SELECT mono_pages, color_pages, copies FROM orders WHERE id=%s",
                (order_id,),
            ).fetchone()
            if ord_row:
                used = (int(ord_row["mono_pages"] or 0) + int(ord_row["color_pages"] or 0)) * int(
                    ord_row["copies"] or 1
                )
                cap_row = conn.execute(
                    "SELECT value FROM system_settings WHERE key='paper_capacity'"
                ).fetchone()
                rem_row = conn.execute(
                    "SELECT value FROM system_settings WHERE key='paper_remaining'"
                ).fetchone()
                cap = max(1, _safe_int(cap_row["value"] if cap_row else None, 500))
                rem = max(0, _safe_int(rem_row["value"] if rem_row else None, cap))
                set_setting(conn, "paper_remaining", str(max(0, rem - used)))
    return ok



# ==================== PROMPTPAY EMVCO QR GENERATOR ====================
def _tlv(tag: str, val: str) -> str:
    return f"{tag}{len(val):02d}{val}"


def _crc16_ccitt(data: bytes) -> str:
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            if crc & 0x8000:
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF
            else:
                crc = (crc << 1) & 0xFFFF
    return f"{crc:04X}"


def generate_promptpay_payload(target: str, amount_satang: int) -> str:
    digits = "".join(ch for ch in (target or "") if ch.isdigit())
    if not digits:
        return f"PROMPTPAY-UNCONFIGURED|{amount_satang / 100:.2f}THB"

    if len(digits) == 10 and digits.startswith("0"):
        acc = _tlv("01", f"0066{digits[1:]}")
    elif len(digits) == 13:
        acc = _tlv("02", digits)
    else:
        acc = _tlv("03", digits)

    merchant_info = _tlv("00", "A000000677010111") + acc
    amount_str = f"{amount_satang / 100:.2f}"
    body = (
        _tlv("00", "01")
        + _tlv("01", "12")
        + _tlv("29", merchant_info)
        + _tlv("53", "764")
        + _tlv("54", amount_str)
        + _tlv("58", "TH")
        + "6304"
    )
    return body + _crc16_ccitt(body.encode("ascii"))


# ==================== MULTI-FORMAT CONVERSION (OFFICE / JPG -> PDF) ====================
MUPDF_LOCK = threading.Lock()


class DocumentError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def _find_soffice_binary() -> str | None:
    candidates = [
        shutil.which("soffice"),
        shutil.which("libreoffice"),
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    ]
    for c in candidates:
        if c and Path(c).exists():
            return str(c)
    return None


def _convert_office_via_windows_com(in_path: Path, out_pdf: Path) -> bool:
    """แปลงไฟล์ Word / PowerPoint / Excel บน Windows ด้วย Microsoft Office อัตโนมัติ"""
    ext = in_path.suffix.lower()
    in_str = str(in_path.resolve()).replace("'", "''")
    out_str = str(out_pdf.resolve()).replace("'", "''")

    if ext in {".doc", ".docx"}:
        ps_script = f"""
        $word = New-Object -ComObject Word.Application
        $word.Visible = $false
        $doc = $word.Documents.Open('{in_str}', $false, $true)
        $doc.SaveAs([ref] '{out_str}', [ref] 17)
        $doc.Close($false)
        $word.Quit()
        """
    elif ext in {".ppt", ".pptx"}:
        ps_script = f"""
        $ppt = New-Object -ComObject PowerPoint.Application
        $pres = $ppt.Presentations.Open('{in_str}', $true, $false, $false)
        $pres.SaveAs('{out_str}', 32)
        $pres.Close()
        $ppt.Quit()
        """
    elif ext in {".xls", ".xlsx"}:
        ps_script = f"""
        $excel = New-Object -ComObject Excel.Application
        $excel.Visible = $false
        $excel.DisplayAlerts = $false
        $wb = $excel.Workbooks.Open('{in_str}')
        $wb.ExportAsFixedFormat(0, '{out_str}')
        $wb.Close($false)
        $excel.Quit()
        """
    else:
        return False

    try:
        subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
            check=True,
            timeout=90,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return out_pdf.exists()
    except Exception:
        return False


def convert_uploaded_to_pdf_bytes(raw_bytes: bytes, filename: str) -> bytes:
    """แปลงไฟล์ PDF, รูปภาพ JPG/JPEG/PNG หรือไฟล์ Word/PowerPoint/Excel ให้เป็น PDF bytes"""
    ext = Path(filename or "").suffix.lower()

    if ext == ".pdf":
        if b"%PDF-" not in raw_bytes[:1024]:
            raise DocumentError("not_pdf", "ไฟล์ .pdf นี้ไม่สมบูรณ์หรือไม่ใช่ไฟล์ PDF ที่ถูกต้อง")
        return raw_bytes

    if ext in IMAGE_EXTS:
        try:
            img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
            pdf_buffer = io.BytesIO()
            img.save(pdf_buffer, format="PDF", resolution=150.0)
            return pdf_buffer.getvalue()
        except Exception:
            raise DocumentError("bad_image", "ไม่สามารถอ่านไฟล์รูปภาพนี้ได้ กรุณาเลือกไฟล์ JPG/JPEG ใหม่")

    if ext in OFFICE_EXTS:
        with tempfile.TemporaryDirectory() as tmpdir:
            in_path = Path(tmpdir) / f"input{ext}"
            out_pdf = Path(tmpdir) / "input.pdf"
            in_path.write_bytes(raw_bytes)

            soffice_bin = _find_soffice_binary()
            if soffice_bin:
                try:
                    subprocess.run(
                        [soffice_bin, "--headless", "--convert-to", "pdf", "--outdir", tmpdir, str(in_path)],
                        check=True,
                        timeout=90,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    if out_pdf.exists():
                        return out_pdf.read_bytes()
                except Exception as e:
                    log.warning("LibreOffice convert failed: %s", e)

            if os.name == "nt" and _convert_office_via_windows_com(in_path, out_pdf):
                return out_pdf.read_bytes()

            raise DocumentError(
                "office_converter_missing",
                "เครื่องเซิร์ฟเวอร์ต้องติดตั้ง Microsoft Office หรือ LibreOffice เพื่อแปลงไฟล์ Word/PowerPoint/Excel",
            )

    raise DocumentError(
        "unsupported_ext",
        "รองรับเฉพาะไฟล์ Word, PowerPoint, Excel, PDF และรูปภาพ JPG/JPEG เท่านั้น",
    )


# ==================== DOCUMENTS & PIXEL ANALYSIS ====================
def page_to_rgb(page: "pymupdf.Page", dpi: int) -> np.ndarray:
    pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csRGB, alpha=False)
    buf = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.stride)
    return buf[:, : pix.width * 3].reshape(pix.height, pix.width, 3)


def _downsample(rgb: np.ndarray, k: int = 3) -> np.ndarray:
    h, w = rgb.shape[0] // k * k, rgb.shape[1] // k * k
    if h == 0 or w == 0:
        return rgb.astype(np.float32)
    return rgb[:h, :w].astype(np.float32).reshape(h // k, k, w // k, k, 3).mean(axis=(1, 3))


def classify_pixels(
    rgb: np.ndarray,
    *,
    chroma_threshold: float,
    ratio_threshold: float,
    min_pixels: int,
    blank_ratio: float,
) -> tuple[str, float]:
    small = _downsample(rgb)
    chroma = small.max(axis=2) - small.min(axis=2)
    total = chroma.size
    color_px = int((chroma > chroma_threshold).sum())
    color_ratio = color_px / total
    if color_px >= min_pixels and color_ratio >= ratio_threshold:
        return "color", color_ratio
    ink_ratio = float((small.min(axis=2) < 250).sum()) / total
    if ink_ratio < blank_ratio:
        return "blank", color_ratio
    return "mono", color_ratio


def _convert_file_to_pdf_on_disk(in_path: Path, out_pdf: Path, ext: str) -> Path:
    """แปลงไฟล์บน SSD โดยไม่ถือหลายสำเนาไว้ใน RAM"""
    if ext == ".pdf":
        with open(in_path, "rb") as f:
            head = f.read(1024)
        if b"%PDF-" not in head:
            raise DocumentError("not_pdf", "ไฟล์ .pdf นี้ไม่สมบูรณ์หรือไม่ใช่ไฟล์ PDF ที่ถูกต้อง")
        return in_path

    if ext in IMAGE_EXTS:
        with CONVERT_LOCK:
            try:
                with Image.open(in_path) as raw_img:
                    rgb_img = raw_img.convert("RGB")
                    try:
                        rgb_img.save(out_pdf, format="PDF", resolution=150.0)
                    finally:
                        rgb_img.close()
                gc.collect()
                return out_pdf
            except Exception:
                raise DocumentError("bad_image", "ไม่สามารถอ่านไฟล์รูปภาพนี้ได้ กรุณาเลือกไฟล์รูปภาพใหม่")

    if ext in OFFICE_EXTS:
        with CONVERT_LOCK:
            soffice_bin = _find_soffice_binary()
            if soffice_bin:
                try:
                    subprocess.run(
                        [soffice_bin, "--headless", "--convert-to", "pdf", "--outdir", str(out_pdf.parent), str(in_path)],
                        check=True,
                        timeout=90,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    if out_pdf.exists():
                        gc.collect()
                        return out_pdf
                except Exception as e:
                    log.warning("LibreOffice convert failed: %s", e)
            if os.name == "nt" and _convert_office_via_windows_com(in_path, out_pdf):
                return out_pdf
            raise DocumentError(
                "office_converter_missing",
                "เครื่องเซิร์ฟเวอร์ต้องติดตั้ง Microsoft Office หรือ LibreOffice เพื่อแปลงไฟล์ Word/PowerPoint/Excel",
            )

    raise DocumentError(
        "unsupported_ext",
        "รองรับเฉพาะไฟล์ Word, PowerPoint, Excel, PDF และรูปภาพ JPG/PNG/HEIC เท่านั้น",
    )


def save_upload(fileobj: BinaryIO, original_name: str | None) -> tuple[str, str]:
    filename = Path(original_name or "document.pdf").name[:200]
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise DocumentError(
            "unsupported_ext",
            "รองรับเฉพาะไฟล์ Word, PowerPoint, Excel, PDF และรูปภาพ JPG/PNG/HEIC เท่านั้น",
        )
    doc_id, token = new_id("doc"), new_token()
    limit = settings.max_upload_mb * 1024 * 1024
    TMP_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=str(TMP_UPLOAD_DIR)) as tmpdir:
        in_path = Path(tmpdir) / f"input{ext}"
        out_pdf = Path(tmpdir) / "input.pdf"
        size = 0
        with open(in_path, "wb") as out_f:
            while chunk := fileobj.read(512 * 1024):
                size += len(chunk)
                if size > limit:
                    raise DocumentError("too_large", f"ไฟล์ใหญ่เกิน {settings.max_upload_mb} MB")
                out_f.write(chunk)
        if size == 0:
            raise DocumentError("empty", "ไฟล์ว่างเปล่า กรุณาเลือกไฟล์อื่น")

        final_pdf = _convert_file_to_pdf_on_disk(in_path, out_pdf, ext)
        pdf_key = f"docs/{doc_id}/original.pdf"
        pdf_bytes = final_pdf.read_bytes()
        s3_put_bytes(pdf_key, pdf_bytes, "application/pdf")
        del pdf_bytes
        gc.collect()

    with tx() as conn:
        conn.execute(
            """
            INSERT INTO documents(id, token_hash, original_name, size_bytes, pdf_object_key, status, created_at)
            VALUES (%s, %s, %s, %s, %s, 'processing', NOW())
            """,
            (doc_id, hash_token(token), filename, size, pdf_key),
        )
    return doc_id, token


def process_document(doc_id: str) -> None:
    row = query_one("SELECT pdf_object_key FROM documents WHERE id=%s", (doc_id,))
    if not row or not row["pdf_object_key"]:
        return

    pricing = get_runtime_pricing()
    tol = pricing["color_ratio_threshold"]

    try:
        pdf_bytes = s3_get_bytes(row["pdf_object_key"])
        page_rows: list[tuple] = []

        with MUPDF_LOCK:
            doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
            with doc:
                if doc.needs_pass or doc.is_encrypted:
                    raise DocumentError("encrypted", "ไฟล์นี้ติดรหัสผ่าน กรุณาปลดล็อกรหัสผ่านก่อนอัปโหลด")
                n = doc.page_count
                if n == 0 or n > settings.max_pages:
                    raise DocumentError("invalid_pages", f"จำนวนหน้าไม่ถูกต้อง (สูงสุด {settings.max_pages} หน้า)")

                for i in range(n):
                    page = doc[i]
                    rgb = page_to_rgb(page, settings.analyze_dpi)
                    kind, ratio = classify_pixels(
                        rgb,
                        chroma_threshold=settings.color_chroma_threshold,
                        ratio_threshold=tol,
                        min_pixels=settings.color_min_pixels,
                        blank_ratio=settings.blank_ratio_threshold,
                    )
                    preview_pix = page.get_pixmap(dpi=settings.preview_dpi, colorspace=pymupdf.csRGB, alpha=False)
                    png_bytes = preview_pix.tobytes("png")
                    preview_key = f"previews/{doc_id}/p{i + 1}.png"
                    s3_put_bytes(preview_key, png_bytes, "image/png")
                    page_rows.append((doc_id, i + 1, kind, float(ratio), preview_key))

        with tx() as conn:
            for pr in page_rows:
                conn.execute(
                    """
                    INSERT INTO pages(document_id, page_no, detected_type, color_ratio, preview_object_key)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (document_id, page_no) DO UPDATE
                    SET detected_type=EXCLUDED.detected_type,
                        color_ratio=EXCLUDED.color_ratio,
                        preview_object_key=EXCLUDED.preview_object_key
                    """,
                    pr,
                )
            conn.execute(
                "UPDATE documents SET status='ready', page_count=%s WHERE id=%s",
                (len(page_rows), doc_id),
            )
    except DocumentError as e:
        with tx() as conn:
            conn.execute("UPDATE documents SET status='failed', error_message=%s WHERE id=%s", (e.message, doc_id))
    except Exception as e:
        log.exception("Failed processing document %s", doc_id)
        with tx() as conn:
            conn.execute(
                "UPDATE documents SET status='failed', error_message=%s WHERE id=%s",
                (f"ประมวลผลไฟล์ไม่สำเร็จ: {e}", doc_id),
            )


# ==================== PRICING & QUOTE ====================
class PricingError(ValueError):
    pass


@dataclass(frozen=True)
class Quote:
    page_plan: list
    copies: int
    color_mode: str
    mono_pages: int
    color_pages: int
    blank_pages: int
    free_pages: int
    price_mono_satang: int
    price_color_satang: int
    per_copy_satang: int
    amount_satang: int

    def to_dict(self) -> dict:
        return asdict(self)


def quote_for(doc_id: str, selected_pages: list[int], copies: int, color_mode: str) -> Quote:
    pricing = get_runtime_pricing()
    max_copies = pricing["max_copies"]
    price_mono = pricing["price_mono_satang"]
    price_color = pricing["price_color_satang"]
    blank_pricing = pricing["blank_pricing"]

    if color_mode not in ("auto", "mono") or not (1 <= copies <= max_copies):
        raise PricingError("ตัวเลือกจำนวนชุดหรือโหมดสีไม่ถูกต้อง")

    pages = sorted(set(selected_pages))
    if not pages:
        raise PricingError("กรุณาเลือกอย่างน้อย 1 หน้า")

    rows = query("SELECT page_no, detected_type FROM pages WHERE document_id=%s", (doc_id,))
    page_types = {r["page_no"]: r["detected_type"] for r in rows}

    plan, mono, color, blank, free = [], 0, 0, 0, 0
    for p in pages:
        if p not in page_types:
            raise PricingError(f"ไม่พบหน้าที่ {p}")
        detected = page_types[p]
        charged = (
            "mono"
            if (detected == "blank" and blank_pricing == "mono") or (color_mode == "mono" and detected == "color")
            else ("free" if detected == "blank" else detected)
        )
        plan.append({"page_no": p, "detected_type": detected, "charged_as": charged})
        blank += int(detected == "blank")
        if charged == "mono":
            mono += 1
        elif charged == "color":
            color += 1
        else:
            free += 1

    per_copy = mono * price_mono + color * price_color
    if per_copy <= 0:
        raise PricingError("หน้าที่เลือกไม่มีค่าใช้จ่าย")

    return Quote(
        plan,
        copies,
        color_mode,
        mono,
        color,
        blank,
        free,
        price_mono,
        price_color,
        per_copy,
        per_copy * copies,
    )


# ==================== PRINT PDF BUILDER & WORKER ====================
@dataclass
class PrinterStatus:
    online: bool = True
    fault: str = ""
    reasons: list[str] = field(default_factory=list)


class LocalPrinterAdapter:
    def __init__(self, seconds: int):
        self.seconds = seconds
        self.fault = ""
        self._jobs: dict[str, dict] = {}
        self._lock = threading.Lock()
        self._seq = 0

    def status(self) -> PrinterStatus:
        if self.fault == "offline":
            return PrinterStatus(False, self.fault, ["offline-report"])
        if self.fault:
            return PrinterStatus(False, self.fault, [f"{self.fault}-error"])
        return PrinterStatus(True, "", [])

    def submit(self, pdf_bytes: bytes, title: str, copies: int, color_mode: str) -> str:
        if settings.printer_backend == "cups":
            with tempfile.NamedTemporaryFile(prefix="kiosk_", suffix=".pdf", delete=False) as tmp:
                tmp.write(pdf_bytes)
                tmp_path = tmp.name
            try:
                cmd = ["lp", "-d", settings.printer_name, "-n", str(copies), "-t", title]
                if color_mode == "mono":
                    cmd.extend(["-o", "ColorModel=Gray"])
                cmd.append(tmp_path)
                out = subprocess.run(cmd, capture_output=True, text=True, check=True)
                return out.stdout.strip() or f"cups-{int(time.time())}"
            finally:
                Path(tmp_path).unlink(missing_ok=True)

        with self._lock:
            self._seq += 1
            job_id = f"job-{int(time.time())}-{self._seq}"
            self._jobs[job_id] = {"state": "processing", "progress": 0.0, "last": time.monotonic()}
            return job_id

    def poll_job(self, job_id: str) -> tuple[str, int, list[str]]:
        st = self.status()
        if settings.printer_backend == "cups":
            res = subprocess.run(["lpstat", "-W", "not-completed"], capture_output=True, text=True)
            if job_id and job_id in (res.stdout or ""):
                return "processing", 60, st.reasons
            return "completed", 100, []

        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return "completed", 100, []
            now = time.monotonic()
            if job["state"] == "processing":
                if st.online:
                    job["progress"] += now - job["last"]
                job["last"] = now
                if job["progress"] >= self.seconds:
                    job["state"] = "completed"
            pct = 100 if job["state"] == "completed" else min(99, int((job["progress"] / max(1, self.seconds)) * 100))
            return job["state"], pct, (st.reasons if job["state"] == "processing" else [])


printer = LocalPrinterAdapter(settings.dryrun_print_seconds)


def build_print_pdf_bytes(src_bytes: bytes, page_plan: list[dict], color_mode: str, gray_dpi: int) -> bytes:
    with MUPDF_LOCK:
        with pymupdf.open(stream=src_bytes, filetype="pdf") as source, pymupdf.open() as out:
            for item in page_plan:
                idx = item["page_no"] - 1
                if color_mode == "mono":
                    page = source[idx]
                    pix = page.get_pixmap(dpi=gray_dpi, colorspace=pymupdf.csGRAY, alpha=False)
                    np_page = out.new_page(width=page.rect.width, height=page.rect.height)
                    np_page.insert_image(np_page.rect, pixmap=pix)
                else:
                    out.insert_pdf(source, from_page=idx, to_page=idx)
            return out.tobytes(garbage=3, deflate=True)


class PrintWorker(threading.Thread):
    def __init__(self):
        super().__init__(daemon=True)
        self._stop = threading.Event()

    def stop(self):
        self._stop.set()

    def run(self):
        while not self._stop.is_set():
            try:
                self.tick()
            except Exception:
                log.exception("PrintWorker tick error")
            self._stop.wait(0.6)

    def tick(self):
        # 1. สร้างไฟล์ PDF สำหรับพิมพ์ขึ้นเก็บใน Docker S3 เมื่อออเดอร์สถานะ paid
        for r in query("SELECT id, document_id, page_plan, color_mode FROM orders WHERE status='paid'"):
            doc = query_one("SELECT pdf_object_key FROM documents WHERE id=%s", (r["document_id"],))
            if not doc or not doc["pdf_object_key"]:
                continue
            src_pdf = s3_get_bytes(doc["pdf_object_key"])
            plan = r["page_plan"] if isinstance(r["page_plan"], list) else json.loads(r["page_plan"])
            out_pdf = build_print_pdf_bytes(src_pdf, plan, r["color_mode"], settings.print_gray_dpi)
            print_key = f"print/{r['id']}.pdf"
            s3_put_bytes(print_key, out_pdf, "application/pdf")
            with tx() as conn:
                conn.execute("UPDATE orders SET print_pdf_key=%s WHERE id=%s", (print_key, r["id"]))
                transition(conn, r["id"], ["paid"], "queued")

        if settings.printer_backend == "agent":
            return

        # 2. ส่งเข้าเครื่องพิมพ์ตามลำดับความสำคัญ (priority)
        st = printer.status()
        if st.online and not query_one("SELECT 1 FROM orders WHERE status='printing'"):
            row = query_one(
                "SELECT * FROM orders WHERE status='queued' ORDER BY priority DESC, updated_at ASC LIMIT 1"
            )
            if row and row.get("print_pdf_key"):
                pdf_bytes = s3_get_bytes(row["print_pdf_key"])
                with tx() as conn:
                    if transition(conn, row["id"], ["queued"], "printing"):
                        conn.execute(
                            """
                            INSERT INTO print_jobs(order_id, printer_name, state, progress_pct, submitted_at)
                            VALUES (%s, %s, 'submitting', 5, NOW())
                            ON CONFLICT (order_id) DO UPDATE
                            SET state='submitting', progress_pct=5, submitted_at=NOW(), completed_at=NULL
                            """,
                            (row["id"], settings.printer_name),
                        )
                jid = printer.submit(pdf_bytes, row["id"], row["copies"], row["color_mode"])
                with tx() as conn:
                    conn.execute(
                        "UPDATE print_jobs SET backend_job_id=%s, state='processing', progress_pct=15 WHERE order_id=%s",
                        (jid, row["id"]),
                    )

        # 3. อัปเดตความคืบหน้าการพิมพ์
        for r in query(
            "SELECT o.id, j.backend_job_id FROM orders o JOIN print_jobs j ON j.order_id=o.id WHERE o.status='printing'"
        ):
            state_str, pct, reasons = printer.poll_job(r["backend_job_id"])
            with tx() as conn:
                conn.execute(
                    """
                    UPDATE print_jobs
                    SET state=%s, progress_pct=%s, state_reasons=%s,
                        completed_at=CASE WHEN %s='completed' THEN NOW() ELSE completed_at END
                    WHERE order_id=%s
                    """,
                    (state_str, pct, ",".join(reasons), state_str, r["id"]),
                )
                if state_str == "completed":
                    transition(conn, r["id"], ["printing"], "completed")


worker = PrintWorker()


# ==================== QUEUE SUMMARY HELPERS ====================
def get_queue_summary() -> dict:
    active = query(
        """
        SELECT o.id, o.status, o.copies, o.color_mode, o.mono_pages, o.color_pages,
               o.priority, o.updated_at, COALESCE(j.progress_pct, 0) AS progress_pct
        FROM orders o
        LEFT JOIN print_jobs j ON j.order_id = o.id
        WHERE o.status IN ('paid', 'queued', 'printing')
        ORDER BY CASE WHEN o.status='printing' THEN 0 ELSE 1 END, o.priority DESC, o.updated_at ASC
        """
    )
    printing_count = sum(1 for r in active if r["status"] == "printing")
    waiting_count = sum(1 for r in active if r["status"] in ("paid", "queued"))
    total_sheets = sum((r["mono_pages"] + r["color_pages"]) * r["copies"] for r in active)
    est_sec = 0 if len(active) == 0 else max(5, len(active) * 6 + total_sheets * 2)

    items = []
    for idx, r in enumerate(active, start=1):
        oid = r["id"]
        short_id = oid[-6:].upper()
        masked = f"{oid[:7]}...{oid[-4:]}" if len(oid) > 11 else oid
        items.append(
            {
                "position": idx,
                "order_id": oid,
                "short_id": short_id,
                "order_id_masked": masked,
                "status": r["status"],
                "color_mode": r["color_mode"],
                "sheets": (r["mono_pages"] + r["color_pages"]) * r["copies"],
                "copies": r["copies"],
                "priority": r["priority"],
                "progress_pct": r["progress_pct"],
            }
        )

    # ส่งทั้งคีย์ชื่อใหม่และคีย์เดิมเพื่อรองรับ Frontend ทุกไฟล์ 100%
    return {
        "active_total": len(active),
        "total_active": len(active),
        "printing_count": printing_count,
        "waiting_count": waiting_count,
        "queued_count": waiting_count,
        "estimated_wait_sec": est_sec,
        "estimated_wait_seconds": est_sec,
        "items": items,
    }


def get_order_queue_position(order_id: str) -> tuple[int | None, int | None, int]:
    active = query(
        """
        SELECT id, mono_pages, color_pages, copies
        FROM orders
        WHERE status IN ('paid', 'queued', 'printing')
        ORDER BY CASE WHEN status='printing' THEN 0 ELSE 1 END, priority DESC, updated_at ASC
        """
    )
    ahead_sheets = 0
    for idx, r in enumerate(active, start=1):
        sheets = (r["mono_pages"] + r["color_pages"]) * r["copies"]
        if r["id"] == order_id:
            return idx, max(0, idx - 1), ahead_sheets * 2 + idx * 5
        ahead_sheets += sheets
    return None, None, 0


# ==================== FASTAPI APP & AUTH ====================
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    init_s3()
    worker.start()
    yield
    worker.stop()
    close_db()


app = FastAPI(title="ระบบบริการพิมพ์เอกสาร API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def get_token(x_access_token: str | None = Header(default=None), t: str | None = Query(default=None)) -> str:
    token = x_access_token or t
    if not token:
        raise HTTPException(401, "Unauthorized")
    return token


def verify_admin(x_admin_pin: str | None = Header(default=None), pin: str | None = Query(default=None)) -> bool:
    expected = get_setting("admin_pin", settings.admin_pin) or settings.admin_pin
    if not expected:
        return True
    provided = (x_admin_pin or pin or "").strip()
    if not hmac.compare_digest(provided, expected):
        raise HTTPException(401, "รหัส PIN ผู้ดูแลระบบไม่ถูกต้อง")
    return True


def verify_agent(x_agent_secret: str | None = Header(default=None)) -> bool:
    if not hmac.compare_digest(x_agent_secret or "", settings.agent_secret):
        raise HTTPException(401, "Invalid agent secret")
    return True


# ==================== PUBLIC & CUSTOMER ROUTES ====================
@app.get("/")
def read_root():
    return {"service": "ระบบบริการพิมพ์เอกสาร API", "status": "running", "docs": "/docs"}


@app.get("/favicon.ico", include_in_schema=False)
def ignore_favicon():
    return Response(status_code=204)


@app.get("/.well-known/appspecific/com.chrome.devtools.json", include_in_schema=False)
def ignore_devtools():
    return Response(content="{}", media_type="application/json")


def _parse_hm(val: str, default_min: int) -> int:
    try:
        parts = str(val).strip().split(":")
        h, m = int(parts[0]), int(parts[1])
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h * 60 + m
    except Exception:
        pass
    return default_min


def get_paper_and_contact() -> dict:
    capacity = max(1, _safe_int(get_setting("paper_capacity", "500"), 500))
    remaining = max(0, _safe_int(get_setting("paper_remaining", str(capacity)), capacity))
    threshold = max(0, _safe_int(get_setting("paper_low_threshold", "20"), 20))
    auto_pause = get_setting("auto_pause_low_paper", "1") == "1"
    is_low = remaining <= threshold
    paused_by_paper = auto_pause and is_low

    auto_sched = get_setting("auto_schedule_enabled", "0") == "1"
    open_time = get_setting("open_time", "08:00") or "08:00"
    close_time = get_setting("close_time", "20:00") or "20:00"

    now_th = datetime.now(timezone(timedelta(hours=7)))
    now_min = now_th.hour * 60 + now_th.minute
    open_min = _parse_hm(open_time, 8 * 60)
    close_min = _parse_hm(close_time, 20 * 60)

    if open_min < close_min:
        within_hours = open_min <= now_min < close_min
    elif open_min > close_min:
        within_hours = now_min >= open_min or now_min < close_min
    else:
        within_hours = True

    paused_by_schedule = auto_sched and (not within_hours)

    return {
        "paper_capacity": capacity,
        "paper_remaining": remaining,
        "paper_low_threshold": threshold,
        "auto_pause_low_paper": auto_pause,
        "paper_is_low": is_low,
        "paused_by_paper": paused_by_paper,
        "auto_schedule_enabled": auto_sched,
        "open_time": open_time,
        "close_time": close_time,
        "within_operating_hours": within_hours,
        "paused_by_schedule": paused_by_schedule,
        "contact_phone": get_setting("contact_phone", ""),
        "contact_line": get_setting("contact_line", ""),
    }


@app.get("/api/public/config")
def public_config():
    pricing = get_runtime_pricing()
    st = printer.status()
    q_sum = get_queue_summary()
    pc = get_paper_and_contact()
    pp_id = get_setting("promptpay_id", settings.promptpay_id)
    shop_name = (
        get_setting("shop_name", "")
        or get_setting("promptpay_name", settings.promptpay_name)
        or "ระบบบริการพิมพ์เอกสาร"
    )
    pp_account_name = (
        get_setting(
            "promptpay_account_name",
            getattr(settings, "promptpay_account_name", "นายนำโชค พันธุ์วิชัย"),
        )
        or "นายนำโชค พันธุ์วิชัย"
    )
    maint = get_setting("maintenance_mode", "0") == "1"
    service_open = (not maint) and (not pc["paused_by_paper"]) and (not pc["paused_by_schedule"])

    return {
        "shop_name": shop_name,
        "service_name": shop_name,
        "service_open": service_open,
        "maintenance_mode": maint,
        **pc,
        "announcement": get_setting("announcement", ""),
        "kiosk_url": get_setting("kiosk_url", "http://localhost:5173"),
        "promptpay_configured": bool(pp_id.strip()),
        "promptpay_id": mask_promptpay(pp_id),
        "promptpay_masked": mask_promptpay(pp_id),
        "promptpay_name": shop_name,
        "promptpay_account_name": pp_account_name,
        "pricing": pricing,
        "queue": q_sum,
        "printer": {
            "online": st.online,
            "fault": st.fault,
            "reasons": st.reasons,
        },
    }

@app.get("/api/public/queue")
def public_queue():
    st = printer.status()
    data = get_queue_summary()
    data["printer"] = {"online": st.online, "fault": st.fault, "reasons": st.reasons}
    return data


@app.get("/api/public/orders/{order_id}")
def public_lookup_order(order_id: str):
    return get_order_view(order_id.strip(), include_qr=False)


@app.post("/api/documents")
def upload_doc(background: BackgroundTasks, file: UploadFile = File(...)):
    pc = get_paper_and_contact()
    if pc["paused_by_schedule"]:
        raise HTTPException(503, f"ขณะนี้อยู่นอกเวลาทำการ เปิดรับคิวเวลา {pc['open_time']} - {pc['close_time']} น.")
    if get_setting("maintenance_mode", "0") == "1" or pc["paused_by_paper"]:
        raise HTTPException(503, "ขณะนี้พักรับคิวพิมพ์ชั่วคราว กรุณาติดต่อผู้ดูแลระบบ")
    try:
        doc_id, token = save_upload(file.file, file.filename)
    except DocumentError as e:
        raise HTTPException(400, e.message)
    except Exception as e:
        log.exception("Upload failed")
        raise HTTPException(500, f"อัปโหลดเข้าเซิร์ฟเวอร์ไม่สำเร็จ: {e}")
    background.add_task(process_document, doc_id)
    return {"document_id": doc_id, "access_token": token}

@app.post("/api/documents/chunk")
def upload_doc_chunk(background: BackgroundTasks, payload: dict):
    import base64, shutil, re
    pc = get_paper_and_contact()
    if pc["paused_by_schedule"]:
        raise HTTPException(503, f"ขณะนี้อยู่นอกเวลาทำการ เปิดรับคิวเวลา {pc['open_time']} - {pc['close_time']} น.")
    if get_setting("maintenance_mode", "0") == "1" or pc["paused_by_paper"]:
        raise HTTPException(503, "ขณะนี้พักรับคิวพิมพ์ชั่วคราว กรุณาติดต่อผู้ดูแลระบบ")

    upload_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(payload.get("upload_id") or ""))
    if not upload_id:
        raise HTTPException(400, "upload_id ไม่ถูกต้อง")

    idx = int(payload.get("index", 0))
    total = int(payload.get("total", 1))
    filename = base64.b64decode(payload["filename_b64"]).decode("utf-8", errors="replace") if payload.get("filename_b64") else (payload.get("filename") or "document.pdf")
    b64_data = payload.get("data") or ""

    chunk_dir = Path("/workspace/tmp_uploads/chunks") / upload_id
    chunk_dir.mkdir(parents=True, exist_ok=True)
    part_path = chunk_dir / f"{idx:05d}.part"
    part_path.write_bytes(base64.b64decode(b64_data))

    if idx < total - 1:
        return {"status": "part", "index": idx}

    full_path = chunk_dir / "full.bin"
    try:
        with open(full_path, "wb") as out:
            for i in range(total):
                p_file = chunk_dir / f"{i:05d}.part"
                if not p_file.exists():
                    raise HTTPException(400, f"ไฟล์ชิ้นส่วนที่ {i} สูญหาย กรุณาอัปโหลดใหม่")
                with open(p_file, 'rb') as pf:
                    shutil.copyfileobj(pf, out, 512 * 1024)
                p_file.unlink(missing_ok=True)
        with open(full_path, "rb") as f_in:
            doc_id, token = save_upload(f_in, filename)
    except DocumentError as e:
        raise HTTPException(400, e.message)
    except HTTPException:
        raise
    except Exception as e:
        log.exception("Upload chunk failed")
        raise HTTPException(500, f"อัปโหลดเข้าเซิร์ฟเวอร์ไม่สำเร็จ: {e}")
    finally:
        shutil.rmtree(chunk_dir, ignore_errors=True)

    background.add_task(process_document, doc_id)
    return {"status": "done", "document_id": doc_id, "access_token": token}


@app.post("/api/documents/b64")
def upload_doc_b64(background: BackgroundTasks, payload: dict):
    import base64, io
    pc = get_paper_and_contact()
    if pc["paused_by_schedule"]:
        raise HTTPException(503, f"ขณะนี้อยู่นอกเวลาทำการ เปิดรับคิวเวลา {pc['open_time']} - {pc['close_time']} น.")
    if get_setting("maintenance_mode", "0") == "1" or pc["paused_by_paper"]:
        raise HTTPException(503, "ขณะนี้พักรับคิวพิมพ์ชั่วคราว กรุณาติดต่อผู้ดูแลระบบ")
    filename = payload.get("filename") or "document.docx"
    b64_data = payload.get("data") or ""
    try:
        raw_bytes = base64.b64decode(b64_data)
        doc_id, token = save_upload(io.BytesIO(raw_bytes), filename)
    except DocumentError as e:
        raise HTTPException(400, e.message)
    except Exception as e:
        log.exception("Upload b64 failed")
        raise HTTPException(500, f"อัปโหลดเข้าเซิร์ฟเวอร์ไม่สำเร็จ: {e}")
    background.add_task(process_document, doc_id)
    return {"document_id": doc_id, "access_token": token}

@app.get("/api/documents/{doc_id}")
def get_doc(doc_id: str, token: str = Depends(get_token)):
    doc = query_one("SELECT * FROM documents WHERE id=%s", (doc_id,))
    if not doc or not token_matches(token, doc["token_hash"]):
        raise HTTPException(404, "ไม่พบเอกสาร")
    pages = query(
        "SELECT page_no, detected_type, color_ratio FROM pages WHERE document_id=%s ORDER BY page_no",
        (doc_id,),
    )
    summary = {"color": 0, "mono": 0, "blank": 0}
    for p in pages:
        summary[p["detected_type"]] = summary.get(p["detected_type"], 0) + 1
    return {
        "id": doc["id"],
        "status": doc["status"],
        "error_message": doc["error_message"],
        "original_name": doc["original_name"],
        "size_bytes": doc["size_bytes"],
        "page_count": doc["page_count"],
        "pages": pages,
        "summary": summary,
        "pricing": get_runtime_pricing(),
    }


@app.get("/api/documents/{doc_id}/pages/{page_no}/preview")
def get_preview(doc_id: str, page_no: int, token: str = Depends(get_token)):
    doc = query_one("SELECT token_hash FROM documents WHERE id=%s", (doc_id,))
    if not doc or not token_matches(token, doc["token_hash"]):
        raise HTTPException(404)
    pg = query_one(
        "SELECT preview_object_key FROM pages WHERE document_id=%s AND page_no=%s",
        (doc_id, page_no),
    )
    if not pg or not pg["preview_object_key"]:
        raise HTTPException(404)
    img_bytes = s3_get_bytes(pg["preview_object_key"])
    return Response(content=img_bytes, media_type="image/png")


class OrderIn(BaseModel):
    document_id: str
    selected_pages: list[int]
    copies: int = 1
    color_mode: Literal["auto", "mono"] = "auto"


@app.post("/api/orders/quote")
def quote_order(body: OrderIn, token: str = Depends(get_token)):
    doc = query_one("SELECT * FROM documents WHERE id=%s AND status='ready'", (body.document_id,))
    if not doc or not token_matches(token, doc["token_hash"]):
        raise HTTPException(404, "ไม่พบเอกสารที่พร้อมใช้งาน")
    try:
        return quote_for(body.document_id, body.selected_pages, body.copies, body.color_mode).to_dict()
    except PricingError as e:
        raise HTTPException(400, str(e))


def _normalize_payment_status(raw_status: str | None) -> str:
    if raw_status == "verifying":
        return "slip_uploaded"
    return raw_status or "pending"


def get_order_view(order_id: str, include_qr: bool = True) -> dict:
    o = query_one("SELECT * FROM orders WHERE id=%s", (order_id,))
    if not o:
        raise HTTPException(404, "ไม่พบรหัสคำสั่งพิมพ์นี้ในระบบ")
    p = query_one(
        "SELECT status, qr_payload, slip_object_key, slip_uploaded_at, expires_at, paid_at FROM payments WHERE order_id=%s",
        (order_id,),
    )
    j = query_one("SELECT backend_job_id, state, progress_pct, state_reasons FROM print_jobs WHERE order_id=%s", (order_id,))
    st = printer.status()
    pos, ahead, wait_sec = get_order_queue_position(order_id)
    plan = o["page_plan"] if isinstance(o["page_plan"], list) else json.loads(o["page_plan"])
    pp_id = get_setting("promptpay_id", settings.promptpay_id)
    shop_name = (
        get_setting("shop_name", "")
        or get_setting("promptpay_name", settings.promptpay_name)
        or "ระบบบริการพิมพ์เอกสาร"
    )
    pp_account_name = (
        get_setting("promptpay_account_name", settings.promptpay_account_name)
        or "นายนำโชค พันธุ์วิชัย"
    )

    pay_view = None
    if p:
        pay_view = {
            "status": _normalize_payment_status(p["status"]),
            "qr_payload": p["qr_payload"] if include_qr else "",
            "has_slip": bool(p["slip_object_key"]),
            "slip_uploaded_at": to_iso(p["slip_uploaded_at"]),
            "expires_at": to_iso(p["expires_at"]),
            "paid_at": to_iso(p["paid_at"]),
            "promptpay_id": mask_promptpay(pp_id),
            "promptpay_name": shop_name,
            "promptpay_account_name": pp_account_name,
        }

    return {
        "id": o["id"],
        "short_id": o["id"][-6:].upper(),
        "shop_name": shop_name,
        "document_id": o["document_id"],
        "status": o["status"],
        "priority": o.get("priority", 0),
        "copies": o["copies"],
        "color_mode": o["color_mode"],
        "page_plan": plan,
        "mono_pages": o["mono_pages"],
        "color_pages": o["color_pages"],
        "blank_pages": o["blank_pages"],
        "amount_satang": o["amount_satang"],
        "queue_position": pos,
        "queue_ahead": ahead,
        "estimated_wait_seconds": wait_sec,
        "payment": pay_view,
        "print_job": dict(j) if j else None,
        "printer": {
            "online": st.online,
            "reasons": st.reasons,
            "fault": st.fault,
        },
        "created_at": to_iso(o["created_at"]),
    }

@app.post("/api/orders")
def create_order(body: OrderIn, token: str = Depends(get_token)):
    pc = get_paper_and_contact()
    if pc["paused_by_schedule"]:
        raise HTTPException(503, f"ขณะนี้อยู่นอกเวลาทำการ เปิดรับคิวเวลา {pc['open_time']} - {pc['close_time']} น.")
    if get_setting("maintenance_mode", "0") == "1" or pc["paused_by_paper"]:
        raise HTTPException(503, "ขณะนี้พักรับคิวพิมพ์ชั่วคราว หรือกระดาษในถาดใกล้หมด")
    doc = query_one("SELECT * FROM documents WHERE id=%s AND status='ready'", (body.document_id,))
    if not doc or not token_matches(token, doc["token_hash"]):
        raise HTTPException(404, "ไม่พบเอกสารที่พร้อมใช้งาน")
    try:
        q = quote_for(body.document_id, body.selected_pages, body.copies, body.color_mode)
    except PricingError as e:
        raise HTTPException(400, str(e))

    needed_sheets = (q.mono_pages + q.color_pages) * q.copies
    if needed_sheets > pc["paper_remaining"]:
        raise HTTPException(
            400,
            f"กระดาษในถาดเหลือ {pc['paper_remaining']} แผ่น ไม่พอสำหรับรายการนี้ ({needed_sheets} แผ่น) กรุณาลดจำนวนชุดหรือติดต่อแอดมิน",
        )

    order_id = new_id("ord")
    charge_id = new_id("chg")
    expires_at = now_utc(timedelta(minutes=settings.payment_expire_minutes))
    pp_id = get_setting("promptpay_id", settings.promptpay_id)
    qr_payload = generate_promptpay_payload(pp_id, q.amount_satang)

    with tx() as conn:
        conn.execute(
            """
            INSERT INTO orders(
              id, document_id, token_hash, page_plan, copies, color_mode,
              mono_pages, color_pages, blank_pages,
              price_mono_satang, price_color_satang, amount_satang,
              priority, status, created_at, updated_at
            )
            VALUES (%s,%s,%s,%s::jsonb,%s,%s,%s,%s,%s,%s,%s,%s, 0, 'awaiting_payment', NOW(), NOW())
            """,
            (
                order_id,
                doc["id"],
                doc["token_hash"],
                json.dumps(q.page_plan),
                q.copies,
                q.color_mode,
                q.mono_pages,
                q.color_pages,
                q.blank_pages,
                q.price_mono_satang,
                q.price_color_satang,
                q.amount_satang,
            ),
        )
        conn.execute(
            """
            INSERT INTO payments(id, order_id, provider, provider_charge_id, amount_satang, currency, status, qr_payload, expires_at)
            VALUES (%s, %s, 'promptpay', %s, %s, 'THB', 'pending', %s, %s)
            """,
            (new_id("pay"), order_id, charge_id, q.amount_satang, qr_payload, expires_at),
        )
        audit(conn, "customer", "order_created", order_id, f"{q.amount_satang / 100:.2f} THB")

    return get_order_view(order_id)


@app.get("/api/orders/{order_id}")
def get_order(
    order_id: str,
    x_access_token: str | None = Header(default=None),
    t: str | None = Query(default=None),
):
    o = query_one("SELECT token_hash FROM orders WHERE id=%s", (order_id.strip(),))
    if not o:
        raise HTTPException(404, "ไม่พบรหัสคำสั่งซื้อนี้ในระบบ")
    tok = x_access_token or t
    has_valid_token = bool(tok and token_matches(tok, o["token_hash"]))
    return get_order_view(order_id.strip(), include_qr=has_valid_token)


@app.post("/api/orders/{order_id}/slip")
def upload_payment_slip(order_id: str, file: UploadFile = File(...), token: str = Depends(get_token)):
    o = query_one("SELECT id, token_hash, status FROM orders WHERE id=%s", (order_id,))
    if not o or not token_matches(token, o["token_hash"]):
        raise HTTPException(404, "ไม่พบคำสั่งพิมพ์")
    if o["status"] not in ("awaiting_payment", "verifying"):
        raise HTTPException(400, "คำสั่งพิมพ์นี้ไม่อยู่ในสถานะรอชำระเงิน")

    data = file.file.read(10 * 1024 * 1024 + 1)
    if not data or len(data) < 512 or len(data) > 10 * 1024 * 1024:
        raise HTTPException(400, "ไฟล์รูปสลิปไม่ถูกต้องหรือมีขนาดเกิน 10 MB")

    # ตรวจสอบว่าเป็นไฟล์รูปภาพจริง
    try:
        img = Image.open(io.BytesIO(data))
        img.verify()
    except Exception:
        raise HTTPException(400, "ไฟล์ที่แนบไม่ใช่รูปภาพสลิปที่ถูกต้อง")

    # ป้องกันการนำรูปสลิปใบเดิมมาอัปโหลดซ้ำ
    slip_hash = hashlib.sha256(data).hexdigest()
    dup = query_one(
        "SELECT order_id FROM payments WHERE slip_hash=%s AND order_id != %s",
        (slip_hash, order_id),
    )
    if dup:
        raise HTTPException(400, "รูปสลิปนี้เคยถูกใช้งานไปแล้ว กรุณาแนบรูปสลิปการโอนเงินใหม่")

    ext = Path(file.filename or "slip.jpg").suffix.lower() or ".jpg"
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    ctype = file.content_type or "image/jpeg"
    slip_key = f"slips/{order_id}_{int(time.time())}{ext}"
    s3_put_bytes(slip_key, data, ctype)

    auto_approve = get_setting("auto_approve_slip", "0") == "1"

    with tx() as conn:
        if auto_approve:
            conn.execute(
                """
                UPDATE payments
                SET slip_object_key=%s, slip_hash=%s, slip_uploaded_at=NOW(), status='successful', paid_at=NOW()
                WHERE order_id=%s
                """,
                (slip_key, slip_hash, order_id),
            )
            transition(conn, order_id, ["awaiting_payment", "verifying"], "paid", "auto_approved_slip", actor="customer")
        else:
            conn.execute(
                """
                UPDATE payments
                SET slip_object_key=%s, slip_hash=%s, slip_uploaded_at=NOW(), status='slip_uploaded'
                WHERE order_id=%s
                """,
                (slip_key, slip_hash, order_id),
            )
            audit(conn, "customer", "slip_uploaded", order_id, slip_key)

    return get_order_view(order_id)


@app.post("/api/orders/{order_id}/cancel")
def customer_cancel_order(order_id: str, token: str = Depends(get_token)):
    o = query_one("SELECT id, token_hash FROM orders WHERE id=%s", (order_id,))
    if not o or not token_matches(token, o["token_hash"]):
        raise HTTPException(404, "ไม่พบคำสั่งพิมพ์")
    with tx() as conn:
        transition(conn, order_id, ["awaiting_payment", "verifying"], "cancelled", "customer_cancelled", actor="customer")
    return {"ok": True}


# ==================== ADMIN ROUTES (/api/admin/...) ====================
class AdminLoginIn(BaseModel):
    pin: str


@app.post("/api/admin/login")
def admin_login(body: AdminLoginIn):
    expected = get_setting("admin_pin", settings.admin_pin) or settings.admin_pin
    if expected and not hmac.compare_digest(body.pin.strip(), expected):
        raise HTTPException(401, "รหัส PIN ไม่ถูกต้อง")
    return {"ok": True}


@app.get("/api/admin/overview")
def admin_overview(_: bool = Depends(verify_admin)):
    rev = query_one(
        """
        SELECT
          COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN amount_satang ELSE 0 END), 0) AS total_revenue_satang,
          COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') AND created_at >= CURRENT_DATE THEN amount_satang ELSE 0 END), 0) AS today_revenue_satang,
          COUNT(*) AS total_orders,
          COALESCE(SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END), 0) AS completed_orders,
          COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing') THEN 1 ELSE 0 END), 0) AS active_queue_count,
          COALESCE(SUM(CASE WHEN status='completed' THEN mono_pages * copies ELSE 0 END), 0) AS mono_sheets_used,
          COALESCE(SUM(CASE WHEN status='completed' THEN color_pages * copies ELSE 0 END), 0) AS color_sheets_used
        FROM orders
        """
    ) or {}

    slips = query_one(
        """
        SELECT COUNT(*) AS cnt
        FROM payments p
        JOIN orders o ON o.id = p.order_id
        WHERE p.status IN ('verifying', 'slip_uploaded') AND o.status IN ('awaiting_payment', 'verifying')
        """
    )
    doc_stat = query_one(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes FROM documents WHERE status != 'deleted'"
    ) or {}

    st = printer.status()
    pricing = get_runtime_pricing()
    shop_name = (
        get_setting("shop_name", "")
        or get_setting("promptpay_name", settings.promptpay_name)
        or "ระบบบริการพิมพ์เอกสาร"
    )
    pp_account_name = (
        get_setting("promptpay_account_name", settings.promptpay_account_name)
        or "นายนำโชค พันธุ์วิชัย"
    )
    maint = get_setting("maintenance_mode", "0") == "1"
    pending_cnt = int(slips["cnt"]) if slips else 0
    last_pi = get_setting("last_pi_seen", "") or None

    return {
        "stats": {
            "revenue_today_satang": int(rev.get("today_revenue_satang", 0)),
            "revenue_total_satang": int(rev.get("total_revenue_satang", 0)),
            "pending_slip_orders": pending_cnt,
            "active_queue_orders": int(rev.get("active_queue_count", 0)),
            "mono_sheets_printed": int(rev.get("mono_sheets_used", 0)),
            "color_sheets_printed": int(rev.get("color_sheets_used", 0)),
            "stored_documents": int(doc_stat.get("cnt", 0)),
            "stored_bytes": int(doc_stat.get("bytes", 0)),
            "today_revenue_satang": int(rev.get("today_revenue_satang", 0)),
            "total_revenue_satang": int(rev.get("total_revenue_satang", 0)),
            "pending_slip_count": pending_cnt,
            "active_queue_count": int(rev.get("active_queue_count", 0)),
            "total_orders": int(rev.get("total_orders", 0)),
            "completed_orders": int(rev.get("completed_orders", 0)),
        },
        "storage": {
            "file_count": int(doc_stat.get("cnt", 0)),
            "total_bytes": int(doc_stat.get("bytes", 0)),
        },
        "printer": {
            "online": st.online,
            "fault": st.fault,
            "reasons": st.reasons,
            "last_pi_seen": last_pi,
        },
        "settings": {
            **pricing,
            **get_paper_and_contact(),
            "shop_name": shop_name,
            "promptpay_name": shop_name,
            "promptpay_account_name": pp_account_name,
            "promptpay_id": get_setting("promptpay_id", settings.promptpay_id),
            "service_open": not maint,
            "maintenance_mode": maint,
            "auto_approve_slip": get_setting("auto_approve_slip", "0") == "1",
            "announcement": get_setting("announcement", ""),
            "kiosk_url": get_setting("kiosk_url", "http://localhost:5173"),
        },
        "queue": get_queue_summary(),
    }

@app.get("/api/admin/orders")
def admin_list_orders(
    status: str = Query(default="all"),
    q: str = Query(default=""),
    limit: int = Query(default=100, le=300),
    _: bool = Depends(verify_admin),
):
    clauses = ["1=1"]
    params: list = []

    if status in ("verifying", "pending_slip"):
        clauses.append("p.status IN ('verifying', 'slip_uploaded') AND o.status IN ('awaiting_payment','verifying')")
    elif status in ("active", "queue"):
        clauses.append("o.status IN ('paid','queued','printing')")
    elif status != "all":
        clauses.append("o.status = %s")
        params.append(status)

    if q.strip():
        clauses.append("(o.id ILIKE %s OR d.original_name ILIKE %s)")
        like = f"%{q.strip()}%"
        params.extend([like, like])

    params.append(limit)
    where_sql = " AND ".join(clauses)
    rows = query(
        f"""
        SELECT o.*, d.original_name, p.status AS payment_status, p.slip_object_key, p.slip_uploaded_at,
               j.backend_job_id, j.state AS job_state, j.progress_pct
        FROM orders o
        JOIN documents d ON d.id = o.document_id
        LEFT JOIN payments p ON p.order_id = o.id
        LEFT JOIN print_jobs j ON j.order_id = o.id
        WHERE {where_sql}
        ORDER BY
          CASE WHEN p.status IN ('verifying','slip_uploaded') AND o.status='awaiting_payment' THEN 0
               WHEN o.status IN ('printing','queued','paid') THEN 1
               ELSE 2 END,
          o.priority DESC,
          o.created_at DESC
        LIMIT %s
        """,
        tuple(params),
    )

    out = []
    for r in rows:
        item = dict(r)
        item["payment_status"] = _normalize_payment_status(r["payment_status"])
        item["created_at"] = to_iso(r["created_at"])
        item["updated_at"] = to_iso(r["updated_at"])
        item["slip_uploaded_at"] = to_iso(r["slip_uploaded_at"])
        item["has_slip"] = bool(r["slip_object_key"])
        out.append(item)
    return {"orders": out}


@app.get("/api/admin/analytics")
def admin_analytics(days: int = Query(default=7, ge=7, le=90), _: bool = Depends(verify_admin)):
    rows = query(
        """
        WITH date_series AS (
          SELECT ((NOW() AT TIME ZONE 'Asia/Bangkok')::date - offs) AS d
          FROM generate_series(%s::int - 1, 0, -1) AS offs
        ),
        agg AS (
          SELECT
            (created_at AT TIME ZONE 'Asia/Bangkok')::date AS d,
            COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN amount_satang ELSE 0 END), 0) AS revenue_satang,
            COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN 1 ELSE 0 END), 0) AS paid_orders,
            COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_orders,
            COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN mono_pages * copies ELSE 0 END), 0) AS mono_sheets,
            COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN color_pages * copies ELSE 0 END), 0) AS color_sheets
          FROM orders
          WHERE (created_at AT TIME ZONE 'Asia/Bangkok')::date >= (NOW() AT TIME ZONE 'Asia/Bangkok')::date - (%s::int - 1)
          GROUP BY 1
        )
        SELECT
          TO_CHAR(ds.d, 'YYYY-MM-DD') AS date,
          TO_CHAR(ds.d, 'DD/MM') AS label,
          COALESCE(agg.revenue_satang, 0) AS revenue_satang,
          COALESCE(agg.paid_orders, 0) AS paid_orders,
          COALESCE(agg.cancelled_orders, 0) AS cancelled_orders,
          COALESCE(agg.mono_sheets, 0) AS mono_sheets,
          COALESCE(agg.color_sheets, 0) AS color_sheets
        FROM date_series ds
        LEFT JOIN agg ON agg.d = ds.d
        ORDER BY ds.d ASC
        """,
        (days, days),
    )

    daily = [
        {
            "date": r["date"],
            "label": r["label"],
            "revenue_satang": int(r["revenue_satang"] or 0),
            "paid_orders": int(r["paid_orders"] or 0),
            "cancelled_orders": int(r["cancelled_orders"] or 0),
            "mono_sheets": int(r["mono_sheets"] or 0),
            "color_sheets": int(r["color_sheets"] or 0),
        }
        for r in rows
    ]
    total_rev = sum(d["revenue_satang"] for d in daily)
    total_ord = sum(d["paid_orders"] for d in daily)
    total_cancel = sum(d["cancelled_orders"] for d in daily)
    total_mono = sum(d["mono_sheets"] for d in daily)
    total_color = sum(d["color_sheets"] for d in daily)

    return {
        "days": days,
        "daily": daily,
        "summary": {
            "revenue_satang": total_rev,
            "paid_orders": total_ord,
            "avg_order_satang": int(round(total_rev / total_ord)) if total_ord > 0 else 0,
            "cancelled_orders": total_cancel,
            "mono_sheets": total_mono,
            "color_sheets": total_color,
        },
    }


@app.get("/api/admin/analytics/export.csv")
def admin_export_analytics_csv(
    days: int = Query(default=30, ge=1, le=365),
    report_type: str = Query(default="daily"),
    _: bool = Depends(verify_admin),
):
    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)

    if report_type == "orders":
        rows = query(
            """
            SELECT
              o.id,
              TO_CHAR(o.created_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI:SS') AS created_th,
              d.original_name,
              o.status,
              p.status AS payment_status,
              o.color_mode,
              o.mono_pages,
              o.color_pages,
              o.blank_pages,
              o.copies,
              o.amount_satang
            FROM orders o
            JOIN documents d ON d.id = o.document_id
            LEFT JOIN payments p ON p.order_id = o.id
            WHERE (o.created_at AT TIME ZONE 'Asia/Bangkok')::date >= (NOW() AT TIME ZONE 'Asia/Bangkok')::date - (%s::int - 1)
            ORDER BY o.created_at DESC
            """,
            (days,),
        )
        writer.writerow([
            "รหัสออเดอร์",
            "วัน-เวลา (ไทย)",
            "ชื่อไฟล์เอกสาร",
            "สถานะออเดอร์",
            "สถานะชำระเงิน",
            "โหมดสี",
            "หน้าขาวดำ",
            "หน้าสี",
            "หน้าว่าง",
            "จำนวนชุด",
            "รวมแผ่นพิมพ์",
            "ยอดชำระ (บาท)",
        ])
        for r in rows:
            sheets = (int(r["mono_pages"] or 0) + int(r["color_pages"] or 0)) * int(r["copies"] or 1)
            writer.writerow([
                r["id"],
                r["created_th"] or "",
                r["original_name"] or "",
                r["status"],
                _normalize_payment_status(r["payment_status"]),
                r["color_mode"],
                r["mono_pages"],
                r["color_pages"],
                r["blank_pages"],
                r["copies"],
                sheets,
                f"{(r['amount_satang'] or 0) / 100:.2f}",
            ])
        filename = f"printkiosk_orders_{days}d.csv"
    else:
        rows = query(
            """
            WITH date_series AS (
              SELECT ((NOW() AT TIME ZONE 'Asia/Bangkok')::date - offs) AS d
              FROM generate_series(%s::int - 1, 0, -1) AS offs
            ),
            agg AS (
              SELECT
                (created_at AT TIME ZONE 'Asia/Bangkok')::date AS d,
                COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN 1 ELSE 0 END), 0) AS paid_orders,
                COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_orders,
                COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN mono_pages * copies ELSE 0 END), 0) AS mono_sheets,
                COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN color_pages * copies ELSE 0 END), 0) AS color_sheets,
                COALESCE(SUM(CASE WHEN status IN ('paid','queued','printing','completed') THEN amount_satang ELSE 0 END), 0) AS revenue_satang
              FROM orders
              WHERE (created_at AT TIME ZONE 'Asia/Bangkok')::date >= (NOW() AT TIME ZONE 'Asia/Bangkok')::date - (%s::int - 1)
              GROUP BY 1
            )
            SELECT
              TO_CHAR(ds.d, 'YYYY-MM-DD') AS date_str,
              COALESCE(agg.paid_orders, 0) AS paid_orders,
              COALESCE(agg.cancelled_orders, 0) AS cancelled_orders,
              COALESCE(agg.mono_sheets, 0) AS mono_sheets,
              COALESCE(agg.color_sheets, 0) AS color_sheets,
              COALESCE(agg.revenue_satang, 0) AS revenue_satang
            FROM date_series ds
            LEFT JOIN agg ON agg.d = ds.d
            ORDER BY ds.d DESC
            """,
            (days, days),
        )
        writer.writerow([
            "วันที่",
            "ออเดอร์ชำระแล้ว (รายการ)",
            "ออเดอร์ยกเลิก (รายการ)",
            "กระดาษขาวดำ (แผ่น)",
            "กระดาษสี (แผ่น)",
            "รวมกระดาษทั้งหมด (แผ่น)",
            "รายได้รวม (บาท)",
        ])
        for r in rows:
            mono_s = int(r["mono_sheets"] or 0)
            color_s = int(r["color_sheets"] or 0)
            writer.writerow([
                r["date_str"],
                int(r["paid_orders"] or 0),
                int(r["cancelled_orders"] or 0),
                mono_s,
                color_s,
                mono_s + color_s,
                f"{int(r['revenue_satang'] or 0) / 100:.2f}",
            ])
        filename = f"printkiosk_daily_revenue_{days}d.csv"

    return StreamingResponse(
        iter([buf.getvalue().encode("utf-8")]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )



@app.get("/api/admin/orders/{order_id}/slip")
def admin_view_slip(order_id: str, _: bool = Depends(verify_admin)):
    p = query_one("SELECT slip_object_key FROM payments WHERE order_id=%s", (order_id,))
    if not p or not p["slip_object_key"]:
        raise HTTPException(404, "ไม่พบรูปสลิป")
    ext = Path(p["slip_object_key"]).suffix.lower()
    media = "image/png" if ext == ".png" else ("image/webp" if ext == ".webp" else "image/jpeg")
    return Response(content=s3_get_bytes(p["slip_object_key"]), media_type=media)


@app.get("/api/admin/orders/{order_id}/pdf")
def admin_view_pdf(order_id: str, _: bool = Depends(verify_admin)):
    o = query_one(
        """
        SELECT o.print_pdf_key, d.pdf_object_key
        FROM orders o
        JOIN documents d ON d.id = o.document_id
        WHERE o.id = %s
        """,
        (order_id,),
    )
    if not o:
        raise HTTPException(404)
    key = o["print_pdf_key"] or o["pdf_object_key"]
    if not key:
        raise HTTPException(404)
    return Response(content=s3_get_bytes(key), media_type="application/pdf")


@app.post("/api/admin/orders/{order_id}/approve")
@app.post("/api/admin/orders/{order_id}/mark-paid")
def admin_approve_payment(order_id: str, _: bool = Depends(verify_admin)):
    with tx() as conn:
        conn.execute("UPDATE payments SET status='successful', paid_at=NOW() WHERE order_id=%s", (order_id,))
        transition(conn, order_id, ["awaiting_payment", "verifying"], "paid", "admin_approved", actor="admin")
    return {"ok": True}


@app.post("/api/admin/orders/{order_id}/reject-slip")
def admin_reject_slip(order_id: str, _: bool = Depends(verify_admin)):
    with tx() as conn:
        conn.execute("UPDATE payments SET status='rejected', slip_hash=NULL WHERE order_id=%s", (order_id,))
        audit(conn, "admin", "slip_rejected", order_id, "แอดมินปฏิเสธรูปสลิป")
    return {"ok": True}


@app.post("/api/admin/orders/{order_id}/priority")
def admin_bump_priority(order_id: str, _: bool = Depends(verify_admin)):
    with tx() as conn:
        conn.execute("UPDATE orders SET priority = priority + 10, updated_at=NOW() WHERE id=%s", (order_id,))
        audit(conn, "admin", "priority_bumped", order_id, "+10")
    return {"ok": True}


@app.post("/api/admin/orders/{order_id}/complete")
def admin_complete_order(order_id: str, _: bool = Depends(verify_admin)):
    with tx() as conn:
        conn.execute(
            """
            INSERT INTO print_jobs(order_id, printer_name, state, progress_pct, completed_at)
            VALUES (%s, %s, 'completed', 100, NOW())
            ON CONFLICT (order_id) DO UPDATE SET state='completed', progress_pct=100, completed_at=NOW()
            """,
            (order_id, settings.printer_name),
        )
        transition(conn, order_id, ["paid", "queued", "printing"], "completed", "admin_completed", actor="admin")
    return {"ok": True}


@app.post("/api/admin/orders/{order_id}/reprint")
def admin_reprint(order_id: str, _: bool = Depends(verify_admin)):
    with tx() as conn:
        conn.execute(
            "UPDATE orders SET status='paid', failure_reason=NULL, updated_at=NOW() WHERE id=%s",
            (order_id,),
        )
        audit(conn, "admin", "reprint_requested", order_id)
    return {"ok": True}


@app.post("/api/admin/orders/{order_id}/cancel")
def admin_cancel_order(order_id: str, _: bool = Depends(verify_admin)):
    with tx() as conn:
        transition(
            conn,
            order_id,
            ["awaiting_payment", "verifying", "paid", "queued", "printing", "failed"],
            "cancelled",
            "admin_cancelled",
            actor="admin",
        )
    return {"ok": True}

@app.post("/api/admin/settings")
def admin_update_settings(body: dict, _: bool = Depends(verify_admin)):
    with tx() as conn:
        if "price_mono_satang" in body:
            set_setting(conn, "price_mono_satang", str(max(0, int(body["price_mono_satang"]))))
        if "price_color_satang" in body:
            set_setting(conn, "price_color_satang", str(max(0, int(body["price_color_satang"]))))
        if "color_tolerance_percent" in body:
            ratio = max(0.0, min(100.0, float(body["color_tolerance_percent"]))) / 100.0
            set_setting(conn, "color_ratio_threshold", str(ratio))
        elif "color_ratio_threshold" in body:
            set_setting(conn, "color_ratio_threshold", str(float(body["color_ratio_threshold"])))
        if "max_copies" in body:
            set_setting(conn, "max_copies", str(max(1, int(body["max_copies"]))))
        if "promptpay_id" in body:
            set_setting(conn, "promptpay_id", str(body["promptpay_id"]).strip())
        if "promptpay_account_name" in body:
            set_setting(conn, "promptpay_account_name", str(body["promptpay_account_name"]).strip())
        if "shop_name" in body:
            clean_shop = str(body["shop_name"]).strip()
            set_setting(conn, "shop_name", clean_shop)
            set_setting(conn, "promptpay_name", clean_shop)
        elif "promptpay_name" in body:
            set_setting(conn, "promptpay_name", str(body["promptpay_name"]).strip())
        if "service_open" in body:
            set_setting(conn, "maintenance_mode", "0" if body["service_open"] else "1")
        elif "maintenance_mode" in body:
            set_setting(conn, "maintenance_mode", "1" if body["maintenance_mode"] else "0")
        if "auto_approve_slip" in body:
            set_setting(conn, "auto_approve_slip", "1" if body["auto_approve_slip"] else "0")
        if "announcement" in body:
            set_setting(conn, "announcement", str(body["announcement"]).strip())
        if "kiosk_url" in body:
            set_setting(conn, "kiosk_url", str(body["kiosk_url"]).strip())
        if "paper_capacity" in body:
            set_setting(conn, "paper_capacity", str(max(1, _safe_int(body["paper_capacity"], 500))))
        if "paper_remaining" in body:
            set_setting(conn, "paper_remaining", str(max(0, _safe_int(body["paper_remaining"], 0))))
        if "paper_add" in body:
            cap_row = conn.execute("SELECT value FROM system_settings WHERE key='paper_capacity'").fetchone()
            rem_row = conn.execute("SELECT value FROM system_settings WHERE key='paper_remaining'").fetchone()
            cap = max(1, _safe_int(cap_row["value"] if cap_row else None, 500))
            rem = max(0, _safe_int(rem_row["value"] if rem_row else None, cap))
            added = _safe_int(body["paper_add"], 0)
            set_setting(conn, "paper_remaining", str(min(cap, max(0, rem + added))))
        if "paper_low_threshold" in body:
            set_setting(conn, "paper_low_threshold", str(max(0, _safe_int(body["paper_low_threshold"], 20))))
        if "auto_pause_low_paper" in body:
            set_setting(conn, "auto_pause_low_paper", "1" if body["auto_pause_low_paper"] else "0")
        if "auto_schedule_enabled" in body:
            set_setting(conn, "auto_schedule_enabled", "1" if body["auto_schedule_enabled"] else "0")
        if "open_time" in body:
            set_setting(conn, "open_time", str(body["open_time"]).strip() or "08:00")
        if "close_time" in body:
            set_setting(conn, "close_time", str(body["close_time"]).strip() or "20:00")
        if "contact_phone" in body:
            set_setting(conn, "contact_phone", str(body["contact_phone"]).strip())
        if "contact_line" in body:
            set_setting(conn, "contact_line", str(body["contact_line"]).strip())
        if body.get("new_admin_pin"):
            set_setting(conn, "admin_pin", str(body["new_admin_pin"]).strip())

        safe_log = {k: v for k, v in body.items() if k != "new_admin_pin"}
        audit(conn, "admin", "settings_updated", None, json.dumps(safe_log, ensure_ascii=False))
    return {"ok": True, "pricing": get_runtime_pricing()}

@app.post("/api/admin/printer")
def set_printer_fault(body: dict, _: bool = Depends(verify_admin)):
    printer.fault = str(body.get("fault", ""))
    st = printer.status()
    return {"online": st.online, "fault": st.fault, "reasons": st.reasons}


@app.post("/api/admin/cleanup")
def admin_cleanup(body: dict | None = None, _: bool = Depends(verify_admin)):
    payload = body or {}
    raw_hours = payload.get("hours", payload.get("older_than_hours", settings.retention_hours))
    hours = int(raw_hours)
    cutoff = now_utc(-timedelta(hours=max(0, hours)))

    docs = query(
        """
        SELECT d.id, d.pdf_object_key
        FROM documents d
        WHERE d.status != 'deleted'
          AND d.created_at <= %s
          AND NOT EXISTS (
            SELECT 1 FROM orders o WHERE o.document_id=d.id AND o.status IN ('awaiting_payment','paid','queued','printing')
          )
        """,
        (cutoff,),
    )
    deleted_keys: list[str] = []
    for d in docs:
        if d["pdf_object_key"]:
            deleted_keys.append(d["pdf_object_key"])
        for pg in query("SELECT preview_object_key FROM pages WHERE document_id=%s", (d["id"],)):
            if pg["preview_object_key"]:
                deleted_keys.append(pg["preview_object_key"])
        for od in query("SELECT print_pdf_key FROM orders WHERE document_id=%s", (d["id"],)):
            if od["print_pdf_key"]:
                deleted_keys.append(od["print_pdf_key"])

    s3_delete_keys(deleted_keys)
    with tx() as conn:
        for d in docs:
            conn.execute("UPDATE documents SET status='deleted', pdf_object_key=NULL WHERE id=%s", (d["id"],))
        audit(conn, "admin", "storage_cleanup", None, f"Removed {len(deleted_keys)} objects")
    return {"ok": True, "deleted_documents": len(docs), "deleted_objects": len(deleted_keys)}


@app.get("/api/admin/audit-logs")
def admin_audit_logs(limit: int = Query(default=100, le=300), _: bool = Depends(verify_admin)):
    rows = query("SELECT * FROM audit_log ORDER BY id DESC LIMIT %s", (limit,))
    for r in rows:
        r["at"] = to_iso(r["at"])
    return {"logs": rows}


# ==================== RASPBERRY PI 4 AGENT ROUTES ====================
@app.post("/api/agent/poll")
def agent_poll(body: dict | None = None, _: bool = Depends(verify_agent)):
    with tx() as conn:
        set_setting(conn, "last_pi_seen", to_iso(now_utc()) or "")

    if body and "printer_fault" in body:
        printer.fault = str(body.get("printer_fault") or "")
    row = query_one(
        "SELECT * FROM orders WHERE status='queued' AND print_pdf_key IS NOT NULL ORDER BY priority DESC, updated_at ASC LIMIT 1"
    )
    if not row:
        return {"job": None}
    with tx() as conn:
        if not transition(conn, row["id"], ["queued"], "printing", actor="pi_agent"):
            return {"job": None}
        conn.execute(
            """
            INSERT INTO print_jobs(order_id, printer_name, backend_job_id, state, progress_pct, submitted_at)
            VALUES (%s, %s, 'pi-agent', 'processing', 10, NOW())
            ON CONFLICT (order_id) DO UPDATE SET state='processing', progress_pct=10, submitted_at=NOW()
            """,
            (row["id"], settings.printer_name),
        )
    return {
        "job": {
            "order_id": row["id"],
            "copies": row["copies"],
            "color_mode": row["color_mode"],
            "pdf_url": f"/api/agent/jobs/{row['id']}/pdf",
        }
    }


@app.get("/api/agent/jobs/{order_id}/pdf")
def agent_download_pdf(order_id: str, _: bool = Depends(verify_agent)):
    o = query_one("SELECT print_pdf_key FROM orders WHERE id=%s", (order_id,))
    if not o or not o["print_pdf_key"]:
        raise HTTPException(404)
    return Response(content=s3_get_bytes(o["print_pdf_key"]), media_type="application/pdf")


@app.post("/api/agent/jobs/{order_id}/status")
def agent_report_status(order_id: str, body: dict, _: bool = Depends(verify_agent)):
    state_str = str(body.get("state", "processing"))
    pct = int(body.get("progress_pct", 50))
    reason = str(body.get("reason", ""))
    with tx() as conn:
        conn.execute(
            """
            UPDATE print_jobs
            SET state=%s, progress_pct=%s, state_reasons=%s,
                completed_at=CASE WHEN %s='completed' THEN NOW() ELSE completed_at END
            WHERE order_id=%s
            """,
            (state_str, pct, reason, state_str, order_id),
        )
        if state_str == "completed":
            transition(conn, order_id, ["printing"], "completed", actor="pi_agent")
        elif state_str == "failed":
            transition(conn, order_id, ["printing"], "failed", reason or "pi_print_failed", actor="pi_agent")
    return {"ok": True}
