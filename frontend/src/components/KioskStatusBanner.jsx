import { useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "";

export default function KioskStatusBanner({ onReadyChange }) {
  const [status, setStatus] = useState({
    loading: true,
    online: true,
    printer_ready: true,
    ready_for_service: true,
    printer_detail: "",
  });

  useEffect(() => {
    let mounted = true;

    const fetchStatus = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/kiosk/status`);
        if (!res.ok) throw new Error("Status check failed");
        const data = await res.json();
        if (mounted) {
          setStatus({ loading: false, ...data });
          onReadyChange?.(Boolean(data.ready_for_service));
        }
      } catch {
        if (mounted) {
          setStatus({
            loading: false,
            online: false,
            printer_ready: false,
            ready_for_service: false,
            printer_detail: "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ของตู้พิมพ์ได้",
          });
          onReadyChange?.(false);
        }
      }
    };

    fetchStatus();
    const timer = setInterval(fetchStatus, 10000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [onReadyChange]);

  if (status.loading) return null;

  if (status.ready_for_service) {
    return (
      <div className="mb-4 flex items-center justify-end">
        <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 border border-emerald-200">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          ตู้พิมพ์พร้อมให้บริการ
        </span>
      </div>
    );
  }

  return (
    <div className="mb-6 rounded-xl border border-red-300 bg-red-50 p-4 text-red-800 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="text-xl">⚠️</span>
        <div>
          <h3 className="font-bold text-base">
            {!status.online
              ? "ตู้บริการพิมพ์เอกสารกำลังออฟไลน์ชั่วคราว"
              : "เครื่องพิมพ์ยังไม่พร้อมใช้งานในขณะนี้"}
          </h3>
          <p className="mt-1 text-sm text-red-700">
            ระบบปิดการอัปโหลดและชำระเงินชั่วคราวเพื่อป้องกันยอดเงินค้าง ({status.printer_detail}) กรุณารอสักครู่หรือติดต่อผู้ดูแลระบบ
          </p>
        </div>
      </div>
    </div>
  );
}
