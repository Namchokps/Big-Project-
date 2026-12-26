/* ==================== CONSTANTS ==================== */
export const MAX_UPLOAD_MB = 20
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024

export const ACCEPT_OFFICE =
  '.doc,.docx,.ppt,.pptx,.xls,.xlsx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const ACCEPT_PDF = '.pdf,application/pdf'
export const ACCEPT_IMAGE = '.jpg,.jpeg,.png,.heic,.heif,image/jpeg,image/png,image/heic,image/heif'
export const ACCEPT_ALL_DOCS = `${ACCEPT_OFFICE},${ACCEPT_PDF},${ACCEPT_IMAGE}`

/* ==================== FORMATTERS ==================== */
export function formatBaht(satang) {
  return ((Number(satang) || 0) / 100).toFixed(2)
}

export function formatBytes(bytes) {
  const b = Number(bytes) || 0
  if (b <= 0) return '0 B'
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / (1024 * 1024)).toFixed(2)} MB`
}

export function formatDateTime(iso) {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString('th-TH', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return String(iso)
  }
}

export function formatWaitTime(sec, activeCount) {
  if (activeCount !== undefined && Number(activeCount) <= 0) {
    return '0 นาที'
  }
  const s = Number(sec) || 0
  if (s <= 0) return '0 นาที'
  if (s < 60) return `ประมาณ ${s} วินาที`
  return `ประมาณ ${Math.ceil(s / 60)} นาที`
}

export function formatCountdown(remainSec) {
  const safe = Math.max(0, Math.floor(Number(remainSec) || 0))
  const mm = String(Math.floor(safe / 60)).padStart(2, '0')
  const ss = String(safe % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

/* ==================== PARSERS & STATUS HELPERS ==================== */
export function parseApiError(data, fallback = 'เกิดข้อผิดพลาดในการเชื่อมต่อระบบ') {
  if (!data) return fallback
  if (typeof data === 'string') return data
  if (typeof data.detail === 'string') return data.detail
  if (Array.isArray(data.detail)) {
    return data.detail
      .map((item) => (typeof item === 'string' ? item : item?.msg || JSON.stringify(item)))
      .join(', ')
  }
  return data.message || fallback
}

export function parsePageRangeInput(text, maxPage = 100) {
  const result = new Set()
  const parts = String(text || '').split(',')
  for (const raw of parts) {
    const part = raw.trim()
    if (!part) continue
    if (part.includes('-')) {
      const [aStr, bStr] = part.split('-')
      const start = parseInt(aStr, 10)
      const end = parseInt(bStr, 10)
      if (!Number.isNaN(start) && !Number.isNaN(end)) {
        const lo = Math.max(1, Math.min(start, end))
        const hi = Math.min(maxPage, Math.max(start, end))
        for (let i = lo; i <= hi; i++) result.add(i)
      }
    } else {
      const num = parseInt(part, 10)
      if (!Number.isNaN(num) && num >= 1 && num <= maxPage) {
        result.add(num)
      }
    }
  }
  return Array.from(result).sort((a, b) => a - b)
}

export function statusBadgeMeta(status, paymentStatus) {
  if (
    status === 'awaiting_payment' &&
    (paymentStatus === 'slip_uploaded' || paymentStatus === 'verifying')
  ) {
    return { label: 'รอตรวจสลิป', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
  }
  if (status === 'awaiting_payment' && paymentStatus === 'rejected') {
    return { label: 'สลิปไม่ผ่าน', cls: 'bg-red-50 text-red-700 border-red-200' }
  }
  const map = {
    awaiting_payment: {
      label: 'รอชำระเงิน',
      cls: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    },
    paid: {
      label: 'เตรียมไฟล์พิมพ์',
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    },
    queued: {
      label: 'อยู่ในคิวพิมพ์',
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    },
    printing: {
      label: 'กำลังพิมพ์',
      cls: 'bg-neutral-900 text-white border-neutral-900',
    },
    completed: {
      label: 'เสร็จสมบูรณ์',
      cls: 'bg-emerald-100/80 text-emerald-900 border-emerald-300',
    },
    cancelled: {
      label: 'ยกเลิกแล้ว',
      cls: 'bg-neutral-100 text-neutral-500 border-neutral-200',
    },
    failed: {
      label: 'พิมพ์ขัดข้อง',
      cls: 'bg-red-50 text-red-700 border-red-200',
    },
  }
  return (
    map[status] || {
      label: status || '-',
      cls: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    }
  )
}

/* ==================== QR PNG & CSV EXPORTERS ==================== */
export async function exportQrCardPng({
  svgElement,
  headerTitle = 'THAI QR PAYMENT · PROMPTPAY',
  shopName = 'ระบบบริการพิมพ์เอกสาร',
  amountText = '',
  subLine1 = '',
  subLine2 = '',
  filename = 'PromptPay_QR.png',
}) {
  if (!svgElement) return
  const clone = svgElement.cloneNode(true)
  clone.setAttribute('width', '460')
  clone.setAttribute('height', '460')
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')

  const svgXml = new XMLSerializer().serializeToString(clone)
  const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgXml)}`

  const img = new Image()
  await new Promise((resolve, reject) => {
    img.onload = resolve
    img.onerror = reject
    img.src = svgUrl
  })

  const canvas = document.createElement('canvas')
  canvas.width = 720
  canvas.height = 940
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#f8f9f8'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#e5e7eb'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(40, 40, 640, 860, 28)
  ctx.fill()
  ctx.stroke()

  ctx.fillStyle = '#065f46'
  ctx.beginPath()
  ctx.roundRect(40, 40, 640, 96, [28, 28, 0, 0])
  ctx.fill()

  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 24px "IBM Plex Sans Thai", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(headerTitle, 360, 98)

  ctx.fillStyle = '#111827'
  ctx.font = 'bold 28px "IBM Plex Sans Thai", sans-serif'
  ctx.fillText(shopName, 360, 192)

  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#e5e7eb'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(110, 224, 500, 500, 20)
  ctx.fill()
  ctx.stroke()

  ctx.drawImage(img, 130, 244, 460, 460)

  if (amountText) {
    ctx.fillStyle = '#047857'
    ctx.font = 'bold 40px "IBM Plex Sans Thai", sans-serif'
    ctx.fillText(amountText, 360, 782)
  }
  if (subLine1) {
    ctx.fillStyle = '#4b5563'
    ctx.font = '500 20px "IBM Plex Sans Thai", sans-serif'
    ctx.fillText(subLine1, 360, 826)
  }
  if (subLine2) {
    ctx.fillStyle = '#9ca3af'
    ctx.font = '400 17px "IBM Plex Sans Thai", sans-serif'
    ctx.fillText(subLine2, 360, 862)
  }

  canvas.toBlob((blob) => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, 'image/png')
}

export function exportOrdersCsv(orders = []) {
  if (!Array.isArray(orders) || orders.length === 0) return
  const headers = [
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
  const rows = orders.map((o) => [
    o.id,
    `"${String(o.original_name || '').replace(/"/g, '""')}"`,
    o.status,
    o.payment_status || '',
    o.mono_pages,
    o.color_pages,
    o.copies,
    formatBaht(o.amount_satang),
    o.created_at || '',
  ])
  const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `printkiosk_orders_${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/* ==================== EXPORT ALIASES (รองรับทุกชื่อที่หน้าเว็บเรียกใช้) ==================== */
export const formatQueueWait = formatWaitTime
export const formatWait = formatWaitTime
export const parsePageRange = parsePageRangeInput
export const parsePageRanges = parsePageRangeInput
export const getStatusBadge = statusBadgeMeta
export const downloadQrCardPng = exportQrCardPng

export default {
  formatBaht,
  formatBytes,
  formatDateTime,
  formatWaitTime,
  formatCountdown,
  parseApiError,
  parsePageRangeInput,
  statusBadgeMeta,
  exportQrCardPng,
  exportOrdersCsv,
}
