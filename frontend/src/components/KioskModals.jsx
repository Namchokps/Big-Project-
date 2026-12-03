import React, { useEffect, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from 'lucide-react'

function formatBahtLocal(satang) {
  return ((satang || 0) / 100).toFixed(2)
}

function formatWaitLocal(sec, activeCount = 0) {
  if (!activeCount || !sec || sec <= 0) return 'ไม่มี / 0 นาที'
  if (sec < 60) return `ประมาณ ${sec} วินาที`
  return `ประมาณ ${Math.ceil(sec / 60)} นาที`
}

/* ==================== 1. SLIDE-OVER DRAWER: เช็กคิวพิมพ์เรียลไทม์ ==================== */
export function QueueDrawerModal({
  open,
  isOpen,
  queueDrawerOpen,
  onClose,
  setQueueDrawerOpen,
  queueInfo,
  queue,
  order,
  currentOrder,
  savedSession,
  lookupOrderId,
  setLookupOrderId,
  lookupError,
  onLookup,
  onResumeOrder,
  resumeSavedOrder,
  onSearch,
}) {
  const [localOrderId, setLocalOrderId] = useState('')
  const [localError, setLocalError] = useState('')
  const [localResult, setLocalResult] = useState(null)
  const [isSearching, setIsSearching] = useState(false)

  const shouldShow =
    open !== undefined
      ? open
      : isOpen !== undefined
      ? isOpen
      : queueDrawerOpen !== undefined
      ? queueDrawerOpen
      : true

  if (!shouldShow) return null

  const q = queueInfo || queue || {}
  const printingCount = q.printing_count ?? 0
  const waitingCount = q.waiting_count ?? q.queued_count ?? 0
  const activeTotal = q.active_total ?? q.total_active ?? printingCount + waitingCount
  const estWaitSec = q.estimated_wait_sec ?? q.estimated_wait_seconds ?? 0
  const items = Array.isArray(q.items) ? q.items : []

  const activeOrder = order || currentOrder || null
  const inputVal = lookupOrderId !== undefined ? lookupOrderId : localOrderId
  const setInputVal = setLookupOrderId || setLocalOrderId
  const errMsg = lookupError || localError

  function handleClose() {
    if (onClose) onClose()
    else if (setQueueDrawerOpen) setQueueDrawerOpen(false)
  }

  async function handleLookupSubmit(e) {
    e.preventDefault()
    const trimmed = (inputVal || '').trim()
    if (!trimmed) return

    setLocalError('')
    setLocalResult(null)
    const tok = savedSession?.orderId === trimmed ? savedSession.token : ''

    const externalHandler = onLookup || onResumeOrder || resumeSavedOrder || onSearch
    if (externalHandler) {
      await externalHandler(trimmed, tok)
      return
    }

    setIsSearching(true)
    try {
      const res = await fetch(`/api/public/orders/${encodeURIComponent(trimmed)}`)
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        throw new Error(data?.detail || 'ไม่พบรหัสคำสั่งซื้อนี้ในระบบ')
      }
      setLocalResult(data)
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'ไม่พบรหัสคำสั่งซื้อ')
    } finally {
      setIsSearching(false)
    }
  }

  return (
    <div
      onClick={handleClose}
      className="fixed inset-0 z-50 bg-neutral-900/50 backdrop-blur-[1px] flex justify-end"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-md h-full shadow-2xl border-l border-emerald-900/10 flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between bg-[#fafcfb]">
          <div>
            <h3 className="font-bold text-base text-neutral-900">สถานะคิวพิมพ์ปัจจุบัน</h3>
            <p className="text-xs text-neutral-500 mt-0.5">อัปเดตข้อมูลอัตโนมัติแบบเรียลไทม์</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-xl border border-neutral-200 hover:bg-neutral-100 text-neutral-600 transition-colors"
            aria-label="ปิดหน้าต่างคิว"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-5">
          {/* สรุปตัวเลขคิว */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="border border-neutral-200 rounded-xl p-3 bg-neutral-50/80 text-center">
              <div className="text-xl font-bold text-neutral-900 tabular-nums">{printingCount}</div>
              <div className="text-[11px] text-neutral-500 mt-0.5">กำลังพิมพ์</div>
            </div>
            <div className="border border-emerald-200/80 rounded-xl p-3 bg-emerald-50/50 text-center">
              <div className="text-xl font-bold text-emerald-700 tabular-nums">{waitingCount}</div>
              <div className="text-[11px] text-emerald-800/80 mt-0.5">รอคิวพิมพ์</div>
            </div>
            <div className="border border-neutral-200 rounded-xl p-3 bg-neutral-50/80 text-center flex flex-col justify-center">
              <div className="text-xs font-bold text-neutral-900">
                {formatWaitLocal(estWaitSec, activeTotal)}
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5">เวลารอโดยประมาณ</div>
            </div>
          </div>

          {/* ค้นหาออเดอร์เดิม */}
          <form
            onSubmit={handleLookupSubmit}
            className="bg-neutral-50 border border-neutral-200 rounded-xl p-3.5"
          >
            <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
              ตรวจสอบสถานะออเดอร์ของคุณ
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={inputVal}
                  onChange={(e) => setInputVal(e.target.value)}
                  placeholder="กรอกรหัส เช่น ord_a1b2c3..."
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-neutral-300 bg-white text-xs font-mono focus:outline-none focus:border-emerald-700"
                />
              </div>
              <button
                type="submit"
                disabled={isSearching}
                className="h-9 px-3.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
              >
                {isSearching ? '...' : 'ค้นหา'}
              </button>
            </div>
            {errMsg && <p className="text-xs text-red-600 mt-1.5 font-medium">{errMsg}</p>}

            {localResult && (
              <div className="mt-3 p-3 rounded-lg bg-white border border-emerald-200 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-neutral-500">รหัส:</span>
                  <strong className="font-mono text-neutral-900">{localResult.id}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">ไฟล์:</span>
                  <span className="font-medium text-neutral-800 truncate max-w-[180px]">
                    {localResult.document_name}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">สถานะ:</span>
                  <strong className="text-emerald-700">{localResult.status}</strong>
                </div>
              </div>
            )}
          </form>

          {/* รายการคิวปัจจุบัน */}
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-2.5">
              ลำดับคิวในเครื่องพิมพ์ ({items.length})
            </h4>

            {items.length === 0 ? (
              <div className="border border-dashed border-neutral-200 rounded-xl py-10 text-center text-xs text-neutral-400">
                ไม่มีคิวค้างในระบบ · พร้อมพิมพ์ทันที
              </div>
            ) : (
              <div className="space-y-2">
                {items.map((item) => {
                  const displayId = item.short_id || item.order_id_masked || item.id
                  const isMine =
                    Boolean(activeOrder) &&
                    (activeOrder.short_id === item.short_id ||
                      (activeOrder.id && item.short_id && activeOrder.id.endsWith(item.short_id)))

                  return (
                    <div
                      key={item.position}
                      className={`flex items-center justify-between p-3 rounded-xl border text-xs ${
                        isMine
                          ? 'border-emerald-600 bg-emerald-50/50'
                          : 'border-neutral-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="w-6 h-6 rounded-lg bg-emerald-800 text-white font-bold inline-flex items-center justify-center tabular-nums">
                          {item.position}
                        </span>
                        <div>
                          <div className="font-semibold text-neutral-900 font-mono">
                            #{displayId}
                            {isMine && (
                              <span className="text-[10px] font-sans px-1.5 py-0.5 rounded bg-emerald-700 text-white ml-1.5">
                                คิวของคุณ
                              </span>
                            )}
                          </div>
                          <div className="text-neutral-500 mt-0.5">
                            {item.sheets} แผ่น ·{' '}
                            {item.color_mode === 'mono' ? 'ขาวดำ' : 'สีอัตโนมัติ'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-md font-semibold ${
                          item.status === 'printing'
                            ? 'bg-emerald-700 text-white'
                            : 'bg-neutral-100 text-neutral-700'
                        }`}
                      >
                        {item.status === 'printing'
                          ? `กำลังพิมพ์ ${item.progress_pct ?? 0}%`
                          : 'รอคิว'}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ==================== 2. MODAL ซูมดูรูปตัวอย่างหน้าเอกสาร ==================== */
export function PagePreviewModal({
  open,
  isOpen,
  doc,
  document: docProp,
  docId,
  page,
  previewPageObj,
  pageObj,
  previewPageNo,
  setPreviewPageNo,
  totalPages,
  pageCount,
  token,
  accessToken,
  colorMode = 'auto',
  selectedPages = [],
  isSelected: isSelectedProp,
  onTogglePage,
  togglePage,
  onToggle,
  onPrev,
  onNext,
  onChangePage,
  onClose,
  imgUrl,
  imageUrl,
}) {
  const resolvedDoc = doc || docProp || null
  const resolvedPage =
    page ||
    previewPageObj ||
    pageObj ||
    (resolvedDoc?.pages && previewPageNo !== null && previewPageNo !== undefined
      ? resolvedDoc.pages.find((p) => p.page_no === previewPageNo)
      : null)

  const shouldShow =
    (open !== undefined ? open : isOpen !== undefined ? isOpen : true) &&
    Boolean(resolvedPage)

  const maxPages =
    totalPages || pageCount || resolvedDoc?.page_count || resolvedDoc?.pages?.length || 1

  useEffect(() => {
    if (!shouldShow || !resolvedPage) return
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (onClose) onClose()
        else if (setPreviewPageNo) setPreviewPageNo(null)
      } else if (e.key === 'ArrowLeft' && resolvedPage.page_no > 1) {
        if (onPrev) onPrev()
        else if (onChangePage) onChangePage(resolvedPage.page_no - 1)
        else if (setPreviewPageNo) setPreviewPageNo(resolvedPage.page_no - 1)
      } else if (e.key === 'ArrowRight' && resolvedPage.page_no < maxPages) {
        if (onNext) onNext()
        else if (onChangePage) onChangePage(resolvedPage.page_no + 1)
        else if (setPreviewPageNo) setPreviewPageNo(resolvedPage.page_no + 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shouldShow, resolvedPage, maxPages, onClose, onPrev, onNext, onChangePage, setPreviewPageNo])

  if (!shouldShow || !resolvedPage) return null

  const resolvedDocId = docId || resolvedDoc?.id
  const tok = token || accessToken || ''
  const src =
    imgUrl ||
    imageUrl ||
    (resolvedDocId
      ? `/api/documents/${resolvedDocId}/pages/${resolvedPage.page_no}/preview?t=${encodeURIComponent(tok)}`
      : '')

  const isPageSelected =
    isSelectedProp !== undefined
      ? isSelectedProp
      : Array.isArray(selectedPages) && selectedPages.includes(resolvedPage.page_no)

  function handleClose() {
    if (onClose) onClose()
    else if (setPreviewPageNo) setPreviewPageNo(null)
  }

  function handleToggle() {
    const fn = onTogglePage || togglePage || onToggle
    if (fn) fn(resolvedPage.page_no)
  }

  function handlePrev() {
    if (resolvedPage.page_no <= 1) return
    if (onPrev) onPrev()
    else if (onChangePage) onChangePage(resolvedPage.page_no - 1)
    else if (setPreviewPageNo) setPreviewPageNo(resolvedPage.page_no - 1)
  }

  function handleNext() {
    if (resolvedPage.page_no >= maxPages) return
    if (onNext) onNext()
    else if (onChangePage) onChangePage(resolvedPage.page_no + 1)
    else if (setPreviewPageNo) setPreviewPageNo(resolvedPage.page_no + 1)
  }

  return (
    <div
      onClick={handleClose}
      className="fixed inset-0 z-50 bg-neutral-950/75 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-neutral-200 rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Top Controls */}
        <div className="px-4 sm:px-5 py-3 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm text-neutral-900">
              หน้า {resolvedPage.page_no} / {maxPages}
            </span>
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                resolvedPage.detected_type === 'color'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-neutral-100 text-neutral-600'
              }`}
            >
              {resolvedPage.detected_type === 'color'
                ? 'หน้าสี'
                : resolvedPage.detected_type === 'blank'
                ? 'หน้าว่าง'
                : 'ขาวดำ'}
            </span>
            {typeof resolvedPage.color_ratio === 'number' && (
              <span className="text-xs text-neutral-500">
                (สัดส่วนสี {(resolvedPage.color_ratio * 100).toFixed(1)}%)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggle}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                isPageSelected
                  ? 'bg-emerald-700 border-emerald-700 text-white'
                  : 'bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              {isPageSelected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
              <span>{isPageSelected ? 'เลือกพิมพ์อยู่' : 'กดเลือกหน้านี้'}</span>
            </button>

            <button
              type="button"
              disabled={resolvedPage.page_no <= 1}
              onClick={handlePrev}
              className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 disabled:opacity-35"
              aria-label="หน้าก่อนหน้า"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={resolvedPage.page_no >= maxPages}
              onClick={handleNext}
              className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 disabled:opacity-35"
              aria-label="หน้าถัดไป"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-100 text-neutral-600"
              aria-label="ปิดหน้าต่างซูม"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Image Preview */}
        <div className="flex-1 overflow-auto bg-neutral-100 p-4 flex justify-center items-start">
          <img
            src={src}
            alt={`ตัวอย่างหน้าที่ ${resolvedPage.page_no}`}
            className={`max-w-full h-auto rounded-lg bg-white border border-neutral-200 shadow-sm ${
              colorMode === 'mono' ? 'grayscale' : ''
            }`}
          />
        </div>
      </div>
    </div>
  )
}

/* ==================== 3. MODAL ตรวจรูปสลิปสำหรับหน้า Admin ==================== */
export function SlipPreviewModal({
  order,
  slipModalOrder,
  pin = '',
  onClose,
  onApprove,
  onReject,
}) {
  const target = order || slipModalOrder
  if (!target) return null

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-neutral-950/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-sm text-neutral-900">
              หลักฐานการโอนเงิน ({target.id})
            </h3>
            <p className="text-xs text-emerald-700 font-semibold">
              ยอดที่ต้องชำระ: {formatBahtLocal(target.amount_satang)} บาท
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 bg-neutral-100 max-h-[65vh] overflow-auto flex justify-center">
          <img
            src={`/api/admin/orders/${target.id}/slip?pin=${encodeURIComponent(pin)}`}
            alt="Payment Slip"
            className="max-w-full h-auto rounded-xl border border-neutral-200 bg-white"
          />
        </div>

        {target.status === 'awaiting_payment' && (
          <div className="p-4 border-t border-neutral-200 flex gap-2 justify-end">
            {onReject && (
              <button
                type="button"
                onClick={() => onReject(target)}
                className="px-4 py-2 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold"
              >
                ปฏิเสธสลิป
              </button>
            )}
            {onApprove && (
              <button
                type="button"
                onClick={() => onApprove(target)}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
              >
                อนุมัติส่งพิมพ์ทันที
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/* ==================== EXPORT ALIASES (รองรับทุกชื่อที่หน้าเว็บเรียกใช้) ==================== */
export const QueueDrawer = QueueDrawerModal
export const PageZoomModal = PagePreviewModal
export const PreviewModal = PagePreviewModal
export const ZoomModal = PagePreviewModal
export const ZoomPreviewModal = PagePreviewModal
export const SlipModal = SlipPreviewModal

export default {
  QueueDrawerModal,
  QueueDrawer,
  PagePreviewModal,
  PageZoomModal,
  PreviewModal,
  SlipPreviewModal,
}
