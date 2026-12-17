import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  AlertTriangle,
  ArrowUp,
  BarChart3,
  Check,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  Lock,
  LogOut,
  PauseCircle,
  PlayCircle,
  Printer,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import * as kioskHelpers from '../utils/kioskHelpers'

const FAULT_LABELS = {
  offline: 'เครื่องพิมพ์ออฟไลน์',
  'media-jam': 'กระดาษติด (Paper Jam)',
  'media-empty': 'กระดาษหมด (Paper Empty)',
}

function formatBaht(satang) {
  if (typeof kioskHelpers.formatBaht === 'function') {
    return kioskHelpers.formatBaht(satang)
  }
  return ((Number(satang) || 0) / 100).toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function formatBytes(bytes) {
  if (typeof kioskHelpers.formatBytes === 'function') {
    return kioskHelpers.formatBytes(bytes)
  }
  const b = Number(bytes) || 0
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / (1024 * 1024)).toFixed(2)} MB`
}

function formatDateTime(iso) {
  if (typeof kioskHelpers.formatDateTime === 'function') {
    return kioskHelpers.formatDateTime(iso)
  }
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString('th-TH', {
      dateStyle: 'short',
      timeStyle: 'short',
    })
  } catch {
    return String(iso)
  }
}

async function exportQrCardPng(opts) {
  if (typeof kioskHelpers.exportQrCardPng === 'function') {
    return kioskHelpers.exportQrCardPng(opts)
  }
  const { svgElement, headerTitle, shopName, amountText, subLine1, subLine2, filename } = opts || {}
  if (!svgElement) return
  const serializer = new XMLSerializer()
  const svgStr = serializer.serializeToString(svgElement)
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(svgBlob)
  const img = new Image()
  await new Promise((resolve, reject) => {
    img.onload = resolve
    img.onerror = reject
    img.src = url
  })
  const canvas = document.createElement('canvas')
  canvas.width = 600
  canvas.height = 760
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#1f6f43'
  ctx.fillRect(0, 0, canvas.width, 72)
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 20px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(headerTitle || 'SCAN TO PRINT', canvas.width / 2, 44)
  ctx.fillStyle = '#171717'
  ctx.font = 'bold 26px sans-serif'
  ctx.fillText(shopName || 'ระบบบริการพิมพ์เอกสาร', canvas.width / 2, 130)
  ctx.drawImage(img, (canvas.width - 340) / 2, 170, 340, 340)
  URL.revokeObjectURL(url)
  ctx.fillStyle = '#1f6f43'
  ctx.font = 'bold 22px sans-serif'
  ctx.fillText(amountText || '', canvas.width / 2, 565)
  ctx.fillStyle = '#404040'
  ctx.font = '18px monospace'
  ctx.fillText(subLine1 || '', canvas.width / 2, 610)
  ctx.fillStyle = '#737373'
  ctx.font = '16px sans-serif'
  ctx.fillText(subLine2 || '', canvas.width / 2, 650)
  const a = document.createElement('a')
  a.href = canvas.toDataURL('image/png')
  a.download = filename || 'Kiosk_Poster_QR.png'
  a.click()
}

function statusBadgeMeta(status, paymentStatus) {
  if (typeof kioskHelpers.statusBadgeMeta === 'function') {
    return kioskHelpers.statusBadgeMeta(status, paymentStatus)
  }
  if (
    ['awaiting_payment', 'pending_verify', 'verifying'].includes(status) &&
    ['verifying', 'slip_uploaded'].includes(paymentStatus)
  ) {
    return {
      label: 'รอตรวจสลิป',
      cls: 'bg-amber-50 text-amber-800 border-amber-200',
    }
  }
  const map = {
    awaiting_payment: {
      label: 'รอชำระเงิน',
      cls: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    },
    pending_verify: {
      label: 'รอตรวจสลิป',
      cls: 'bg-amber-50 text-amber-800 border-amber-200',
    },
    verifying: {
      label: 'รอตรวจสลิป',
      cls: 'bg-amber-50 text-amber-800 border-amber-200',
    },
    paid: {
      label: 'ชำระแล้ว',
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    },
    queued: {
      label: 'รอคิวพิมพ์',
      cls: 'bg-blue-50 text-blue-800 border-blue-200',
    },
    printing: {
      label: 'กำลังพิมพ์',
      cls: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    },
    completed: {
      label: 'พิมพ์สำเร็จ',
      cls: 'bg-emerald-50 text-[#1f6f43] border-emerald-200',
    },
    failed: {
      label: 'พิมพ์ไม่ผ่าน',
      cls: 'bg-red-50 text-red-700 border-red-200',
    },
    cancelled: {
      label: 'ยกเลิก',
      cls: 'bg-neutral-100 text-neutral-500 border-neutral-200',
    },
  }
  return (
    map[status] || {
      label: status || '-',
      cls: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    }
  )
}

export default function AdminPage() {
  const [pin, setPin] = useState(() => sessionStorage.getItem('printkiosk_admin_pin') || '')
  const [pinInput, setPinInput] = useState('')
  const [authError, setAuthError] = useState('')
  const [isAuthed, setIsAuthed] = useState(false)

  const [tab, setTab] = useState('orders')
  const [overview, setOverview] = useState(null)
  const [orders, setOrders] = useState([])
  const [logs, setLogs] = useState([])
  const [analyticsDays, setAnalyticsDays] = useState(7)
  const [analytics, setAnalytics] = useState({ daily: [], summary: {} })
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [logSearch, setLogSearch] = useState('')

  const [slipModalOrder, setSlipModalOrder] = useState(null)
  const [confirmDialog, setConfirmDialog] = useState(null)
  const [toast, setToast] = useState({ msg: '', type: 'success' })
  const [isActing, setIsActing] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState(null)

  const [formCfg, setFormCfg] = useState({
    shop_name: 'ระบบบริการพิมพ์เอกสาร',
    service_open: true,
    announcement: '',
    auto_approve_slip: true,
    promptpay_id: '',
    promptpay_account_name: 'นายนำโชค พันธุ์วิชัย',
    price_mono_baht: '2.00',
    price_color_baht: '5.00',
    color_tolerance_percent: '2',
    max_copies: '100',
    paper_capacity: '500',
    paper_remaining: '500',
    paper_low_threshold: '20',
    auto_pause_low_paper: true,
    auto_schedule_enabled: false,
    open_time: '08:00',
    close_time: '20:00',
    contact_phone: '',
    contact_line: '',
    new_admin_pin: '',
  })

  const [kioskEntryUrl, setKioskEntryUrl] = useState(() => window.location.origin)
  const entryQrRef = useRef(null)

  const notify = useCallback((msg, type = 'success') => {
    setToast({ msg, type })
    setTimeout(() => setToast({ msg: '', type: 'success' }), 3000)
  }, [])

  const loadAdminData = useCallback(
    async (activePin, populateForm = false) => {
      if (!activePin) return
      const headers = { 'X-Admin-Pin': activePin }
      try {
        const ovRes = await fetch('/api/admin/overview', { headers })
        if (ovRes.status === 401) {
          setIsAuthed(false)
          sessionStorage.removeItem('printkiosk_admin_pin')
          setAuthError('รหัสผ่าน Admin ไม่ถูกต้อง')
          return
        }
        if (!ovRes.ok) return
        const ovData = await ovRes.json()
        setOverview(ovData)
        setIsAuthed(true)
        setAuthError('')
        setLastSyncedAt(new Date())

        if (populateForm && ovData.settings) {
          const s = ovData.settings
          setFormCfg({
            shop_name: s.shop_name || 'ระบบบริการพิมพ์เอกสาร',
            service_open: Boolean(s.service_open),
            announcement: s.announcement || '',
            auto_approve_slip: Boolean(s.auto_approve_slip),
            promptpay_id: s.promptpay_id || '',
            promptpay_account_name: s.promptpay_account_name || 'นายนำโชค พันธุ์วิชัย',
            price_mono_baht: ((s.price_mono_satang || 200) / 100).toFixed(2),
            price_color_baht: ((s.price_color_satang || 500) / 100).toFixed(2),
            color_tolerance_percent: String(s.color_tolerance_percent ?? 2),
            max_copies: String(s.max_copies ?? 100),
            paper_capacity: String(s.paper_capacity ?? 500),
            paper_remaining: String(s.paper_remaining ?? 500),
            paper_low_threshold: String(s.paper_low_threshold ?? 20),
            auto_pause_low_paper: s.auto_pause_low_paper !== false,
            auto_schedule_enabled: Boolean(s.auto_schedule_enabled),
            open_time: s.open_time || '08:00',
            close_time: s.close_time || '20:00',
            contact_phone: s.contact_phone || '',
            contact_line: s.contact_line || '',
            new_admin_pin: '',
          })
          if (s.kiosk_url) {
            setKioskEntryUrl(s.kiosk_url)
          }
        }

        const apiStatus = statusFilter === 'failed' ? 'all' : statusFilter
        const ordRes = await fetch(
          `/api/admin/orders?status=${encodeURIComponent(apiStatus)}&q=${encodeURIComponent(searchQuery)}`,
          { headers }
        )
        if (ordRes.ok) {
          const rawOrders = (await ordRes.json()).orders || []
          setOrders(rawOrders)
        }

        if (tab === 'analytics') {
          const anaRes = await fetch(`/api/admin/analytics?days=${analyticsDays}`, { headers })
          if (anaRes.ok) setAnalytics(await anaRes.json())
        }

        if (tab === 'logs') {
          const logRes = await fetch('/api/admin/audit-logs', { headers })
          if (logRes.ok) setLogs((await logRes.json()).logs || [])
        }
      } catch (_) {}
    },
    [statusFilter, searchQuery, tab, analyticsDays]
  )

  useEffect(() => {
    if (pin) loadAdminData(pin, true)
  }, [pin, loadAdminData])

  useEffect(() => {
    if (!isAuthed || !pin) return
    loadAdminData(pin, false)
    const id = setInterval(() => loadAdminData(pin, false), 2500)
    return () => clearInterval(id)
  }, [isAuthed, pin, loadAdminData])

  async function handleManualRefresh() {
    if (!pin || isRefreshing) return
    setIsRefreshing(true)
    await loadAdminData(pin, false)
    setTimeout(() => setIsRefreshing(false), 300)
  }

  async function adminAction(path, body = null, msg = 'ดำเนินการเรียบร้อยแล้ว') {
    if (isActing) return false
    setIsActing(true)
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: {
          'X-Admin-Pin': pin,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        const detail = data?.detail || data?.error || data?.message || 'ดำเนินการไม่สำเร็จ'
        notify(typeof detail === 'string' ? detail : 'ดำเนินการไม่สำเร็จ', 'error')
        return false
      }
      notify(msg, 'success')
      await loadAdminData(pin, false)
      return true
    } catch (_) {
      notify('ไม่สามารถเชื่อมต่อระบบหลังบ้านได้', 'error')
      return false
    } finally {
      setIsActing(false)
    }
  }

  function askConfirm({ title, desc, confirmText = 'ยืนยัน', danger = false, onConfirm }) {
    setConfirmDialog({ title, desc, confirmText, danger, onConfirm })
  }

  async function handleSaveSettings(e) {
    e.preventDefault()
    const payload = {
      shop_name: formCfg.shop_name.trim() || 'ระบบบริการพิมพ์เอกสาร',
      service_open: formCfg.service_open,
      announcement: formCfg.announcement,
      auto_approve_slip: formCfg.auto_approve_slip,
      promptpay_id: formCfg.promptpay_id.trim(),
      promptpay_account_name: formCfg.promptpay_account_name.trim() || 'นายนำโชค พันธุ์วิชัย',
      price_mono_satang: Math.round(parseFloat(formCfg.price_mono_baht || '2') * 100),
      price_color_satang: Math.round(parseFloat(formCfg.price_color_baht || '5') * 100),
      color_tolerance_percent: parseFloat(formCfg.color_tolerance_percent || '2'),
      max_copies: parseInt(formCfg.max_copies || '100', 10),
    }
    if (formCfg.new_admin_pin.trim()) payload.new_admin_pin = formCfg.new_admin_pin.trim()

    const ok = await adminAction('/api/admin/settings', payload, 'บันทึกการตั้งค่าระบบเรียบร้อยแล้ว')
    if (ok && payload.new_admin_pin) {
      setPin(payload.new_admin_pin)
      sessionStorage.setItem('printkiosk_admin_pin', payload.new_admin_pin)
      setFormCfg((p) => ({ ...p, new_admin_pin: '' }))
    }
  }

  const displayedOrders = useMemo(() => {
    if (statusFilter === 'failed') return orders.filter((o) => o.status === 'failed')
    return orders
  }, [orders, statusFilter])

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase()
    if (!q) return logs
    return logs.filter(
      (l) =>
        (l.actor || '').toLowerCase().includes(q) ||
        (l.action || '').toLowerCase().includes(q) ||
        (l.order_id || '').toLowerCase().includes(q) ||
        (l.note || '').toLowerCase().includes(q)
    )
  }, [logs, logSearch])

  function exportOrdersCsv() {
    if (!displayedOrders.length) {
      notify('ไม่มีรายการให้ส่งออก', 'error')
      return
    }
    const cols = [
      'Order ID',
      'Filename',
      'Status',
      'Payment',
      'Mono Pages',
      'Color Pages',
      'Copies',
      'Amount (THB)',
      'Created At',
    ]
    const rows = displayedOrders.map((o) => [
      o.id,
      `"${(o.original_name || '').replace(/"/g, '""')}"`,
      o.status,
      o.payment_status || '',
      o.mono_pages,
      o.color_pages,
      o.copies,
      formatBaht(o.amount_satang),
      o.created_at || '',
    ])
    const csv = '\uFEFF' + [cols.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `printkiosk_orders_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    notify('ส่งออกไฟล์ CSV เรียบร้อยแล้ว')
  }

  if (!isAuthed) {
    return (
      <div className="min-h-screen bg-[#f4f6f4] flex items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const t = pinInput.trim()
            if (!t) return
            setPin(t)
            sessionStorage.setItem('printkiosk_admin_pin', t)
            loadAdminData(t, true)
          }}
          className="bg-white border border-neutral-200 rounded-2xl p-7 w-full max-w-sm shadow-sm"
        >
          <div className="w-11 h-11 rounded-xl bg-[#1f6f43] text-white flex items-center justify-center mb-4">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-lg font-bold text-neutral-900">ผู้ดูแลระบบ (Admin Printer)</h1>
          <p className="text-xs text-neutral-500 mt-0.5 mb-5">
            กรอกรหัส ADMIN_PIN เพื่อเข้าจัดการระบบพิมพ์เอกสาร
          </p>
          <input
            type="password"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="รหัสผ่าน PIN (ค่าเริ่มต้น 123456)"
            autoFocus
            className="w-full h-11 px-3.5 rounded-xl border border-neutral-300 text-sm mb-3 focus:outline-none focus:border-[#1f6f43]"
          />
          {authError && <p className="text-xs text-red-600 mb-3 font-medium">{authError}</p>}
          <button
            type="submit"
            className="w-full h-11 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-sm font-semibold transition-colors"
          >
            เข้าสู่ระบบจัดการ
          </button>
        </form>
      </div>
    )
  }

  const st = overview?.stats || {}
  const printerFault = overview?.printer?.fault || ''
  const isServiceOpen = overview?.settings?.service_open !== false

  return (
    <div className="min-h-screen bg-[#f4f6f4] text-neutral-900">
      {toast.msg && (
        <div
          className={`fixed bottom-5 right-5 z-50 text-white text-xs sm:text-sm font-medium px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 ${
            toast.type === 'error' ? 'bg-red-600' : 'bg-[#1f6f43]'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <Check className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* HEADER */}
      <header className="bg-white border-b border-neutral-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center text-white ${
                printerFault ? 'bg-red-600 animate-pulse' : 'bg-[#1f6f43]'
              }`}
            >
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-base text-neutral-900">Admin Printer</span>
                <span className="text-[11px] px-2 py-0.5 rounded-md bg-[#eaf5ee] text-[#1f6f43] font-semibold">
                  {overview?.settings?.shop_name || 'ระบบบริการพิมพ์เอกสาร'}
                </span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-md font-semibold ${
                    !isServiceOpen
                      ? 'bg-neutral-200 text-neutral-700'
                      : printerFault
                      ? 'bg-red-100 text-red-700'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {!isServiceOpen
                    ? 'พักรับคิวชั่วคราว'
                    : printerFault
                    ? `แจ้งเตือน: ${FAULT_LABELS[printerFault] || printerFault}`
                    : 'เปิดบริการปกติ'}
                </span>
              </div>
              <p className="text-xs text-neutral-500 mt-0.5">
                Raspberry Pi:{' '}
                {overview?.printer?.last_pi_seen
                  ? formatDateTime(overview.printer.last_pi_seen)
                  : 'ยังไม่ได้เชื่อมต่อสคริปต์ Pi'}
                {lastSyncedAt && (
                  <span> · ซิงค์ล่าสุด {lastSyncedAt.toLocaleTimeString('th-TH')}</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleManualRefresh}
              className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-700 inline-flex items-center gap-1.5"
              title="รีเฟรชข้อมูลทันที"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#1f6f43]' : ''}`} />
              รีเฟรช
            </button>
            <a
              href="/"
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-700 inline-flex items-center gap-1.5"
            >
              เปิดหน้าลูกค้า <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem('printkiosk_admin_pin')
                setIsAuthed(false)
                setPin('')
                setPinInput('')
              }}
              className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-red-50 hover:border-red-200 hover:text-red-600 text-xs font-medium text-neutral-600 inline-flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              ออกจากระบบ
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {/* QUICK ALERT BANNERS */}
        {(printerFault || st.pending_slip_orders > 0) && (
          <div className="space-y-2.5 mb-5">
            {printerFault && (
              <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-red-800">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>
                    เครื่องพิมพ์กำลังแจ้งเตือนสถานะ: {FAULT_LABELS[printerFault] || printerFault}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    adminAction('/api/admin/printer', { fault: '' }, 'รีเซ็ตสถานะเครื่องพิมพ์เป็นปกติแล้ว')
                  }
                  className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                >
                  เคลียร์ไฟเตือนเป็นปกติ
                </button>
              </div>
            )}

            {st.pending_slip_orders > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-amber-900">
                <div className="flex items-center gap-2 font-semibold">
                  <Eye className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>มีสลิปโอนเงินรอแอดมินตรวจสอบ {st.pending_slip_orders} รายการ</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTab('orders')
                    setStatusFilter('pending_slip')
                  }}
                  className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
                >
                  เปิดดูรายการรอตรวจสลิป
                </button>
              </div>
            )}
          </div>
        )}

        {/* KPI SUMMARY CARDS */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
          <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm">
            <div className="text-xs text-neutral-500">รายได้วันนี้</div>
            <div className="text-xl font-bold text-[#1f6f43] tabular-nums mt-1">
              ฿{formatBaht(st.revenue_today_satang)}
            </div>
          </div>
          <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm">
            <div className="text-xs text-neutral-500">รายได้สะสมทั้งหมด</div>
            <div className="text-xl font-bold text-neutral-900 tabular-nums mt-1">
              ฿{formatBaht(st.revenue_total_satang)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setTab('orders')
              setStatusFilter('pending_slip')
            }}
            className="bg-white border border-neutral-200 hover:border-amber-400 rounded-xl p-4 text-left shadow-sm transition-colors"
          >
            <div className="text-xs text-neutral-500">สลิปรอตรวจสอบ</div>
            <div
              className={`text-xl font-bold tabular-nums mt-1 ${
                st.pending_slip_orders > 0 ? 'text-amber-600' : 'text-neutral-900'
              }`}
            >
              {st.pending_slip_orders || 0} รายการ
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('orders')
              setStatusFilter('queue')
            }}
            className="bg-white border border-neutral-200 hover:border-[#1f6f43] rounded-xl p-4 text-left shadow-sm transition-colors"
          >
            <div className="text-xs text-neutral-500">คิวกำลังทำงาน</div>
            <div className="text-xl font-bold text-neutral-900 tabular-nums mt-1">
              {st.active_queue_orders || 0} คิว
            </div>
          </button>
          <div className="bg-white border border-neutral-200 rounded-xl p-4 col-span-2 lg:col-span-1 shadow-sm">
            <div className="text-xs text-neutral-500">กระดาษพิมพ์สำเร็จ</div>
            <div className="text-sm font-bold text-neutral-900 tabular-nums mt-1.5">
              ขาวดำ {st.mono_sheets_printed || 0} · สี {st.color_sheets_printed || 0} แผ่น
            </div>
          </div>
        </div>

        {/* TAB NAVIGATION */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 mb-5 bg-white p-1.5 rounded-2xl border border-neutral-200 shadow-sm">
          {[
            {
              k: 'orders',
              label: 'จัดการคิว & ออเดอร์',
              icon: Layers,
              badge: st.pending_slip_orders > 0 ? st.pending_slip_orders : null,
            },
            { k: 'analytics', label: 'สถิติรายได้ & รายงาน', icon: BarChart3 },
            { k: 'kiosk', label: 'ควบคุมหน้าร้าน & ป้าย QR', icon: SlidersHorizontal },
            { k: 'settings', label: 'ตั้งค่าราคา & พร้อมเพย์', icon: Settings },
            { k: 'logs', label: 'คลังไฟล์ & ประวัติระบบ', icon: History },
          ].map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.k}
                type="button"
                onClick={() => setTab(item.k)}
                className={`inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                  tab === item.k
                    ? 'bg-[#1f6f43] text-white shadow-sm'
                    : 'text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
                {item.badge && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-neutral-950 text-[10px] font-bold">
                    {item.badge}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* TAB 1: ORDERS & SLIP VERIFICATION */}
        {tab === 'orders' && (
          <div className="bg-white border border-neutral-200 rounded-2xl p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { k: 'all', label: 'ทั้งหมด' },
                  { k: 'pending_slip', label: `รอตรวจสลิป (${st.pending_slip_orders || 0})` },
                  { k: 'queue', label: `คิวพิมพ์ (${st.active_queue_orders || 0})` },
                  { k: 'completed', label: 'เสร็จสิ้น' },
                  { k: 'failed', label: 'พิมพ์ไม่ผ่าน' },
                  { k: 'cancelled', label: 'ยกเลิก' },
                ].map((f) => (
                  <button
                    key={f.k}
                    type="button"
                    onClick={() => setStatusFilter(f.k)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      statusFilter === f.k
                        ? 'bg-[#1f6f43] border-[#1f6f43] text-white'
                        : 'bg-white border-neutral-200 text-neutral-600 hover:bg-neutral-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหารหัสออเดอร์ หรือชื่อไฟล์..."
                    className="w-full h-9 pl-8 pr-7 rounded-lg border border-neutral-200 text-xs focus:outline-none focus:border-[#1f6f43]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('') }
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={exportOrdersCsv}
                  className="h-9 px-3 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-700 inline-flex items-center gap-1.5 shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#1f6f43]" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="overflow-x-auto minimal-scroll">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 text-neutral-500 bg-neutral-50/60">
                    <th className="py-2.5 px-3 font-semibold">รหัส / เวลา</th>
                    <th className="py-2.5 px-3 font-semibold">เอกสาร</th>
                    <th className="py-2.5 px-3 font-semibold">รายละเอียด</th>
                    <th className="py-2.5 px-3 font-semibold">ยอดเงิน</th>
                    <th className="py-2.5 px-3 font-semibold">สถานะ</th>
                    <th className="py-2.5 px-3 font-semibold text-right">จัดการคิว / คำสั่ง</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {displayedOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-neutral-400">
                        ไม่พบรายการคำสั่งซื้อตามเงื่อนไขที่เลือก
                      </td>
                    </tr>
                  ) : (
                    displayedOrders.map((o) => {
                      const badge = statusBadgeMeta(o.status, o.payment_status)
                      const needsApprove = ['awaiting_payment', 'pending_verify'].includes(o.status)
                      const totalSheets = ((o.mono_pages || 0) + (o.color_pages || 0)) * (o.copies || 1)
                      return (
                        <tr
                          key={o.id}
                          className={`transition-colors ${
                            needsApprove && o.has_slip
                              ? 'bg-amber-50/40 hover:bg-amber-50/70'
                              : 'hover:bg-neutral-50/70'
                          }`}
                        >
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-mono font-semibold text-neutral-900 flex items-center gap-1.5">
                              <span>{o.id}</span>
                              {o.priority > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-sans text-[10px] font-bold">
                                  คิวด่วน
                                </span>
                              )}
                            </div>
                            <div className="text-neutral-400 mt-0.5">{formatDateTime(o.created_at)}</div>
                          </td>

                          <td className="py-3 px-3 max-w-[220px]">
                            <div className="font-medium text-neutral-800 truncate" title={o.original_name}>
                              {o.original_name || '-'}
                            </div>
                            <a
                              href={`/api/admin/orders/${o.id}/pdf?pin=${encodeURIComponent(pin)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] text-[#1f6f43] hover:underline inline-flex items-center gap-1 mt-0.5 font-medium"
                            >
                              <FileText className="w-3 h-3" />
                              เปิดไฟล์ PDF
                            </a>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap text-neutral-600">
                            <div>
                              ขาวดำ {o.mono_pages} · สี {o.color_pages} หน้า
                            </div>
                            <div className="text-neutral-400">
                              × {o.copies} ชุด (รวม {totalSheets} แผ่น)
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap font-bold text-neutral-900 tabular-nums">
                            {formatBaht(o.amount_satang)} ฿
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md border font-medium ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap text-right">
                            <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                              {o.has_slip && (
                                <button
                                  type="button"
                                  onClick={() => setSlipModalOrder(o)}
                                  className="px-2.5 py-1 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 font-medium inline-flex items-center gap-1"
                                >
                                  <Eye className="w-3.5 h-3.5 text-[#1f6f43]" />
                                  ดูสลิป
                                </button>
                              )}

                              {needsApprove && (
                                <button
                                  type="button"
                                  disabled={isActing}
                                  onClick={() =>
                                    adminAction(
                                      `/api/admin/orders/${o.id}/approve`,
                                      null,
                                      `อนุมัติ ${o.id} เข้าคิวพิมพ์แล้ว`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#1f6f43] hover:bg-[#185835] text-white font-medium disabled:opacity-50"
                                >
                                  อนุมัติพิมพ์
                                </button>
                              )}

                              {['paid', 'queued'].includes(o.status) && (
                                <button
                                  type="button"
                                  disabled={isActing}
                                  onClick={() =>
                                    adminAction(
                                      `/api/admin/orders/${o.id}/priority`,
                                      null,
                                      `ดัน ${o.id} ขึ้นคิวแรกแล้ว`
                                    )
                                  }
                                  className="px-2 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-100 text-neutral-700"
                                  title="ดันขึ้นคิวแรก"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {['paid', 'queued', 'printing'].includes(o.status) && (
                                <button
                                  type="button"
                                  disabled={isActing}
                                  onClick={() =>
                                    adminAction(
                                      `/api/admin/orders/${o.id}/complete`,
                                      null,
                                      `บันทึก ${o.id} เป็นพิมพ์เสร็จสมบูรณ์`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white font-medium disabled:opacity-50"
                                >
                                  จบงาน
                                </button>
                              )}

                              {['completed', 'failed', 'cancelled'].includes(o.status) && (
                                <button
                                  type="button"
                                  disabled={isActing}
                                  onClick={() =>
                                    adminAction(
                                      `/api/admin/orders/${o.id}/reprint`,
                                      null,
                                      `ส่ง ${o.id} เข้าคิวพิมพ์ซ้ำแล้ว`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-100 text-neutral-700 font-medium disabled:opacity-50"
                                >
                                  พิมพ์ซ้ำ
                                </button>
                              )}

                              {!['completed', 'cancelled'].includes(o.status) && (
                                <button
                                  type="button"
                                  disabled={isActing}
                                  onClick={() =>
                                    askConfirm({
                                      title: `ยืนยันการยกเลิกออเดอร์ ${o.id}`,
                                      desc: `ต้องการยกเลิกรายการไฟล์ "${o.original_name || o.id}" ใช่หรือไม่?`,
                                      confirmText: 'ยืนยันยกเลิกออเดอร์',
                                      danger: true,
                                      onConfirm: () =>
                                        adminAction(
                                          `/api/admin/orders/${o.id}/cancel`,
                                          null,
                                          `ยกเลิก ${o.id} แล้ว`
                                        ),
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                                >
                                  ยกเลิก
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: ANALYTICS & EXPORT */}
        {tab === 'analytics' &&
          (() => {
            const dailyList = analytics?.daily || []
            const sum = analytics?.summary || {}
            const maxRev = Math.max(...dailyList.map((d) => d.revenue_satang || 0), 100)

            return (
              <div className="space-y-5">
                {/* HEADER & EXPORT CONTROLS */}
                <div className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
                  <div>
                    <h2 className="font-bold text-base text-neutral-900 flex items-center gap-2">
                      <BarChart3 className="w-5 h-5 text-[#1f6f43]" />
                      วิเคราะห์สถิติรายได้ & ส่งออกรายงานบัญชี
                    </h2>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      สรุปยอดขายและปริมาณกระดาษตามเวลาประเทศไทย พร้อมส่งออกไฟล์ CSV เปิดใน Excel ได้ทันที
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border border-neutral-200 p-1 bg-neutral-50">
                      {[
                        { d: 7, label: '7 วันล่าสุด' },
                        { d: 30, label: '30 วันล่าสุด' },
                      ].map((opt) => (
                        <button
                          key={opt.d}
                          type="button"
                          onClick={() => setAnalyticsDays(opt.d)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                            analyticsDays === opt.d
                              ? 'bg-[#1f6f43] text-white shadow-sm'
                              : 'text-neutral-600 hover:text-neutral-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <a
                      href={`/api/admin/analytics/export.csv?days=${analyticsDays}&report_type=daily&pin=${encodeURIComponent(pin)}`}
                      className="h-9 px-3.5 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      โหลดสรุปรายวัน (.CSV)
                    </a>

                    <a
                      href={`/api/admin/analytics/export.csv?days=${analyticsDays}&report_type=orders&pin=${encodeURIComponent(pin)}`}
                      className="h-9 px-3.5 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Download className="w-4 h-4 text-[#1f6f43]" />
                      โหลดรายการออเดอร์ (.CSV)
                    </a>
                  </div>
                </div>

                {/* PERIOD KPI SUMMARY */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm">
                    <div className="text-xs text-neutral-500">รายได้รวม ({analyticsDays} วัน)</div>
                    <div className="text-xl font-bold text-[#1f6f43] tabular-nums mt-1">
                      ฿{formatBaht(sum.revenue_satang || 0)}
                    </div>
                  </div>
                  <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm">
                    <div className="text-xs text-neutral-500">ออเดอร์ชำระสำเร็จ</div>
                    <div className="text-xl font-bold text-neutral-900 tabular-nums mt-1">
                      {sum.paid_orders || 0} รายการ
                    </div>
                  </div>
                  <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm">
                    <div className="text-xs text-neutral-500">ยอดเฉลี่ยต่อออเดอร์</div>
                    <div className="text-xl font-bold text-neutral-900 tabular-nums mt-1">
                      ฿{formatBaht(sum.avg_order_satang || 0)}
                    </div>
                  </div>
                  <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm">
                    <div className="text-xs text-neutral-500">กระดาษที่ใช้ ({analyticsDays} วัน)</div>
                    <div className="text-sm font-bold text-neutral-900 tabular-nums mt-1.5">
                      ขาวดำ {sum.mono_sheets || 0} · สี {sum.color_sheets || 0} แผ่น
                    </div>
                  </div>
                </div>

                {/* BAR CHART */}
                <div className="bg-white border border-neutral-200 rounded-2xl p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-bold text-sm text-neutral-900">
                      กราฟเปรียบเทียบรายได้รายวัน ({analyticsDays} วันย้อนหลัง)
                    </h3>
                    <span className="text-xs text-neutral-400">หน่วย: บาท (THB)</span>
                  </div>

                  <div className="overflow-x-auto minimal-scroll pb-2">
                    <div
                      className="h-60 flex items-end gap-2 pt-8 px-2 border-b border-neutral-200"
                      style={{ minWidth: analyticsDays > 7 ? `${analyticsDays * 38}px` : '100%' }}
                    >
                      {dailyList.map((d) => {
                        const heightPct =
                          d.revenue_satang > 0
                            ? Math.max(6, Math.round((d.revenue_satang / maxRev) * 100))
                            : 2
                        return (
                          <div
                            key={d.date}
                            className="flex-1 flex flex-col items-center justify-end h-full group"
                          >
                            <div className="text-[10px] font-semibold text-neutral-600 tabular-nums mb-1 opacity-90 group-hover:text-[#1f6f43]">
                              {d.revenue_satang > 0 ? `฿${formatBaht(d.revenue_satang)}` : '-'}
                            </div>
                            <div className="w-full max-w-[42px] h-40 flex items-end justify-center">
                              <div
                                style={{ height: `${heightPct}%` }}
                                title={`${d.date}: ฿${formatBaht(d.revenue_satang)} (${d.paid_orders} ออเดอร์)`}
                                className={`w-full rounded-t-lg transition-all ${
                                  d.revenue_satang > 0
                                    ? 'bg-[#1f6f43] group-hover:bg-[#164f32]'
                                    : 'bg-neutral-200'
                                }`}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>

                    <div
                      className="flex items-center gap-2 pt-2 px-2"
                      style={{ minWidth: analyticsDays > 7 ? `${analyticsDays * 38}px` : '100%' }}
                    >
                      {dailyList.map((d) => (
                        <div
                          key={d.date}
                          className="flex-1 text-center text-[11px] font-medium text-neutral-500 tabular-nums"
                        >
                          {d.label}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* DAILY BREAKDOWN TABLE */}
                <div className="bg-white border border-neutral-200 rounded-2xl p-5 shadow-sm">
                  <h3 className="font-bold text-sm text-neutral-900 mb-3">ตารางสรุปยอดรายวัน</h3>
                  <div className="overflow-x-auto minimal-scroll">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 text-neutral-500 bg-neutral-50/60">
                          <th className="py-2.5 px-3 font-semibold">วันที่</th>
                          <th className="py-2.5 px-3 font-semibold">ออเดอร์สำเร็จ</th>
                          <th className="py-2.5 px-3 font-semibold">ยกเลิก</th>
                          <th className="py-2.5 px-3 font-semibold">แผ่นขาวดำ</th>
                          <th className="py-2.5 px-3 font-semibold">แผ่นสี</th>
                          <th className="py-2.5 px-3 font-semibold text-right">รายได้รวม</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {[...dailyList].reverse().map((d) => (
                          <tr key={d.date} className="hover:bg-neutral-50/70">
                            <td className="py-2.5 px-3 font-mono font-medium text-neutral-800">
                              {d.date}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-neutral-700">
                              {d.paid_orders} รายการ
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-neutral-500">
                              {d.cancelled_orders} รายการ
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-neutral-700">
                              {d.mono_sheets} แผ่น
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-neutral-700">
                              {d.color_sheets} แผ่น
                            </td>
                            <td className="py-2.5 px-3 tabular-nums font-bold text-[#1f6f43] text-right">
                              ฿{formatBaht(d.revenue_satang)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )
          })()}

        {/* TAB 2: KIOSK & PRINTER CONTROL */}
        {tab === 'kiosk' &&
          (() => {
            const liveCap = Math.max(1, Number(overview?.settings?.paper_capacity ?? formCfg.paper_capacity ?? 500))
            const liveRem = Math.max(0, Number(overview?.settings?.paper_remaining ?? formCfg.paper_remaining ?? 500))
            const liveThreshold = Number(overview?.settings?.paper_low_threshold ?? formCfg.paper_low_threshold ?? 20)
            const paperPct = Math.min(100, Math.round((liveRem / liveCap) * 100))
            const isLowPaper = liveRem <= liveThreshold

            return (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                <div className="space-y-5">
                  
                  {/* กล่องที่ 1: เปิด-ปิดหน้าร้าน, เวลาทำการ & ประกาศ */}
                  <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4 shadow-sm">
                    <div>
                      <h2 className="font-bold text-base text-neutral-900">
                        สถานะการเปิดให้บริการหน้าร้าน
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        ควบคุมการเปิด-ปิดรับคิว เวลาทำการอัตโนมัติ และประกาศหน้าเว็บ
                      </p>
                    </div>

                    <div className="flex items-center justify-between p-4 rounded-xl border border-neutral-200 bg-neutral-50 gap-3">
                      <div>
                        <div className="font-semibold text-sm text-neutral-900">
                          สถานะหน้าร้าน:{' '}
                          {overview?.settings?.paused_by_schedule
                            ? `ปิดตามเวลาทำการ (${overview.settings.open_time} - ${overview.settings.close_time} น.)`
                            : overview?.settings?.paused_by_paper
                            ? 'พักอัตโนมัติ (กระดาษใกล้หมด)'
                            : formCfg.service_open
                            ? 'เปิดรับคิวปกติ'
                            : 'พักรับคิวชั่วคราว'}
                        </div>
                        <div className="text-xs text-neutral-500 mt-0.5">
                          หากพักรับคิว ลูกค้าจะไม่สามารถอัปโหลดไฟล์ใหม่ได้ชั่วคราว
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={() => {
                          const next = !formCfg.service_open
                          setFormCfg((p) => ({ ...p, service_open: next }))
                          adminAction(
                            '/api/admin/settings',
                            { service_open: next },
                            next ? 'เปิดรับคิวปกติแล้ว' : 'พักรับคิวชั่วคราวแล้ว'
                          )
                        }}
                        className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 text-white shrink-0 ${
                          formCfg.service_open
                            ? 'bg-neutral-900 hover:bg-neutral-800'
                            : 'bg-[#1f6f43] hover:bg-[#185835]'
                        }`}
                      >
                        {formCfg.service_open ? (
                          <PauseCircle className="w-4 h-4" />
                        ) : (
                          <PlayCircle className="w-4 h-4" />
                        )}
                        {formCfg.service_open ? 'กดพักรับคิว' : 'กดเปิดรับคิว'}
                      </button>
                    </div>

                    {/* ส่วนตั้งเวลาเปิด-ปิดอัตโนมัติ (ข้อ 3 - ระบบ 24 ชั่วโมง) */}
                    <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50/70 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-neutral-800">
                          <input
                            type="checkbox"
                            checked={formCfg.auto_schedule_enabled}
                            onChange={(e) =>
                              setFormCfg((p) => ({ ...p, auto_schedule_enabled: e.target.checked }))
                            }
                            className="accent-[#1f6f43] w-4 h-4"
                          />
                          <span>ตั้งเวลาเปิด-ปิดรับคิวอัตโนมัติ (24 ชม.)</span>
                        </label>
                        {overview?.settings?.auto_schedule_enabled && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              overview.settings.paused_by_schedule
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-[#eaf5ee] text-[#1f6f43]'
                            }`}
                          >
                            {overview.settings.paused_by_schedule ? 'นอกเวลาทำการ' : 'อยู่ในเวลาทำการ'}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
                        <div>
                          <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                            เวลาเปิดรับคิว
                          </label>
                          <div className="flex items-center h-9 px-2 rounded-lg border border-neutral-300 bg-white focus-within:border-[#1f6f43]">
                            <select
                              value={(formCfg.open_time || '08:00').split(':')[0] || '08'}
                              onChange={(e) => {
                                const mm = (formCfg.open_time || '08:00').split(':')[1] || '00'
                                setFormCfg((p) => ({ ...p, open_time: `${e.target.value}:${mm}` }))
                              }}
                              className="flex-1 bg-transparent text-xs font-semibold text-neutral-800 tabular-nums text-center focus:outline-none cursor-pointer"
                            >
                              {Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).map((hh) => (
                                <option key={hh} value={hh}>
                                  {hh}
                                </option>
                              ))}
                            </select>
                            <span className="text-xs font-bold text-neutral-400 px-0.5">:</span>
                            <select
                              value={(formCfg.open_time || '08:00').split(':')[1] || '00'}
                              onChange={(e) => {
                                const hh = (formCfg.open_time || '08:00').split(':')[0] || '08'
                                setFormCfg((p) => ({ ...p, open_time: `${hh}:${e.target.value}` }))
                              }}
                              className="flex-1 bg-transparent text-xs font-semibold text-neutral-800 tabular-nums text-center focus:outline-none cursor-pointer"
                            >
                              {Array.from({ length: 60 }, (_, m) => String(m).padStart(2, '0')).map((mm) => (
                                <option key={mm} value={mm}>
                                  {mm}
                                </option>
                              ))}
                            </select>
                            <span className="text-[11px] text-neutral-400 pl-1">น.</span>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                            เวลาปิดรับคิว
                          </label>
                          <div className="flex items-center h-9 px-2 rounded-lg border border-neutral-300 bg-white focus-within:border-[#1f6f43]">
                            <select
                              value={(formCfg.close_time || '20:00').split(':')[0] || '20'}
                              onChange={(e) => {
                                const mm = (formCfg.close_time || '20:00').split(':')[1] || '00'
                                setFormCfg((p) => ({ ...p, close_time: `${e.target.value}:${mm}` }))
                              }}
                              className="flex-1 bg-transparent text-xs font-semibold text-neutral-800 tabular-nums text-center focus:outline-none cursor-pointer"
                            >
                              {Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).map((hh) => (
                                <option key={hh} value={hh}>
                                  {hh}
                                </option>
                              ))}
                            </select>
                            <span className="text-xs font-bold text-neutral-400 px-0.5">:</span>
                            <select
                              value={(formCfg.close_time || '20:00').split(':')[1] || '00'}
                              onChange={(e) => {
                                const hh = (formCfg.close_time || '20:00').split(':')[0] || '20'
                                setFormCfg((p) => ({ ...p, close_time: `${hh}:${e.target.value}` }))
                              }}
                              className="flex-1 bg-transparent text-xs font-semibold text-neutral-800 tabular-nums text-center focus:outline-none cursor-pointer"
                            >
                              {Array.from({ length: 60 }, (_, m) => String(m).padStart(2, '0')).map((mm) => (
                                <option key={mm} value={mm}>
                                  {mm}
                                </option>
                              ))}
                            </select>
                            <span className="text-[11px] text-neutral-400 pl-1">น.</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isActing}
                          onClick={() =>
                            adminAction(
                              '/api/admin/settings',
                              {
                                auto_schedule_enabled: formCfg.auto_schedule_enabled,
                                open_time: formCfg.open_time || '08:00',
                                close_time: formCfg.close_time || '20:00',
                              },
                              'บันทึกเวลาทำการอัตโนมัติแล้ว'
                            )
                          }
                          className="col-span-2 sm:col-span-1 h-9 px-3 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold transition-colors"
                        >
                          บันทึกเวลาทำการ
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        ข้อความประกาศบนหัวเว็บลูกค้า
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={formCfg.announcement}
                          onChange={(e) => setFormCfg((p) => ({ ...p, announcement: e.target.value }))}
                          placeholder="เว้นว่างไว้หากไม่ต้องการแสดงประกาศ"
                          className="flex-1 h-10 px-3 rounded-xl border border-neutral-300 text-xs sm:text-sm focus:outline-none focus:border-[#1f6f43]"
                        />
                        {formCfg.announcement && (
                          <button
                            type="button"
                            onClick={() => {
                              setFormCfg((p) => ({ ...p, announcement: '' }))
                              adminAction('/api/admin/settings', { announcement: '' }, 'ลบข้อความประกาศแล้ว')
                            }}
                            className="h-10 px-3 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs text-neutral-600"
                          >
                            ล้าง
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isActing}
                          onClick={() =>
                            adminAction(
                              '/api/admin/settings',
                              { announcement: formCfg.announcement },
                              'อัปเดตประกาศแล้ว'
                            )
                          }
                          className="h-10 px-4 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-xs font-semibold"
                        >
                          บันทึก
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* กล่องที่ 2 (ข้อ 1): ตัวนับกระดาษในถาด A4 */}
                  <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="font-bold text-base text-neutral-900">
                          ปริมาณกระดาษ A4 ในถาดเครื่องพิมพ์
                        </h2>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          หักลบอัตโนมัติตามจำนวนแผ่นที่พิมพ์เสร็จจริงในแต่ละออเดอร์
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold tabular-nums ${
                          liveRem <= 0
                            ? 'bg-red-100 text-red-700'
                            : isLowPaper
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-[#eaf5ee] text-[#1f6f43]'
                        }`}
                      >
                        {paperPct}%
                      </span>
                    </div>

                    {/* หลอดแสดงกระดาษ */}
                    <div className="p-4 rounded-xl border border-neutral-200 bg-neutral-50">
                      <div className="flex items-baseline justify-between mb-2">
                        <span className="text-xs font-medium text-neutral-600">กระดาษคงเหลือปัจจุบัน</span>
                        <span className="text-base font-bold text-neutral-900 tabular-nums">
                          {liveRem} <span className="text-xs font-normal text-neutral-500">/ {liveCap} แผ่น</span>
                        </span>
                      </div>
                      <div className="h-3 w-full rounded-full bg-neutral-200 overflow-hidden">
                        <div
                          style={{ width: `${paperPct}%` }}
                          className={`h-full rounded-full transition-all duration-500 ${
                            liveRem <= 0
                              ? 'bg-red-600'
                              : isLowPaper
                              ? 'bg-amber-500'
                              : 'bg-[#1f6f43]'
                          }`}
                        />
                      </div>
                      {isLowPaper && (
                        <div className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>กระดาษเหลือน้อยกว่าเกณฑ์ ({liveThreshold} แผ่น) กรุณาเติมกระดาษ</span>
                        </div>
                      )}
                    </div>

                    {/* ปุ่มกดเติมด่วน */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={async () => {
                          const ok = await adminAction(
                            '/api/admin/settings',
                            { paper_remaining: liveCap },
                            `เติมกระดาษเต็มถาด (${liveCap} แผ่น) แล้ว`
                          )
                          if (ok) setFormCfg((p) => ({ ...p, paper_remaining: String(liveCap) }))
                        }}
                        className="h-9 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-xs font-semibold transition-colors"
                      >
                        เติมเต็มถาด ({liveCap})
                      </button>
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={() =>
                          adminAction('/api/admin/settings', { paper_add: 100 }, 'เติมกระดาษ +100 แผ่นแล้ว')
                        }
                        className="h-9 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-neutral-800 text-xs font-semibold transition-colors"
                      >
                        + เติม 100 แผ่น
                      </button>
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={() =>
                          adminAction('/api/admin/settings', { paper_add: 50 }, 'เติมกระดาษ +50 แผ่นแล้ว')
                        }
                        className="h-9 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-neutral-800 text-xs font-semibold transition-colors"
                      >
                        + เติม 50 แผ่น
                      </button>
                    </div>

                    {/* ตั้งค่าตัวเลขถาดและเกณฑ์เตือน */}
                    <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-neutral-100">
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                          ระบุคงเหลือ (แผ่น)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={formCfg.paper_remaining}
                          onChange={(e) => setFormCfg((p) => ({ ...p, paper_remaining: e.target.value }))}
                          className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 text-xs tabular-nums focus:outline-none focus:border-[#1f6f43]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                          ความจุถาด (แผ่น)
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={formCfg.paper_capacity}
                          onChange={(e) => setFormCfg((p) => ({ ...p, paper_capacity: e.target.value }))}
                          className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 text-xs tabular-nums focus:outline-none focus:border-[#1f6f43]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                          เตือนเมื่อต่ำกว่า (แผ่น)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={formCfg.paper_low_threshold}
                          onChange={(e) => setFormCfg((p) => ({ ...p, paper_low_threshold: e.target.value }))}
                          className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 text-xs tabular-nums focus:outline-none focus:border-[#1f6f43]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <label className="flex items-center gap-2 cursor-pointer text-xs text-neutral-700 font-medium">
                        <input
                          type="checkbox"
                          checked={formCfg.auto_pause_low_paper}
                          onChange={(e) =>
                            setFormCfg((p) => ({ ...p, auto_pause_low_paper: e.target.checked }))
                          }
                          className="accent-[#1f6f43] w-4 h-4"
                        />
                        <span>พักรับคิวอัตโนมัติเมื่อกระดาษต่ำกว่าเกณฑ์</span>
                      </label>
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={() =>
                          adminAction(
                            '/api/admin/settings',
                            {
                              paper_remaining: parseInt(formCfg.paper_remaining || '0', 10),
                              paper_capacity: parseInt(formCfg.paper_capacity || '500', 10),
                              paper_low_threshold: parseInt(formCfg.paper_low_threshold || '20', 10),
                              auto_pause_low_paper: formCfg.auto_pause_low_paper,
                            },
                            'บันทึกค่าถาดกระดาษเรียบร้อยแล้ว'
                          )
                        }
                        className="px-3.5 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold shrink-0"
                      >
                        บันทึกค่ากระดาษ
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-5">
                  {/* กล่องขวาบน: ป้าย QR Code ทางเข้าเว็บไซต์ */}
                  <div className="bg-white border border-neutral-200 rounded-2xl p-6 flex flex-col justify-between shadow-sm">
                    <div>
                      <h2 className="font-bold text-base text-neutral-900">
                        ป้าย QR Code ทางเข้าเว็บไซต์หน้าร้าน
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5 mb-4">
                        สำหรับพิมพ์ติดไว้ที่ตู้ Kiosk เพื่อให้ลูกค้าสแกนส่งไฟล์จากมือถือ
                      </p>
                      <div className="flex gap-2 mb-4">
                        <input
                          type="text"
                          value={kioskEntryUrl}
                          onChange={(e) => setKioskEntryUrl(e.target.value)}
                          placeholder="เช่น http://printer.local"
                          className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 text-xs font-mono focus:outline-none focus:border-[#1f6f43]"
                        />
                        <button
                          type="button"
                          disabled={isActing}
                          onClick={() =>
                            adminAction(
                              '/api/admin/settings',
                              { kiosk_url: kioskEntryUrl },
                              'บันทึกลิงก์ทางเข้า Kiosk แล้ว'
                            )
                          }
                          className="h-9 px-3.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-semibold text-neutral-700"
                        >
                          จำค่า URL
                        </button>
                      </div>

                      <div className="flex flex-col items-center p-5 rounded-xl border border-neutral-200 bg-neutral-50">
                        <div className="p-3 bg-white rounded-xl border border-neutral-200">
                          <QRCodeSVG
                            ref={entryQrRef}
                            value={kioskEntryUrl || window.location.origin}
                            size={168}
                            level="M"
                          />
                        </div>
                        <span className="text-xs font-semibold text-neutral-800 mt-2.5">
                          {formCfg.shop_name}
                        </span>
                        <span className="text-[11px] text-neutral-500 font-mono">{kioskEntryUrl}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        await exportQrCardPng({
                          svgElement: entryQrRef.current,
                          headerTitle: 'SCAN TO PRINT · สแกนเพื่อสั่งพิมพ์เอกสาร',
                          shopName: formCfg.shop_name,
                          amountText: 'อัปโหลดไฟล์ · ชำระเงิน · รับเอกสาร',
                          subLine1: kioskEntryUrl,
                          subLine2: `ขาวดำ ${formCfg.price_mono_baht} บาท/หน้า · สี ${formCfg.price_color_baht} บาท/หน้า`,
                          filename: 'Kiosk_Poster_QR.png',
                        })
                        notify('ดาวน์โหลดป้าย QR Code หน้าร้านเรียบร้อยแล้ว')
                      }}
                      className="mt-4 w-full h-11 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      ดาวน์โหลดป้าย QR Code หน้าร้าน (.PNG)
                    </button>
                  </div>

                  {/* กล่องขวาล่าง (ข้อ 2): ช่องทางติดต่อแอดมินแจ้งปัญหา */}
                  <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4 shadow-sm">
                    <div>
                      <h2 className="font-bold text-base text-neutral-900">
                        ช่องทางติดต่อแอดมิน (แสดงหน้าเว็บลูกค้า)
                      </h2>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        แสดงปุ่มโทรและ Line ID บนหน้าลูกค้าเผื่อกรณีกระดาษติดหรือต้องการแจ้งปัญหาโอนเงิน
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-neutral-700 mb-1">
                          เบอร์โทรศัพท์ติดต่อด่วน
                        </label>
                        <input
                          type="text"
                          value={formCfg.contact_phone}
                          onChange={(e) => setFormCfg((p) => ({ ...p, contact_phone: e.target.value }))}
                          placeholder="เช่น 098-225-5520"
                          className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-xs sm:text-sm focus:outline-none focus:border-[#1f6f43]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-neutral-700 mb-1">
                          Line ID หรือช่องทางแชต
                        </label>
                        <input
                          type="text"
                          value={formCfg.contact_line}
                          onChange={(e) => setFormCfg((p) => ({ ...p, contact_line: e.target.value }))}
                          placeholder="เช่น @printkiosk"
                          className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-xs sm:text-sm focus:outline-none focus:border-[#1f6f43]"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={() =>
                          adminAction(
                            '/api/admin/settings',
                            {
                              contact_phone: formCfg.contact_phone.trim(),
                              contact_line: formCfg.contact_line.trim(),
                            },
                            'บันทึกช่องทางติดต่อแอดมินแล้ว'
                          )
                        }
                        className="px-4 py-2 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-xs font-semibold transition-colors"
                      >
                        บันทึกช่องทางติดต่อ
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )
          })()}

        {/* TAB 3: PRICING & PROMPTPAY SETTINGS */}
        {tab === 'settings' && (
          <form
            onSubmit={handleSaveSettings}
            className="max-w-2xl bg-white border border-neutral-200 rounded-2xl p-6 space-y-5 shadow-sm"
          >
            <div>
              <h2 className="font-bold text-base text-neutral-900">
                ตั้งค่าอัตราค่าบริการ & บัญชีรับเงิน PromptPay
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                บันทึกลงฐานข้อมูล PostgreSQL ถาวรและอัปเดตไปหน้าลูกค้าทันที
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  ชื่อระบบ / ชื่อร้าน (แสดงหัวเว็บ)
                </label>
                <input
                  type="text"
                  value={formCfg.shop_name}
                  onChange={(e) => setFormCfg((p) => ({ ...p, shop_name: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#1f6f43]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  เบอร์พร้อมเพย์ (10 หลัก) หรือ เลขบัตร ปชช. (13 หลัก)
                </label>
                <input
                  type="text"
                  value={formCfg.promptpay_id || ''}
                  onChange={(e) => setFormCfg((p) => ({ ...p, promptpay_id: e.target.value }))}
                  placeholder="เบอร์พร้อมเพย์ 10 หลัก หรือเลขประจำตัว 13 หลัก"
                  className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#1f6f43]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  ชื่อบัญชีพร้อมเพย์ (แสดงใต้ QR Code)
                </label>
                <input
                  type="text"
                  value={formCfg.promptpay_account_name || ''}
                  onChange={(e) =>
                    setFormCfg((p) => ({ ...p, promptpay_account_name: e.target.value }))
                  }
                  placeholder="เช่น นายนำโชค พันธุ์วิชัย"
                  className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#1f6f43]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  ราคาพิมพ์ขาวดำ (บาท / หน้า)
                </label>
                <input
                  type="number"
                  step="0.50"
                  min="0"
                  value={formCfg.price_mono_baht}
                  onChange={(e) => setFormCfg((p) => ({ ...p, price_mono_baht: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#1f6f43]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  ราคาพิมพ์สี (บาท / หน้า)
                </label>
                <input
                  type="number"
                  step="0.50"
                  min="0"
                  value={formCfg.price_color_baht}
                  onChange={(e) => setFormCfg((p) => ({ ...p, price_color_baht: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#1f6f43]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  เกณฑ์เผื่อสีคลาดเคลื่อน (%) ก่อนคิดราคาสี
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={formCfg.color_tolerance_percent}
                  onChange={(e) =>
                    setFormCfg((p) => ({ ...p, color_tolerance_percent: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#1f6f43]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  จำนวนชุดสูงสุดต่อออเดอร์ (ชุด)
                </label>
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={formCfg.max_copies}
                  onChange={(e) => setFormCfg((p) => ({ ...p, max_copies: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#1f6f43]"
                />
              </div>
            </div>

            <label className="flex items-start gap-3 p-4 rounded-xl border border-neutral-200 bg-neutral-50 cursor-pointer">
              <input
                type="checkbox"
                checked={formCfg.auto_approve_slip}
                onChange={(e) =>
                  setFormCfg((p) => ({ ...p, auto_approve_slip: e.target.checked }))
                }
                className="mt-0.5 accent-[#1f6f43] w-4 h-4"
              />
              <div>
                <div className="text-sm font-semibold text-neutral-900">
                  อนุมัติสลิปอัตโนมัติทันทีที่ลูกค้าแนบหลักฐาน
                </div>
                <div className="text-xs text-neutral-500 mt-0.5">
                  หากปิดตัวเลือกนี้ ทุกออเดอร์จะรอให้แอดมินกดตรวจสลิปก่อนเริ่มพิมพ์
                </div>
              </div>
            </label>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                เปลี่ยนรหัสผ่าน Admin PIN ใหม่ (เว้นว่างไว้หากใช้รหัสเดิม)
              </label>
              <input
                type="password"
                value={formCfg.new_admin_pin}
                onChange={(e) => setFormCfg((p) => ({ ...p, new_admin_pin: e.target.value }))}
                placeholder="กรอกเฉพาะเมื่อต้องการเปลี่ยนรหัสผ่านใหม่"
                className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#1f6f43]"
              />
            </div>

            <div className="pt-4 border-t border-neutral-200 flex justify-end">
              <button
                type="submit"
                disabled={isActing}
                className="px-5 py-2.5 rounded-xl bg-[#1f6f43] hover:bg-[#185835] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
              >
                บันทึกการตั้งค่าทั้งหมด
              </button>
            </div>
          </form>
        )}

        {/* TAB 4: STORAGE & AUDIT LOGS */}
        {tab === 'logs' && (
          <div className="space-y-5">
            {overview?.storage && (
              <div className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
                <div>
                  <h2 className="font-bold text-sm text-neutral-900">พื้นที่จัดเก็บไฟล์ชั่วคราว</h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    ไฟล์ในระบบ {overview.storage.file_count || 0} รายการ · ใช้พื้นที่รวม{' '}
                    {formatBytes(overview.storage.total_bytes || 0)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isActing}
                  onClick={() =>
                    askConfirm({
                      title: 'ล้างไฟล์เอกสารเก่าที่พิมพ์เสร็จแล้ว',
                      desc: 'ระบบจะลบไฟล์ชั่วคราวของออเดอร์ที่เสร็จสิ้นหรือยกเลิกแล้วเพื่อคืนพื้นที่จัดเก็บ',
                      confirmText: 'ล้างไฟล์เก่า',
                      danger: true,
                      onConfirm: () =>
                        adminAction('/api/admin/cleanup', null, 'ล้างไฟล์เก่าเรียบร้อยแล้ว'),
                    })
                  }
                  className="px-3.5 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  ล้างไฟล์เก่า
                </button>
              </div>
            )}

            <div className="bg-white border border-neutral-200 rounded-2xl p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="font-bold text-base text-neutral-900">ประวัติการทำงานของระบบ (Audit Logs)</h2>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="ค้นหาประวัติหรือรหัสออเดอร์..."
                    className="w-full h-9 pl-8 pr-7 rounded-lg border border-neutral-200 text-xs focus:outline-none focus:border-[#1f6f43]"
                  />
                  {logSearch && (
                    <button
                      type="button"
                      onClick={() => setLogSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto minimal-scroll">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500 bg-neutral-50/60">
                      <th className="py-2.5 px-3 font-semibold">วัน-เวลา</th>
                      <th className="py-2.5 px-3 font-semibold">ผู้ทำรายการ</th>
                      <th className="py-2.5 px-3 font-semibold">เหตุการณ์</th>
                      <th className="py-2.5 px-3 font-semibold">ออเดอร์</th>
                      <th className="py-2.5 px-3 font-semibold">รายละเอียด</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-neutral-400">
                          ยังไม่มีบันทึกประวัติในระบบ
                        </td>
                      </tr>
                    ) : (
                      filteredLogs.map((l, idx) => (
                        <tr key={l.id || idx} className="hover:bg-neutral-50/70">
                          <td className="py-2.5 px-3 whitespace-nowrap text-neutral-500">
                            {formatDateTime(l.created_at)}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-neutral-800">{l.actor || '-'}</td>
                          <td className="py-2.5 px-3 font-mono text-[#1f6f43]">{l.action || '-'}</td>
                          <td className="py-2.5 px-3 font-mono text-neutral-600">{l.order_id || '-'}</td>
                          <td className="py-2.5 px-3 text-neutral-600">{l.note || '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: SLIP PREVIEW */}
      {slipModalOrder && (
        <div
          onClick={() => setSlipModalOrder(null)}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl p-5 max-w-md w-full shadow-xl"
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-bold text-neutral-900">
                  หลักฐานการโอนเงิน ({slipModalOrder.id})
                </h3>
                <p className="text-xs text-neutral-500">
                  ยอดชำระ {formatBaht(slipModalOrder.amount_satang)} บาท
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSlipModalOrder(null)}
                className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-neutral-100 rounded-xl p-2 border border-neutral-200 mb-4 flex items-center justify-center">
              <img
                src={
                  slipModalOrder.slip_url ||
                  `/api/admin/orders/${slipModalOrder.id}/slip?pin=${encodeURIComponent(pin)}`
                }
                alt="สลิปโอนเงิน"
                className="max-h-[65vh] w-auto object-contain rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2">
              {['awaiting_payment', 'pending_verify'].includes(slipModalOrder.status) && (
                <button
                  type="button"
                  disabled={isActing}
                  onClick={async () => {
                    const targetId = slipModalOrder.id
                    const ok = await adminAction(
                      `/api/admin/orders/${targetId}/approve`,
                      null,
                      `อนุมัติ ${targetId} เข้าคิวพิมพ์แล้ว`
                    )
                    if (ok) setSlipModalOrder(null)
                  }}
                  className="px-4 py-2 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-xs font-semibold"
                >
                  อนุมัติเข้าคิวพิมพ์
                </button>
              )}
              <button
                type="button"
                onClick={() => setSlipModalOrder(null)}
                className="px-4 py-2 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-semibold text-neutral-700"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM DIALOG */}
      {confirmDialog && (
        <div
          onClick={() => setConfirmDialog(null)}
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-xl"
          >
            <h3 className="text-sm font-bold text-neutral-900">{confirmDialog.title}</h3>
            <p className="text-xs text-neutral-600 mt-1.5 leading-relaxed">{confirmDialog.desc}</p>
            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-3.5 py-2 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-semibold text-neutral-700"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmDialog.onConfirm
                  setConfirmDialog(null)
                  if (fn) await fn()
                }}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold ${
                  confirmDialog.danger
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#1f6f43] hover:bg-[#185835]'
                }`}
              >
                {confirmDialog.confirmText || 'ยืนยัน'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
