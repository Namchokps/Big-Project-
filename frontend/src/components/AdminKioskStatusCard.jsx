import { useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "";

export default function AdminKioskStatusCard() {
  const [data, setData] = useState(null);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/kiosk/status`);
        const json = await res.json();
        if (mounted) setData(json);
      } catch {
        if (mounted) {
          setData({
            online: false,
            printer_ready: false,
            seconds_since_last_seen: null,
            printer_detail: "เชื่อมต่อ Backend ไม่สำเร็จ",
          });
        }
      }
    };

    load();
    const timer = setInterval(load, 5000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const isOnline = Boolean(data?.online);
  const isPrinterReady = Boolean(data?.printer_ready);

  const formatLastSeen = (sec) => {
    if (sec === null || sec === undefined) return "ยังไม่เคยเชื่อมต่อ";
    if (sec < 60) return `${sec} วินาทีที่แล้ว`;
    const mins = Math.floor(sec / 60);
    return `${mins} นาทีที่แล้ว`;
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            สถานะตู้ Raspberry Pi (Heartbeat)
          </p>
          <div className="mt-1 flex items-center gap-2">
            <span
              className={`h-3 w-3 rounded-full ${
                isOnline ? "bg-emerald-500 animate-pulse" : "bg-red-500"
              }`}
            />
            <span
              className={`text-lg font-bold ${
                isOnline ? "text-emerald-700" : "text-red-600"
              }`}
            >
              {isOnline ? "ONLINE (ออนไลน์)" : "OFFLINE (ขาดการติดต่อ)"}
            </span>
          </div>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            isPrinterReady
              ? "bg-blue-50 text-blue-700 border border-blue-200"
              : "bg-amber-50 text-amber-700 border border-amber-200"
          }`}
        >
          {isPrinterReady ? "🖨️ เครื่องพิมพ์พร้อม" : "⚠️ เครื่องพิมพ์ไม่พร้อม"}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 text-sm text-slate-600 sm:grid-cols-2">
        <div>
          <span className="font-medium text-slate-800">สัญญาณล่าสุด:</span>{" "}
          {formatLastSeen(data?.seconds_since_last_seen)}
        </div>
        <div>
          <span className="font-medium text-slate-800">รายละเอียด CUPS:</span>{" "}
          {data?.printer_detail || "-"}
        </div>
      </div>
    </div>
  );
}
