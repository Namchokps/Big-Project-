import React, { useCallback, useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  ArrowUp, Check, Download, ExternalLink, Eye, FileSpreadsheet, FileText,
  History, Layers, Lock, LogOut, PauseCircle, PlayCircle, Printer, Search,
  Settings, SlidersHorizontal, Trash2, X,
} from 'lucide-react'
import { exportQrCardPng, formatBaht, formatBytes, formatDateTime, statusBadgeMeta } from '../utils/kioskHelpers'

export default function AdminPage() {
  const [pin, setPin] = useState(() => sessionStorage.getItem('printkiosk_admin_pin') || '')
  const [pinInput, setPinInput] = useState('')
  const [authError, setAuthError] = useState('')
  const [isAuthed, setIsAuthed] = useState(false)

  const [tab, setTab] = useState('orders')
  const [overview, setOverview] = useState(null)
  const [orders, setOrders] = useState([])
  const [logs, setLogs] = useState([])
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [slipModalOrder, setSlipModalOrder] = useState(null)
  const [toast, setToast] = useState('')

  const [formCfg, setFormCfg] = useState({
    shop_name: 'ระบบบริการพิมพ์เอกสาร',
    service_open: true,
    announcement: '',
    auto_approve_slip: true,
    promptpay_id: '',
    price_mono_baht: '2.00',
    price_color_baht: '5.00',
    color_tolerance_percent: '2',
    max_copies: '20',
    new_admin_pin: '',
  })
  const [kioskEntryUrl, setKioskEntryUrl] = useState(() => window.location.origin)
  const entryQrRef = useRef(null)

  const notify = useCallback((msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2600)
  }, [])

  const loadAdminData = useCallback(async (activePin, populateForm = false) => {
    if (!activePin) return
    const headers = { 'X-Admin-Pin': activePin }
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

    if (populateForm && ovData.settings) {
      const s = ovData.settings
      setFormCfg({
        shop_name: s.shop_name || 'ระบบบริการพิมพ์เอกสาร',
        service_open: Boolean(s.service_open),
        announcement: s.announcement || '',
        auto_approve_slip: Boolean(s.auto_approve_slip),
        promptpay_id: s.promptpay_id || '',
        price_mono_baht: ((s.price_mono_satang || 200) / 100).toFixed(2),
        price_color_baht: ((s.price_color_satang || 500) / 100).toFixed(2),
        color_tolerance_percent: String(s.color_tolerance_percent ?? 2),
        max_copies: String(s.max_copies ?? 20),
        new_admin_pin: '',
      })
    }

    const ordRes = await fetch(`/api/admin/orders?status=${encodeURIComponent(statusFilter)}&q=${encodeURIComponent(searchQuery)}`, { headers })
    if (ordRes.ok) setOrders((await ordRes.json()).orders || [])

    if (tab === 'logs') {
      const logRes = await fetch('/api/admin/audit-logs', { headers })
      if (logRes.ok) setLogs((await logRes.json()).logs || [])
    }
  }, [statusFilter, searchQuery, tab])

  useEffect(() => { if (pin) loadAdminData(pin, true) }, [pin])
  useEffect(() => {
    if (!isAuthed || !pin) return
    loadAdminData(pin, false)
    const id = setInterval(() => loadAdminData(pin, false), 2500)
    return () => clearInterval(id)
  }, [isAuthed, pin, loadAdminData])

  async function adminAction(path, body = null, msg = 'ดำเนินการเรียบร้อยแล้ว') {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'X-Admin-Pin': pin, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (res.ok) { notify(msg); loadAdminData(pin, false) }
  }

  async function handleSaveSettings(e) {
    e.preventDefault()
    const payload = {
      shop_name: formCfg.shop_name,
      service_open: formCfg.service_open,
      announcement: formCfg.announcement,
      auto_approve_slip: formCfg.auto_approve_slip,
      promptpay_id: formCfg.promptpay_id,
      price_mono_satang: Math.round(parseFloat(formCfg.price_mono_baht || '2') * 100),
      price_color_satang: Math.round(parseFloat(formCfg.price_color_baht || '5') * 100),
      color_tolerance_percent: parseFloat(formCfg.color_tolerance_percent || '2'),
      max_copies: parseInt(formCfg.max_copies || '20', 10),
    }
    if (formCfg.new_admin_pin.trim()) payload.new_admin_pin = formCfg.new_admin_pin.trim()
    await adminAction('/api/admin/settings', payload, 'บันทึกการตั้งค่าระบบเรียบร้อยแล้ว')
    if (payload.new_admin_pin) {
      setPin(payload.new_admin_pin)
      sessionStorage.setItem('printkiosk_admin_pin', payload.new_admin_pin)
      setFormCfg((p) => ({ ...p, new_admin_pin: '' }))
    }
  }

  function exportOrdersCsv() {
    if (!orders.length) return
    const cols = ['Order ID', 'Filename', 'Status', 'Payment', 'Mono Pages', 'Color Pages', 'Copies', 'Amount (THB)', 'Created At']
    const rows = orders.map((o) => [o.id, `"${(o.original_name || '').replace(/"/g, '""')}"`, o.status, o.payment_status || '', o.mono_pages, o.color_pages, o.copies, formatBaht(o.amount_satang), o.created_at || ''])
    const csv = '\uFEFF' + [cols.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url; a.download = `printkiosk_orders_${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    URL.revokeObjectURL(url)
    notify('ส่งออกไฟล์ CSV เรียบร้อยแล้ว')
  }

  if (!isAuthed) {
    return (
      <div className="min-h-screen bg-[#f4f6f4] flex items-center justify-center p-4">
        <form onSubmit={(e) => { e.preventDefault(); const t = pinInput.trim(); if (!t) return; setPin(t); sessionStorage.setItem('printkiosk_admin_pin', t); loadAdminData(t, true) }} className="bg-white border border-neutral-200 rounded-2xl p-7 w-full max-w-sm shadow-sm">
          <div className="w-11 h-11 rounded-xl bg-[#1f6f43] text-white flex items-center justify-center mb-4"><Lock className="w-5 h-5" /></div>
          <h1 className="text-lg font-bold text-neutral-900">ผู้ดูแลระบบ (Admin Console)</h1>
          <p className="text-xs text-neutral-500 mt-0.5 mb-5">กรอกรหัส ADMIN_PIN เพื่อเข้าจัดการระบบพิมพ์เอกสาร</p>
          <input type="password" value={pinInput} onChange={(e) => setPinInput(e.target.value)} placeholder="รหัสผ่าน PIN (ค่าเริ่มต้น 123456)" autoFocus className="w-full h-11 px-3.5 rounded-xl border border-neutral-300 text-sm mb-3 focus:outline-none focus:border-[#1f6f43]" />
          {authError && <p className="text-xs text-red-600 mb-3">{authError}</p>}
          <button type="submit" className="w-full h-11 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-sm font-semibold">เข้าสู่ระบบจัดการ</button>
        </form>
      </div>
    )
  }

  const st = overview?.stats || {}
  const printerFault = overview?.printer?.fault || ''

  return (
    <div className="min-h-screen bg-[#f4f6f4] text-neutral-900">
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#1f6f43] text-white text-xs sm:text-sm font-medium px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2">
          <Check className="w-4 h-4" /><span>{toast}</span>
        </div>
      )}

      <header className="bg-white border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#1f6f43] text-white flex items-center justify-center"><Printer className="w-4 h-4" /></div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-base text-neutral-900">Admin Console</span>
                <span className="text-[11px] px-2 py-0.5 rounded bg-[#eaf5ee] text-[#1f6f43] font-semibold">{overview?.settings?.shop_name}</span>
              </div>
              <p className="text-xs text-neutral-500">Raspberry Pi ล่าสุด: {overview?.printer?.last_pi_seen ? formatDateTime(overview.printer.last_pi_seen) : 'ยังไม่ได้เชื่อมต่อสคริปต์ Pi'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a href="/" target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-700 inline-flex items-center gap-1.5">เปิดหน้าลูกค้า <ExternalLink className="w-3.5 h-3.5" /></a>
            <button type="button" onClick={() => { sessionStorage.removeItem('printkiosk_admin_pin'); setIsAuthed(false); setPin(''); setPinInput('') }} className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-600 inline-flex items-center gap-1.5"><LogOut className="w-3.5 h-3.5" />ออกจากระบบ</button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
          <div className="bg-white border border-neutral-200 rounded-xl p-4"><div className="text-xs text-neutral-500">รายได้วันนี้</div><div className="text-xl font-bold text-[#1f6f43] tabular-nums mt-1">฿{formatBaht(st.revenue_today_satang)}</div></div>
          <div className="bg-white border border-neutral-200 rounded-xl p-4"><div className="text-xs text-neutral-500">รายได้สะสมทั้งหมด</div><div className="text-xl font-bold text-neutral-900 tabular-nums mt-1">฿{formatBaht(st.revenue_total_satang)}</div></div>
          <div className="bg-white border border-neutral-200 rounded-xl p-4"><div className="text-xs text-neutral-500">สลิปรอตรวจสอบ</div><div className={`text-xl font-bold tabular-nums mt-1 ${st.pending_slip_orders > 0 ? 'text-amber-600' : 'text-neutral-900'}`}>{st.pending_slip_orders || 0} รายการ</div></div>
          <div className="bg-white border border-neutral-200 rounded-xl p-4"><div className="text-xs text-neutral-500">คิวกำลังทำงาน</div><div className="text-xl font-bold text-neutral-900 tabular-nums mt-1">{st.active_queue_orders || 0} คิว</div></div>
          <div className="bg-white border border-neutral-200 rounded-xl p-4 col-span-2 lg:col-span-1"><div className="text-xs text-neutral-500">กระดาษพิมพ์สำเร็จ</div><div className="text-sm font-bold text-neutral-900 tabular-nums mt-1.5">ขาวดำ {st.mono_sheets_printed || 0} · สี {st.color_sheets_printed || 0} แผ่น</div></div>
        </div>

        <div className="flex flex-wrap gap-1.5 mb-5 bg-white p-1.5 rounded-xl border border-neutral-200 w-fit">
          {[
            { k: 'orders', label: 'จัดการคิว & ออเดอร์', icon: Layers, badge: st.pending_slip_orders > 0 ? st.pending_slip_orders : null },
            { k: 'kiosk', label: 'ควบคุมหน้าร้าน & ป้าย QR', icon: SlidersHorizontal },
            { k: 'settings', label: 'ตั้งค่าราคา & พร้อมเพย์', icon: Settings },
            { k: 'logs', label: 'คลังไฟล์ & ประวัติระบบ', icon: History },
          ].map((item) => {
            const Icon = item.icon
            return (
              <button key={item.k} type="button" onClick={() => setTab(item.k)} className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold ${tab === item.k ? 'bg-[#1f6f43] text-white' : 'text-neutral-600 hover:bg-neutral-100'}`}>
                <Icon className="w-4 h-4" /><span>{item.label}</span>
                {item.badge && <span className="px-1.5 rounded-full bg-amber-500 text-white text-[10px] font-bold">{item.badge}</span>}
              </button>
            )
          })}
        </div>

        {tab === 'orders' && (
          <div className="bg-white border border-neutral-200 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { k: 'all', label: 'ทั้งหมด' },
                  { k: 'pending_slip', label: `รอตรวจสลิป (${st.pending_slip_orders || 0})` },
                  { k: 'queue', label: `คิวพิมพ์ (${st.active_queue_orders || 0})` },
                  { k: 'completed', label: 'เสร็จสิ้น' },
                  { k: 'cancelled', label: 'ยกเลิก' },
                ].map((f) => (
                  <button key={f.k} type="button" onClick={() => setStatusFilter(f.k)} className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${statusFilter === f.k ? 'bg-[#1f6f43] border-[#1f6f43] text-white' : 'bg-white border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}>{f.label}</button>
                ))}
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-60">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="ค้นหารหัสออเดอร์ หรือชื่อไฟล์..." className="w-full h-9 pl-8 pr-3 rounded-lg border border-neutral-200 text-xs focus:outline-none focus:border-[#1f6f43]" />
                </div>
                <button type="button" onClick={exportOrdersCsv} className="h-9 px-3 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-700 inline-flex items-center gap-1.5 shrink-0"><FileSpreadsheet className="w-3.5 h-3.5 text-[#1f6f43]" />Export CSV</button>
              </div>
            </div>

            <div className="overflow-x-auto minimal-scroll">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 text-neutral-500">
                    <th className="py-2.5 px-3 font-semibold">รหัส / เวลา</th>
                    <th className="py-2.5 px-3 font-semibold">เอกสาร</th>
                    <th className="py-2.5 px-3 font-semibold">รายละเอียด</th>
                    <th className="py-2.5 px-3 font-semibold">ยอดเงิน</th>
                    <th className="py-2.5 px-3 font-semibold">สถานะ</th>
                    <th className="py-2.5 px-3 font-semibold text-right">จัดการคิว / คำสั่ง</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {orders.length === 0 ? (
                    <tr><td colSpan={6} className="py-12 text-center text-neutral-400">ไม่พบรายการคำสั่งซื้อตามเงื่อนไขที่เลือก</td></tr>
                  ) : orders.map((o) => {
                    const badge = statusBadgeMeta(o.status, o.payment_status)
                    return (
                      <tr key={o.id} className="hover:bg-neutral-50/70">
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-mono font-semibold text-neutral-900 flex items-center gap-1">{o.id}{o.priority > 0 && <span className="px-1.5 rounded bg-amber-100 text-amber-800 font-sans text-[10px]">ด่วน</span>}</div>
                          <div className="text-neutral-400 mt-0.5">{formatDateTime(o.created_at)}</div>
                        </td>
                        <td className="py-3 px-3 max-w-[200px]">
                          <div className="font-medium text-neutral-800 truncate">{o.original_name || '-'}</div>
                          <a href={`/api/admin/orders/${o.id}/pdf?pin=${encodeURIComponent(pin)}`} target="_blank" rel="noreferrer" className="text-[11px] text-[#1f6f43] hover:underline inline-flex items-center gap-1 mt-0.5"><FileText className="w-3 h-3" />เปิดไฟล์ PDF</a>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-neutral-600"><div>ขาวดำ {o.mono_pages} · สี {o.color_pages} หน้า</div><div className="text-neutral-400">× {o.copies} ชุด</div></td>
                        <td className="py-3 px-3 whitespace-nowrap font-bold text-neutral-900 tabular-nums">{formatBaht(o.amount_satang)} ฿</td>
                        <td className="py-3 px-3 whitespace-nowrap"><span className={`inline-block px-2 py-0.5 rounded-md border font-medium ${badge.cls}`}>{badge.label}</span></td>
                        <td className="py-3 px-3 whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                            {o.has_slip && <button type="button" onClick={() => setSlipModalOrder(o)} className="px-2.5 py-1 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-800 font-medium inline-flex items-center gap-1"><Eye className="w-3.5 h-3.5 text-[#1f6f43]" />ดูสลิป</button>}
                            {o.status === 'awaiting_payment' && <button type="button" onClick={() => adminAction(`/api/admin/orders/${o.id}/approve`, null, `อนุมัติ ${o.id} เข้าคิวพิมพ์แล้ว`)} className="px-2.5 py-1 rounded-lg bg-[#1f6f43] hover:bg-[#185835] text-white font-medium">อนุมัติพิมพ์</button>}
                            {['paid', 'queued'].includes(o.status) && <button type="button" onClick={() => adminAction(`/api/admin/orders/${o.id}/priority`, null, `ดัน ${o.id} ขึ้นคิวแรกแล้ว`)} className="px-2 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-100 text-neutral-700" title="ดันขึ้นคิวแรก"><ArrowUp className="w-3.5 h-3.5" /></button>}
                            {['paid', 'queued', 'printing'].includes(o.status) && <button type="button" onClick={() => adminAction(`/api/admin/orders/${o.id}/complete`, null, `บันทึก ${o.id} เป็นพิมพ์เสร็จสมบูรณ์`)} className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white font-medium">จบงาน</button>}
                            {['completed', 'failed', 'cancelled'].includes(o.status) && <button type="button" onClick={() => adminAction(`/api/admin/orders/${o.id}/reprint`, null, `ส่ง ${o.id} เข้าคิวพิมพ์ซ้ำแล้ว`)} className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-100 text-neutral-700 font-medium">พิมพ์ซ้ำ</button>}
                            {!['completed', 'cancelled'].includes(o.status) && <button type="button" onClick={() => adminAction(`/api/admin/orders/${o.id}/cancel`, null, `ยกเลิก ${o.id} แล้ว`)} className="px-2 py-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50">ยกเลิก</button>}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'kiosk' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
              <div><h2 className="font-bold text-base text-neutral-900">สถานะการเปิดให้บริการ & เครื่องพิมพ์</h2><p className="text-xs text-neutral-500 mt-0.5">ควบคุมการรับคิว ข้อความประกาศ และไฟเตือนเครื่องพิมพ์</p></div>
              <div className="flex items-center justify-between p-4 rounded-xl border border-neutral-200 bg-neutral-50">
                <div><div className="font-semibold text-sm text-neutral-900">สถานะหน้าร้าน: {formCfg.service_open ? 'เปิดรับคิวปกติ' : 'พักรับคิวชั่วคราว'}</div><div className="text-xs text-neutral-500">หากพักชั่วคราว ลูกค้าจะอัปโหลดไฟล์ใหม่ไม่ได้</div></div>
                <button type="button" onClick={() => { const next = !formCfg.service_open; setFormCfg((p) => ({ ...p, service_open: next })); adminAction('/api/admin/settings', { service_open: next }, next ? 'เปิดรับคิวปกติแล้ว' : 'พักรับคิวชั่วคราวแล้ว') }} className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 text-white ${formCfg.service_open ? 'bg-neutral-900' : 'bg-[#1f6f43]'}`}>
                  {formCfg.service_open ? <PauseCircle className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}{formCfg.service_open ? 'กดพักรับคิว' : 'กดเปิดรับคิว'}
                </button>
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1.5">ข้อความประกาศบนหัวเว็บลูกค้า</label>
                <div className="flex gap-2">
                  <input type="text" value={formCfg.announcement} onChange={(e) => setFormCfg((p) => ({ ...p, announcement: e.target.value }))} placeholder="เว้นว่างไว้หากไม่ต้องการแสดงประกาศ" className="flex-1 h-10 px-3 rounded-xl border border-neutral-300 text-xs sm:text-sm" />
                  <button type="button" onClick={() => adminAction('/api/admin/settings', { announcement: formCfg.announcement }, 'อัปเดตประกาศแล้ว')} className="h-10 px-4 rounded-xl bg-[#1f6f43] text-white text-xs font-semibold">บันทึก</button>
                </div>
              </div>
              <div className="pt-3 border-t border-neutral-200">
                <label className="block text-xs font-semibold text-neutral-700 mb-2">สถานะเครื่องพิมพ์ / ทดสอบไฟกะพริบเหลือง-แดง</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { k: '', label: 'ปกติ (พร้อมพิมพ์)' },
                    { k: 'offline', label: 'เครื่องพิมพ์ออฟไลน์' },
                    { k: 'media-jam', label: 'กระดาษติด (Jam)' },
                    { k: 'media-empty', label: 'กระดาษหมด (Empty)' },
                  ].map((opt) => (
                    <button key={opt.k} type="button" onClick={() => adminAction('/api/admin/printer', { fault: opt.k }, 'อัปเดตสถานะเครื่องพิมพ์แล้ว')} className={`py-2.5 px-3 rounded-xl border text-xs font-medium text-left ${printerFault === opt.k ? (opt.k === '' ? 'border-[#1f6f43] bg-[#eaf5ee] text-[#1f6f43] font-semibold' : 'border-red-500 bg-red-50 text-red-700 font-semibold') : 'border-neutral-200 hover:bg-neutral-50 text-neutral-700'}`}>{opt.label}</button>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-white border border-neutral-200 rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <h2 className="font-bold text-base text-neutral-900">ป้าย QR Code ทางเข้าเว็บไซต์หน้าร้าน</h2>
                <p className="text-xs text-neutral-500 mt-0.5 mb-4">สำหรับพิมพ์ติดไว้ที่เครื่องพิมพ์ให้ลูกค้าสแกนเข้าเว็บ</p>
                <input type="text" value={kioskEntryUrl} onChange={(e) => setKioskEntryUrl(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-neutral-300 text-xs font-mono mb-4" />
                <div className="flex flex-col items-center p-5 rounded-xl border border-neutral-200 bg-neutral-50">
                  <div className="p-3 bg-white rounded-xl border border-neutral-200"><QRCodeSVG ref={entryQrRef} value={kioskEntryUrl || window.location.origin} size={168} level="M" /></div>
                  <span className="text-xs font-semibold text-neutral-800 mt-2.5">{formCfg.shop_name}</span>
                  <span className="text-[11px] text-neutral-500 font-mono">{kioskEntryUrl}</span>
                </div>
              </div>
              <button type="button" onClick={() => exportQrCardPng({ svgElement: entryQrRef.current, headerTitle: 'SCAN TO PRINT · สแกนเพื่อสั่งพิมพ์เอกสาร', shopName: formCfg.shop_name, amountText: 'อัปโหลด PDF · ชำระเงิน · รับเอกสาร', subLine1: kioskEntryUrl, subLine2: `ขาวดำ ${formCfg.price_mono_baht} บาท/หน้า · สี ${formCfg.price_color_baht} บาท/หน้า`, filename: 'Kiosk_Poster_QR.png' })} className="mt-4 w-full h-11 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2">
                <Download className="w-4 h-4" />ดาวน์โหลดป้าย QR Code หน้าร้าน (.PNG)
              </button>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <form onSubmit={handleSaveSettings} className="max-w-2xl bg-white border border-neutral-200 rounded-2xl p-6 space-y-5">
            <div><h2 className="font-bold text-base text-neutral-900">ตั้งค่าอัตราค่าบริการ & บัญชีรับเงิน PromptPay</h2><p className="text-xs text-neutral-500 mt-0.5">บันทึกลงฐานข้อมูล PostgreSQL ถาวรและมีผลทันที</p></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div><label className="block text-xs font-semibold text-neutral-700 mb-1">ชื่อระบบ / ชื่อร้าน</label><input type="text" value={formCfg.shop_name} onChange={(e) => setFormCfg((p) => ({ ...p, shop_name: e.target.value }))} className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm" /></div>
              <div><label className="block text-xs font-semibold text-neutral-700 mb-1">เบอร์พร้อมเพย์ (10 หลัก) หรือ เลขบัตร ปชช. (13 หลัก)</label><input type="text" value={formCfg.promptpay_id} onChange={(e) => setFormCfg((p) => ({ ...p, promptpay_id: e.target.value }))} className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm font-mono" /></div>
              <div><label className="block text-xs font-semibold text-neutral-700 mb-1">ราคาหน้าขาวดำ (บาท/หน้า)</label><input type="number" step="0.50" min="0" value={formCfg.price_mono_baht} onChange={(e) => setFormCfg((p) => ({ ...p, price_mono_baht: e.target.value }))} className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm" /></div>
              <div><label className="block text-xs font-semibold text-neutral-700 mb-1">ราคาหน้าสี (บาท/หน้า)</label><input type="number" step="0.50" min="0" value={formCfg.price_color_baht} onChange={(e) => setFormCfg((p) => ({ ...p, price_color_baht: e.target.value }))} className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm" /></div>
              <div><label className="block text-xs font-semibold text-neutral-700 mb-1">เกณฑ์เผื่อสีคลาดเคลื่อน (%)</label><input type="number" step="0.5" min="0" max="50" value={formCfg.color_tolerance_percent} onChange={(e) => setFormCfg((p) => ({ ...p, color_tolerance_percent: e.target.value }))} className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm" /></div>
              <div><label className="block text-xs font-semibold text-neutral-700 mb-1">จำนวนชุดสูงสุดต่อออเดอร์</label><input type="number" min="1" max="100" value={formCfg.max_copies} onChange={(e) => setFormCfg((p) => ({ ...p, max_copies: e.target.value }))} className="w-full h-10 px-3 rounded-xl border border-neutral-300 text-sm" /></div>
            </div>
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-neutral-200 bg-neutral-50 cursor-pointer">
              <input type="checkbox" checked={formCfg.auto_approve_slip} onChange={(e) => setFormCfg((p) => ({ ...p, auto_approve_slip: e.target.checked }))} className="mt-0.5 w-4 h-4 accent-[#1f6f43]" />
              <div><span className="block text-sm font-semibold text-neutral-900">ส่งเข้าคิวพิมพ์อัตโนมัติทันทีเมื่อลูกค้าแนบรูปสลิป</span><span className="block text-xs text-neutral-500">หากติ๊กออก ระบบจะพักไว้ที่สถานะ "รอตรวจสลิป" เพื่อให้แอดมินกดอนุมัติเอง</span></div>
            </label>
            <div><label className="block text-xs font-semibold text-neutral-700 mb-1">เปลี่ยนรหัส Admin PIN ใหม่ (เว้นว่างหากใช้รหัสเดิม)</label><input type="password" value={formCfg.new_admin_pin} onChange={(e) => setFormCfg((p) => ({ ...p, new_admin_pin: e.target.value }))} placeholder="อย่างน้อย 4 ตัวอักษร" className="w-full sm:w-72 h-10 px-3 rounded-xl border border-neutral-300 text-sm" /></div>
            <button type="submit" className="h-11 px-6 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-sm font-semibold">บันทึกการตั้งค่าทั้งหมด</button>
          </form>
        )}

        {tab === 'logs' && (
          <div className="space-y-5">
            <div className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div><h2 className="font-bold text-base text-neutral-900">จัดการคลังรูปภาพและไฟล์บน Docker</h2><p className="text-xs text-neutral-500 mt-0.5">ไฟล์เอกสารปัจจุบัน: <strong>{st.stored_documents || 0} ไฟล์</strong> ({formatBytes(st.stored_bytes || 0)})</p></div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => adminAction('/api/admin/cleanup', { hours: 24 }, 'ล้างไฟล์ที่เก่าเกิน 24 ชม. แล้ว')} className="px-3.5 py-2 rounded-xl border border-neutral-300 hover:bg-neutral-50 text-xs font-medium inline-flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5" />ล้างไฟล์เก่าเกิน 24 ชม.</button>
                <button type="button" onClick={() => adminAction('/api/admin/cleanup', { hours: 0 }, 'ล้างไฟล์เอกสารที่จบงานแล้วเรียบร้อย')} className="px-3.5 py-2 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium inline-flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5" />ล้างไฟล์ที่จบงานแล้วทั้งหมด</button>
              </div>
            </div>
            <div className="bg-white border border-neutral-200 rounded-2xl p-5">
              <h3 className="font-bold text-sm text-neutral-900 mb-3">ประวัติการทำงานของระบบ (Audit Log)</h3>
              <div className="overflow-x-auto minimal-scroll max-h-[420px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead><tr className="border-b border-neutral-200 text-neutral-500"><th className="py-2 px-3">เวลา</th><th className="py-2 px-3">ผู้ดำเนินการ</th><th className="py-2 px-3">เหตุการณ์</th><th className="py-2 px-3">รหัสออเดอร์</th><th className="py-2 px-3">หมายเหตุ</th></tr></thead>
                  <tbody className="divide-y divide-neutral-100">
                    {logs.map((l) => (
                      <tr key={l.id}><td className="py-2 px-3 whitespace-nowrap text-neutral-500">{formatDateTime(l.at)}</td><td className="py-2 px-3 font-medium">{l.actor}</td><td className="py-2 px-3 font-mono text-[#1f6f43]">{l.action}</td><td className="py-2 px-3 font-mono text-neutral-600">{l.order_id || '-'}</td><td className="py-2 px-3 text-neutral-500">{l.note || '-'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {slipModalOrder && (
        <div onClick={() => setSlipModalOrder(null)} className="fixed inset-0 z-50 bg-neutral-950/75 flex items-center justify-center p-4">
          <div onClick={(e) => e.stopPropagation()} className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between">
              <div><h3 className="font-bold text-sm text-neutral-900">หลักฐานการโอนเงิน ({slipModalOrder.id})</h3><p className="text-xs text-[#1f6f43] font-semibold">ยอดชำระ: {formatBaht(slipModalOrder.amount_satang)} บาท</p></div>
              <button type="button" onClick={() => setSlipModalOrder(null)} className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 bg-neutral-100 max-h-[65vh] overflow-auto flex justify-center">
              <img src={`/api/admin/orders/${slipModalOrder.id}/slip?pin=${encodeURIComponent(pin)}`} alt="Slip" className="max-w-full h-auto rounded-xl border border-neutral-200 bg-white" />
            </div>
            {slipModalOrder.status === 'awaiting_payment' && (
              <div className="p-4 border-t border-neutral-200 flex gap-2 justify-end">
                <button type="button" onClick={() => { adminAction(`/api/admin/orders/${slipModalOrder.id}/reject-slip`, null, 'แจ้งปฏิเสธสลิปแล้ว'); setSlipModalOrder(null) }} className="px-4 py-2 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold">ปฏิเสธสลิป</button>
                <button type="button" onClick={() => { adminAction(`/api/admin/orders/${slipModalOrder.id}/approve`, null, 'อนุมัติส่งเข้าคิวพิมพ์แล้ว'); setSlipModalOrder(null) }} className="px-5 py-2 rounded-xl bg-[#1f6f43] hover:bg-[#185835] text-white text-xs font-semibold">อนุมัติส่งพิมพ์ทันที</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}