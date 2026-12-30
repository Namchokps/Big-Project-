import NewYearFireworks from '../components/NewYearFireworks';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Image as ImageIcon,
  Layers,
  ListOrdered,
  Loader2,
  PauseCircle,
  Printer,
  QrCode,
  RefreshCw,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react'
import {
  exportQrCardPng,
  formatBaht,
  formatBytes,
  parseApiError,
  parsePageRangeInput,
} from '../utils/kioskHelpers'
import { PagePreviewModal, QueueDrawerModal } from '../components/KioskModals'

const ALL_ACCEPTED_FILES =
  '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.jpg,.jpeg,.png,.heic,.heif,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/jpeg,image/png,image/heic,image/heif'

const PICKER_PRESETS = {
  all: {
    startIn: 'downloads',
    types: [
      {
        description: 'Word, PowerPoint, Excel, PDF, JPG/JPEG',
        accept: {
          'application/pdf': ['.pdf'],
          'application/msword': ['.doc'],
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
          'application/vnd.ms-powerpoint': ['.ppt'],
          'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
          'application/vnd.ms-excel': ['.xls'],
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
          'image/jpeg': ['.jpg', '.jpeg', '.png', '.heic', '.heif'],
          'image/png': ['.png'],
          'image/heic': ['.heic', '.heif'],
          'image/heif': ['.heif', '.heic'],
        },
      },
    ],
  },
  office: {
    startIn: 'downloads',
    types: [
      {
        description: 'ไฟล์ Office (Word, PowerPoint, Excel)',
        accept: {
          'application/msword': ['.doc'],
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
          'application/vnd.ms-powerpoint': ['.ppt'],
          'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
          'application/vnd.ms-excel': ['.xls'],
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
        },
      },
    ],
  },
  pdf: {
    startIn: 'downloads',
    types: [
      {
        description: 'เอกสาร PDF (.pdf)',
        accept: {
          'application/pdf': ['.pdf'],
        },
      },
    ],
  },
  image: {
    startIn: 'downloads',
    types: [
      {
        description: 'รูปภาพ JPG, PNG, HEIC (.jpg, .jpeg, .png, .heic)',
        accept: {
          'image/jpeg': ['.jpg', '.jpeg', '.png', '.heic', '.heif'],
          'image/png': ['.png'],
          'image/heic': ['.heic', '.heif'],
          'image/heif': ['.heif', '.heic'],
        },
      },
    ],
  },
}

const QUICK_COPY_OPTIONS = [2, 5, 10, 20]
const PAYMENT_TIMEOUT_SEC = 600 // จับเวลาชำระเงิน 10 นาที (600 วินาที)

export default function UserPage() {
  const [step, setStep] = useState(1)
  const [publicCfg, setPublicCfg] = useState(null)
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false)
  const [lookupOrderId, setLookupOrderId] = useState('')
  const [lookupError, setLookupError] = useState('')
  const [toastMsg, setToastMsg] = useState('')

  const [token, setToken] = useState('')
  const [doc, setDoc] = useState(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [uploadError, setUploadError] = useState('')

  const mainFileInputRef = useRef(null)
  const officeFileInputRef = useRef(null)
  const pdfFileInputRef = useRef(null)
  const imageFileInputRef = useRef(null)

  const [selectedPages, setSelectedPages] = useState([])
  const [pageFilter, setPageFilter] = useState('all')
  const [rangeInput, setRangeInput] = useState('')
  const [colorMode, setColorMode] = useState('auto')
  const [copies, setCopies] = useState(1)
  const [copiesDraft, setCopiesDraft] = useState('1')
  const [quoteError, setQuoteError] = useState('')
  const [isCreatingOrder, setIsCreatingOrder] = useState(false)
  const [previewPageNo, setPreviewPageNo] = useState(null)

  const [order, setOrder] = useState(null)
  const [savedSession, setSavedSession] = useState(null)
  const [remainSec, setRemainSec] = useState(PAYMENT_TIMEOUT_SEC)
  const [isUploadingSlip, setIsUploadingSlip] = useState(false)
  const [slipError, setSlipError] = useState('')
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false)
  const qrSvgRef = useRef(null)
  const slipInputRef = useRef(null)

  const [slipFile, setSlipFile] = useState(null);
  const [slipPreviewUrl, setSlipPreviewUrl] = useState(null);
  const [previewSlipOpen, setPreviewSlipOpen] = useState(false);

  const handleSlipChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setSlipFile(file);
      setSlipPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleClearSlip = () => {
    setSlipFile(null);
    if (slipPreviewUrl) {
      URL.revokeObjectURL(slipPreviewUrl);
      setSlipPreviewUrl(null);
    }
  };

  const showToast = useCallback((msg) => {
    setToastMsg(msg)
    setTimeout(() => setToastMsg(''), 2800)
  }, [])

  const fetchPublicConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/public/config')
      if (res.ok) {
        const data = await res.json()
        setPublicCfg(data)
      }
    } catch (_) {}
  }, [])

  useEffect(() => {
    fetchPublicConfig()
    const id = setInterval(fetchPublicConfig, 2500)
    return () => clearInterval(id)
  }, [fetchPublicConfig])

  useEffect(() => {
    try {
      const raw = localStorage.getItem('printkiosk_last_order')
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.orderId && parsed?.token) setSavedSession(parsed)
      }
    } catch (_) {}
  }, [])

  useEffect(() => {
    function onKey(e) {
      if (previewPageNo === null || !doc) return
      if (e.key === 'Escape') setPreviewPageNo(null)
      if (e.key === 'ArrowLeft' && previewPageNo > 1) setPreviewPageNo((p) => p - 1)
      if (e.key === 'ArrowRight' && previewPageNo < doc.page_count) setPreviewPageNo((p) => p + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [previewPageNo, doc])

  const pricing = publicCfg?.pricing ||
    doc?.pricing || {
      price_mono_satang: 200,
      price_color_satang: 500,
      max_copies: 20,
      color_tolerance_percent: 2.0,
    }

  // ดึงเพดานจำนวนชุดสูงสุดตามค่าที่ตั้งไว้จริงในระบบ (ปรับเปลี่ยนจากหน้า Admin/Backend ได้ทันที)
  const rawMaxCopies = Number(publicCfg?.pricing?.max_copies ?? doc?.pricing?.max_copies ?? 20)
  const maxCopies =
    Number.isFinite(rawMaxCopies) && rawMaxCopies >= 1 ? Math.floor(rawMaxCopies) : 20

  // ล็อกค่าอัตโนมัติทันทีหากแอดมินปรับลดเพดานจำนวนชุดสูงสุดลง
  useEffect(() => {
    setCopies((prev) => {
      const clamped = Math.max(1, Math.min(maxCopies, prev))
      setCopiesDraft(String(clamped))
      return clamped
    })
  }, [maxCopies])

  function updateCopiesLocked(nextValue) {
    const clamped = Math.max(1, Math.min(maxCopies, Math.floor(Number(nextValue) || 1)))
    setCopies(clamped)
    setCopiesDraft(String(clamped))
    setQuoteError('')
  }

  function handleCopiesInputChange(e) {
    setQuoteError('')
    const digits = e.target.value.replace(/\D/g, '')
    if (digits === '') {
      setCopiesDraft('')
      setCopies(1)
      return
    }
    const parsed = parseInt(digits, 10)
    if (Number.isNaN(parsed) || parsed < 1) {
      setCopies(1)
      setCopiesDraft('1')
      return
    }
    if (parsed > maxCopies) {
      setCopies(maxCopies)
      setCopiesDraft(String(maxCopies))
      showToast(`จำกัดจำนวนชุดสูงสุดไม่เกิน ${maxCopies} ชุด`)
      return
    }
    setCopies(parsed)
    setCopiesDraft(String(parsed))
  }

  function handleCopiesInputBlur() {
    const parsed = parseInt(copiesDraft, 10)
    const clamped = Number.isNaN(parsed) ? 1 : Math.max(1, Math.min(maxCopies, parsed))
    setCopies(clamped)
    setCopiesDraft(String(clamped))
  }

  async function resumeSavedOrder(orderIdToLoad, tokToLoad = '') {
    setLookupError('')
    try {
      const url = tokToLoad
        ? `/api/orders/${encodeURIComponent(orderIdToLoad.trim())}?t=${encodeURIComponent(tokToLoad)}`
        : `/api/orders/${encodeURIComponent(orderIdToLoad.trim())}`
      const res = await fetch(url)
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(parseApiError(data, 'ไม่พบรหัสคำสั่งซื้อนี้ในระบบ'))
      if (tokToLoad) setToken(tokToLoad)
      setOrder(data)
      setQueueDrawerOpen(false)
      setStep(data.status === 'awaiting_payment' && tokToLoad ? 3 : 4)
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'ไม่พบรหัสคำสั่งซื้อ')
    }
  }

  const refreshOrderNow = useCallback(async () => {
    if (!order?.id) return
    setIsRefreshingStatus(true)
    try {
      const url = token
        ? `/api/orders/${order?.id}?t=${encodeURIComponent(token)}`
        : `/api/orders/${order?.id}`
      const [res] = await Promise.all([fetch(url), fetchPublicConfig()])
      if (res.ok) {
        const data = await res.json()
        setOrder(data)
      }
    } catch (_) {
    } finally {
      setTimeout(() => setIsRefreshingStatus(false), 350)
    }
  }, [order?.id, token, fetchPublicConfig])

  async function handleFileUpload(file) {
    if (!file || isUploading) return
    setUploadError('')

    if (file.size === 0) {
      setUploadError('ไฟล์ว่างเปล่า กรุณาเลือกไฟล์อื่น')
      return
    }
    if (file.size > 20 * 1024 * 1024) {
      setUploadError('ขนาดไฟล์เกินกำหนด (สูงสุด 20 MB)')
      return
    }

    const allowedExts = ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.jpg', '.jpeg', '.png', '.heic', '.heif']
    const lowerName = (file.name || '').toLowerCase()
    const isValidExt = allowedExts.some((ext) => lowerName.endsWith(ext))
    if (!isValidExt) {
      setUploadError('รองรับเฉพาะไฟล์ Word, PowerPoint, Excel, PDF และรูปภาพ JPG/JPEG เท่านั้น')
      return
    }

    setIsUploading(true)
    try {
      const chunkSize = 400 * 1024
      const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize))
      const uploadId = 'up_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10)
      let res
      for (let idx = 0; idx < totalChunks; idx++) {
        const slice = file.slice(idx * chunkSize, (idx + 1) * chunkSize)
        const buf = await slice.arrayBuffer()
        const bytes = new Uint8Array(buf)
        let bin = ''
        for (let i = 0; i < bytes.length; i += 8192) {
          bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
        }
        res = await fetch('/api/documents/chunk', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({
            upload_id: uploadId,
            index: idx,
            total: totalChunks,
            filename_b64: btoa(unescape(encodeURIComponent(file.name))),
            data: btoa(bin),
          }),
        })
        if (!res.ok) break
      }
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(parseApiError(data, 'อัปโหลดไฟล์ไม่สำเร็จ'))

      const docId = data.document_id
      const accessToken = data.access_token
      setToken(accessToken)

      let readyDoc = null
      for (let i = 0; i < 150; i++) {
        const docRes = await fetch(`/api/documents/${docId}`, {
          headers: { 'X-Access-Token': accessToken },
        })
        const docData = await docRes.json().catch(() => null)
        if (!docRes.ok) throw new Error(parseApiError(docData, 'อ่านข้อมูลเอกสารไม่สำเร็จ'))

        if (docData.status === 'ready') {
          readyDoc = docData
          break
        }
        if (docData.status === 'failed') {
          throw new Error(docData.error_message || 'ไม่สามารถแปลงหรืออ่านไฟล์นี้ได้')
        }
        await new Promise((r) => setTimeout(r, 400))
      }

      if (!readyDoc) throw new Error('ใช้เวลาประมวลผลไฟล์นานเกินกำหนด')

      setDoc(readyDoc)
      setSelectedPages(readyDoc.pages.map((p) => p.page_no))
      setPageFilter('all')
      setRangeInput('')
      setColorMode('auto')
      setCopies(1)
      setCopiesDraft('1')
      setQuoteError('')
      setStep(2)
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'เชื่อมต่อระบบหลังบ้านไม่สำเร็จ')
    } finally {
      setIsUploading(false)
      if (mainFileInputRef.current) mainFileInputRef.current.value = ''
      if (officeFileInputRef.current) officeFileInputRef.current.value = ''
      if (pdfFileInputRef.current) pdfFileInputRef.current.value = ''
      if (imageFileInputRef.current) imageFileInputRef.current.value = ''
    }
  }

  async function openCategoryPicker(presetKey, fallbackRef) {
    if (isUploading) return
    const preset = PICKER_PRESETS[presetKey]

    if (preset && typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function') {
      try {
        const freshPickerId = `pk_${presetKey}_${Date.now().toString(36)}`
        const [handle] = await window.showOpenFilePicker({
          id: freshPickerId,
          startIn: preset.startIn,
          excludeAcceptAllOption: true,
          multiple: false,
          types: preset.types,
        })
        if (handle) {
          const pickedFile = await handle.getFile()
          if (pickedFile) await handleFileUpload(pickedFile)
        }
        return
      } catch (err) {
        if (err && err.name === 'AbortError') return
      }
    }

    fallbackRef?.current?.click()
  }

  const filteredPages = useMemo(() => {
    if (!doc?.pages) return []
    if (pageFilter === 'color') return doc.pages.filter((p) => p.detected_type === 'color')
    if (pageFilter === 'mono') return doc.pages.filter((p) => p.detected_type !== 'color')
    return doc.pages
  }, [doc, pageFilter])

  const liveQuote = useMemo(() => {
    if (!doc?.pages) return null
    const sorted = [...selectedPages].sort((a, b) => a - b)
    if (sorted.length === 0) return { error: 'กรุณาเลือกอย่างน้อย 1 หน้า' }
    const safeCopies = Math.max(1, Math.min(maxCopies, copies))
    const pageMap = Object.fromEntries(doc.pages.map((p) => [p.page_no, p.detected_type]))
    let mono = 0
    let color = 0
    for (const pNo of sorted) {
      const detected = pageMap[pNo]
      const charged =
        detected === 'blank' || (colorMode === 'mono' && detected === 'color') ? 'mono' : detected
      if (charged === 'mono') mono++
      else if (charged === 'color') color++
    }
    const perCopySatang = mono * pricing.price_mono_satang + color * pricing.price_color_satang
    return {
      selectedCount: sorted.length,
      monoPages: mono,
      colorPages: color,
      perCopySatang,
      amountSatang: perCopySatang * safeCopies,
    }
  }, [doc, selectedPages, colorMode, copies, maxCopies, pricing])

  function togglePage(pageNo) {
    setQuoteError('')
    setSelectedPages((prev) =>
      prev.includes(pageNo) ? prev.filter((p) => p !== pageNo) : [...prev, pageNo]
    )
  }

  function applyRangeSelection(e) {
    e.preventDefault()
    if (!doc || !rangeInput.trim()) return
    const parsed = parsePageRangeInput(rangeInput, doc.page_count)
    if (parsed.length > 0) {
      setQuoteError('')
      setSelectedPages(parsed)
      showToast(`เลือก ${parsed.length} หน้าตามช่วงที่ระบุแล้ว`)
    }
  }

  async function handleCreateOrder() {
    if (!doc || !liveQuote || liveQuote.error || isCreatingOrder) return
    const safeCopies = Math.max(1, Math.min(maxCopies, Math.floor(Number(copies) || 1)))
    const safeColorMode = colorMode === 'mono' ? 'mono' : 'auto'
    setCopies(safeCopies)
    setCopiesDraft(String(safeCopies))
    setQuoteError('')
    setIsCreatingOrder(true)
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain', 'X-Access-Token': token },
        body: JSON.stringify({
          document_id: doc?.id,
          selected_pages: [...selectedPages].sort((a, b) => a - b),
          copies: safeCopies,
          color_mode: safeColorMode,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(parseApiError(data, 'สร้างรายการไม่สำเร็จ'))

      const deadlineMs = Date.now() + PAYMENT_TIMEOUT_SEC * 1000
      try {
        localStorage.setItem(`printkiosk_pay_exp_${data.id}`, String(deadlineMs))
      } catch (_) {}
      setRemainSec(PAYMENT_TIMEOUT_SEC)

      setOrder(data)
      setSlipError('')
      const sessionObj = { orderId: data.id, token }
      localStorage.setItem('printkiosk_last_order', JSON.stringify(sessionObj))
      setSavedSession(sessionObj)
      setStep(3)
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด')
    } finally {
      setIsCreatingOrder(false)
    }
  }

  useEffect(() => {
    if (step !== 3 || !order?.id) return

    const storageKey = `printkiosk_pay_exp_${order?.id}`
    const backendExpMs = order?.payment?.expires_at
      ? new Date(order.payment.expires_at).getTime()
      : NaN
    const createdExpMs = order?.created_at
      ? new Date(order.created_at).getTime() + PAYMENT_TIMEOUT_SEC * 1000
      : NaN

    let targetExpMs = NaN
    try {
      const saved = Number(localStorage.getItem(storageKey))
      if (Number.isFinite(saved) && saved > 0) {
        targetExpMs = saved
      }
    } catch (_) {}

    if (!Number.isFinite(targetExpMs)) {
      const candidates = [
        Date.now() + PAYMENT_TIMEOUT_SEC * 1000,
        backendExpMs,
        createdExpMs,
      ].filter((v) => Number.isFinite(v) && v > 0)
      targetExpMs = Math.min(...candidates)
      try {
        localStorage.setItem(storageKey, String(targetExpMs))
      } catch (_) {}
    } else if (Number.isFinite(backendExpMs)) {
      targetExpMs = Math.min(targetExpMs, backendExpMs)
    }

    function tick() {
      const left = Math.ceil((targetExpMs - Date.now()) / 1000)
      setRemainSec(Math.min(PAYMENT_TIMEOUT_SEC, Math.max(0, left)))
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [step, order?.id, order?.payment?.expires_at, order?.created_at])

  useEffect(() => {
    if ((step !== 3 && step !== 4) || !order?.id) return
    if (['completed', 'cancelled', 'failed', 'rejected'].includes(order.status)) return
    const id = setInterval(async () => {
      try {
        const url = token
          ? `/api/orders/${order?.id}?t=${encodeURIComponent(token)}`
          : `/api/orders/${order?.id}`
        const res = await fetch(url)
        if (res.ok) {
          const data = await res.json()
          setOrder(data)
          if (step === 3 && data.status !== 'awaiting_payment') {
            setStep(4)
          }
        }
      } catch (_) {}
    }, 1200)
    return () => clearInterval(id)
  }, [step, order?.id, order?.status, token])

  async function handleSlipSelected(file) {
    if (!file || !order || isUploadingSlip) return
    setSlipError('')
    setIsUploadingSlip(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch(`/api/orders/${order?.id}/slip`, {
        method: 'POST',
        headers: { 'X-Access-Token': token },
        body: fd,
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(parseApiError(data, 'อัปโหลดสลิปไม่สำเร็จ'))
      setOrder(data)
      fetchPublicConfig()
      setStep(4)
    } catch (err) {
      setSlipError(err instanceof Error ? err.message : 'อัปโหลดสลิปไม่สำเร็จ')
    } finally {
      setIsUploadingSlip(false)
      if (slipInputRef.current) slipInputRef.current.value = ''
    }
  }

    async function handleSaveQrImage() {
    if (!order || !qrSvgRef.current) return
    const ppNumber =
      order.payment?.promptpay_id || publicCfg?.promptpay_id || publicCfg?.promptpay_masked || ''
    const ppAccountName =
      order.payment?.promptpay_account_name ||
      publicCfg?.promptpay_account_name ||
      'นายนำโชค พันธุ์วิชัย'
    await exportQrCardPng({
      svgElement: qrSvgRef.current,
      headerTitle: 'THAI QR PAYMENT · PROMPTPAY',
      shopName: order.shop_name || publicCfg?.shop_name || 'ระบบบริการพิมพ์เอกสาร',
      amountText: `฿${formatBaht(order.amount_satang)} บาท`,
      subLine1: `ชื่อบัญชี: ${ppAccountName} (${ppNumber})`,
      subLine2: `รหัสออเดอร์: ${order?.id} (${order.page_plan.length} หน้า × ${order.copies} ชุด)`,
      filename: `QR_${order?.id}.png`,
    })
    showToast('บันทึกรูปภาพ QR Code ลงเครื่องแล้ว')
  }


  async function handleBackToEditDocument() {
    if (order && token) {
      try {
        await fetch(`/api/orders/${order?.id}/cancel`, {
          method: 'POST',
          headers: { 'X-Access-Token': token },
        })
      } catch (_) {}
    }
    setOrder(null)
    if (doc) setStep(2)
    else setStep(1)
  }

  function resetAll() {
    setPreviewPageNo(null)
    setDoc(null)
    setToken('')
    setOrder(null)
    setSelectedPages([])
    setRangeInput('')
    setCopies(1)
    setCopiesDraft('1')
    setColorMode('auto')
    setUploadError('')
    setQuoteError('')
    setSlipError('')
    setStep(1)
  }

  const previewPageObj = useMemo(() => {
    if (!doc || previewPageNo === null) return null
    return doc.pages.find((p) => p.page_no === previewPageNo) || null
  }, [doc, previewPageNo])

  const queueInfo = publicCfg?.queue || {
    active_total: 0,
    printing_count: 0,
    waiting_count: 0,
    estimated_wait_sec: 0,
    items: [],
  }
  const printerHasFault = Boolean(publicCfg?.printer?.fault) || publicCfg?.printer?.online === false
  const serviceOpen = publicCfg?.service_open !== false
  const countdownText = `${String(Math.floor(remainSec / 60)).padStart(2, '0')}:${String(
    remainSec % 60
  ).padStart(2, '0')}`

  const rawStatus = String(order?.status || '').toLowerCase()
  const isCompleted = rawStatus === 'completed'
  const isFailed = ['failed', 'cancelled', 'rejected', 'expired'].includes(rawStatus)
  const isPrinting = rawStatus === 'printing'
  const isQueued = ['paid', 'queued'].includes(rawStatus)
  const isWaitingSlipVerify = !isCompleted && !isFailed && !isPrinting && !isQueued

  const totalPagesPerCopy = order?.page_plan?.length || selectedPages.length || 1
  const totalCopies = order?.copies || copies || 1
  const totalSheets = totalPagesPerCopy * totalCopies
  const rawJobPct = Number(order?.print_job?.progress_pct) || 0

  const progressPct = isCompleted
    ? 100
    : isFailed
    ? 0
    : isPrinting
    ? Math.max(65, Math.min(96, rawJobPct || 75))
    : isQueued
    ? Math.max(40, rawJobPct || 45)
    : 20

  const myQueuePos = useMemo(() => {
    if (!order?.id || !Array.isArray(queueInfo?.items)) return null
    const idx = queueInfo.items.findIndex(
      (item) =>
        item.id === order?.id ||
        item.order_id === order?.id ||
        (order.short_id && item.short_id === order.short_id)
    )
    return idx >= 0 ? idx + 1 : null
  }, [order?.id, order?.short_id, queueInfo?.items])

  const estWaitLabel =
    queueInfo?.estimated_wait_sec > 0
      ? `ประมาณ ${Math.max(1, Math.ceil(queueInfo.estimated_wait_sec / 60))} นาที`
      : 'พร้อมส่งเข้าพิมพ์ทันที'

  const step4HasFault = printerHasFault || Boolean(order?.printer?.fault)

  return (
    <div className="min-h-screen bg-[#f4f7f5] text-neutral-900">
      <NewYearFireworks />
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#1e6541] text-white text-xs sm:text-sm font-medium px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-200" />
          <span>{toastMsg}</span>
        </div>
      )}

      {publicCfg?.announcement && (
        <div className="bg-[#1e6541] text-white text-xs sm:text-sm py-2 px-4 text-center font-medium">
          ประกาศ : {publicCfg.announcement}
        </div>
      )}

      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-3 sm:py-8">
        {/* ==================== HEADER ==================== */}
        <header className="bg-white border border-neutral-200/80 shadow-sm rounded-2xl px-3.5 sm:px-6 py-3.5 sm:py-4 mb-4 sm:mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`relative w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                printerHasFault
                  ? 'printer-fault-box border-amber-400'
                  : 'bg-[#eaf3ee] border-[#cde2d5] text-[#1e6541]'
              }`}
            >
              <span
                className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
                  printerHasFault ? 'printer-fault-led' : 'bg-[#1e6541]'
                }`}
              />
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-xl font-bold tracking-tight text-neutral-900">
                  {publicCfg?.shop_name || 'ระบบบริการพิมพ์เอกสารอัตโนมัติ'}
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${
                    !serviceOpen
                      ? 'bg-neutral-100 text-neutral-600 border-neutral-300'
                      : printerHasFault
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-[#eaf3ee] text-[#1e6541] border-[#cde2d5]'
                  }`}
                >
                  {!serviceOpen ? 'พักรับคิวชั่วคราว' : printerHasFault ? 'เครื่องพิมพ์แจ้งเตือน' : 'พร้อมบริการ'}
                </span>
              </div>
              <p className="text-xs text-neutral-500 mt-0.5">
                อัตราค่าบริการ: ขาวดำ {formatBaht(pricing.price_mono_satang)} บาท/หน้า · สี{' '}
                {formatBaht(pricing.price_color_satang)} บาท/หน้า
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setQueueDrawerOpen(true)}
            className="w-full sm:w-auto inline-flex items-center justify-between sm:justify-start gap-2 px-3.5 py-2 rounded-xl border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-xs sm:text-sm font-medium text-neutral-800 transition-colors"
          >
            <ListOrdered className="w-4 h-4 text-[#1e6541]" />
            <span>คิวตอนนี้</span>
            <span className="px-2 py-0.5 rounded-md bg-[#1e6541] text-white text-xs font-semibold tabular-nums">
              {queueInfo.active_total === 0 ? 'ไม่มี' : `${queueInfo.active_total} คิว`}
            </span>
          </button>
        </header>

        {/* แถบกู้คืนออเดอร์ล่าสุด */}
        {step === 1 && savedSession?.orderId && (
          <div className="mb-5 bg-white border border-neutral-200/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm shadow-sm">
            <div className="flex items-center gap-2 text-neutral-600">
              <Clock className="w-4 h-4 text-[#1e6541] shrink-0" />
              <span>
                มีรายการล่าสุดของคุณ: <strong className="text-neutral-900 font-mono">{savedSession.orderId}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => resumeSavedOrder(savedSession.orderId, savedSession.token)}
                className="px-3 py-1 rounded-lg bg-[#1e6541] hover:bg-[#164f32] text-white text-xs font-medium"
              >
                เปิดดูสถานะรายการเดิม
              </button>
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem('printkiosk_last_order')
                  setSavedSession(null)
                }}
                className="p-1 text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ==================== STEPPER ==================== */}
        <nav className="grid grid-cols-4 gap-1 sm:gap-2 mb-4 sm:mb-7 bg-white p-1.5 sm:p-2 rounded-2xl border border-neutral-200/80 shadow-sm">
          {[
            { n: 1, label: '1. อัปโหลดไฟล์', short: 'อัปโหลด', icon: FileUp },
            { n: 2, label: '2. เลือกหน้าและราคา', short: 'เลือกหน้า', icon: Layers },
            { n: 3, label: '3. สแกนชำระเงิน', short: 'ชำระเงิน', icon: QrCode },
            { n: 4, label: '4. รับเอกสาร', short: 'พิมพ์งาน', icon: Printer },
          ].map((s) => {
            const Icon = s.icon
            const active = step === s.n
            const done = step > s.n
            return (
              <div
                key={s.n}
                className={`flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1 sm:gap-2.5 px-1.5 sm:px-3.5 py-2 sm:py-3 rounded-xl text-xs sm:text-sm transition-all ${
                  active
                    ? 'bg-[#1e6541] text-white font-semibold shadow-sm'
                    : done
                    ? 'bg-[#eaf3ee] text-[#1e6541] font-semibold'
                    : 'text-neutral-500 font-medium'
                }`}
              >
                <span
                  className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-white/15 text-white'
                      : done
                      ? 'bg-[#1e6541] text-white'
                      : 'bg-neutral-100 text-neutral-500'
                  }`}
                >
                  {done ? <Check className="w-4 h-4 stroke-[2.5]" /> : <Icon className="w-4 h-4" />}
                </span>
                <span className="sm:hidden text-[10px] leading-tight text-center truncate w-full">{s.short}</span>
                <span className="hidden sm:inline truncate">{s.label}</span>
              </div>
            )
          })}
        </nav>

        {/* ==================== STEP 1: UPLOAD ==================== */}
        {step === 1 && (
          <section className="max-w-2xl mx-auto bg-white border border-neutral-200/90 rounded-3xl p-6 sm:p-10 shadow-sm">
            <div className="mb-6">
              <h2 className="text-xl sm:text-2xl font-bold text-neutral-900">อัปโหลดไฟล์เอกสารเพื่อสั่งพิมพ์</h2>
              <p className="text-xs sm:text-sm text-neutral-500 mt-1.5 leading-relaxed">
                เลือกอัปโหลดไฟล์ประเภทใดประเภทหนึ่งด้านล่าง ระบบจะสร้างภาพตัวอย่างและพาไปหน้าเลือกหน้าคำนวณราคาอัตโนมัติทันที
              </p>
            </div>

            <input
              ref={mainFileInputRef}
              type="file"
              accept={ALL_ACCEPTED_FILES}
              disabled={isUploading}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFileUpload(f)
              }}
              className="hidden"
            />
            <input
              ref={officeFileInputRef}
              type="file"
              accept=".doc,.docx,.ppt,.pptx,.xls,.xlsx"
              disabled={isUploading}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFileUpload(f)
              }}
              className="hidden"
            />
            <input
              ref={pdfFileInputRef}
              type="file"
              accept=".pdf"
              disabled={isUploading}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFileUpload(f)
              }}
              className="hidden"
            />
            <input
              ref={imageFileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.heic,.heif,image/jpeg,image/png,image/heic,image/heif"
              disabled={isUploading}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFileUpload(f)
              }}
              className="hidden"
            />

            {!serviceOpen ? (
              <div className="border border-neutral-200 rounded-2xl bg-neutral-50 p-10 text-center">
                {publicCfg?.paused_by_schedule ? (
                  <Clock className="w-11 h-11 text-neutral-400 mx-auto mb-2.5" />
                ) : (
                  <PauseCircle className="w-11 h-11 text-neutral-400 mx-auto mb-2.5" />
                )}
                <p className="font-semibold text-neutral-800">
                  {publicCfg?.paused_by_schedule
                    ? 'ขณะนี้อยู่นอกเวลาให้บริการอัตโนมัติ'
                    : publicCfg?.paused_by_paper
                    ? 'ขณะนี้กระดาษในถาดใกล้หมด พักรับคิวชั่วคราว'
                    : 'ขณะนี้พักรับคิวพิมพ์ชั่วคราว'}
                </p>
                <p className="text-xs text-neutral-500 mt-1">
                  {publicCfg?.paused_by_schedule
                    ? `เปิดรับคิวทุกวัน เวลา ${publicCfg.open_time} - ${publicCfg.close_time} น.`
                    : publicCfg?.announcement || 'กรุณาติดต่อผู้ดูแลระบบ หรือรอสักครู่แล้วทำรายการใหม่อีกครั้ง'}
                </p>
                {(publicCfg?.contact_phone || publicCfg?.contact_line) && (
                  <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-2 text-xs">
                    {publicCfg.contact_phone && (
                      <a
                        href={`tel:${publicCfg.contact_phone.replace(/[^0-9+]/g, '')}`}
                        className="px-3.5 py-1.5 rounded-xl bg-[#1e6541] text-white font-semibold hover:bg-[#164f32]"
                      >
                        โทรแจ้งแอดมิน : {publicCfg.contact_phone}
                      </a>
                    )}
                    {publicCfg.contact_line && (
                      <span className="px-3.5 py-1.5 rounded-xl bg-white border border-neutral-300 text-neutral-800 font-semibold">
                        Line : {publicCfg.contact_line}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (

              <>
                <div
                  onClick={() => openCategoryPicker('all', mainFileInputRef)}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setIsDragging(true)
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setIsDragging(false)
                    const f = e.dataTransfer?.files?.[0]
                    if (f) handleFileUpload(f)
                  }}
                  className={`relative border-2 border-dashed rounded-2xl px-6 py-11 text-center cursor-pointer transition-all ${
                    isDragging
                      ? 'border-[#1e6541] bg-[#eaf3ee]/70'
                      : 'border-neutral-300 hover:border-[#1e6541] bg-[#f9fbfa]'
                  }`}
                >
                  <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-[#e3f1e9] border border-[#c5dfd0] text-[#1e6541] flex items-center justify-center">
                    {isUploading ? <Loader2 className="w-7 h-7 animate-spin" /> : <FileUp className="w-7 h-7" />}
                  </div>

                                  <p className="text-base sm:text-lg font-bold text-neutral-900">
                    {isUploading
                      ? 'กำลังแปลงไฟล์และประมวลผลหน้าเอกสาร...'
                      : 'คลิกเพื่อเลือกไฟล์ หรือลากไฟล์มาวางที่นี่'}
                  </p>
                  <p className="text-xs sm:text-sm text-neutral-500 mt-1.5">
                    รองรับ Word, PowerPoint, Excel, PDF และรูปภาพ JPG/PNG/HEIC (สูงสุด 20 MB)
                  </p>

                  <div className="mt-5">
                    <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1e6541] hover:bg-[#164f32] text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors">
                      <FileText className="w-4 h-4" />
                      {isUploading ? 'กำลังเตรียมหน้าเอกสาร...' : 'เลือกไฟล์เอกสาร'}
                    </span>
                  </div>

                  {/* 💡 กล่องคำแนะนำมินิมอล (อยู่ใต้ปุ่มเลือกไฟล์เอกสาร ด้านในกรอบ) */}
                  <div className="mt-4 mx-auto max-w-lg rounded-xl border border-amber-200/70 bg-amber-50/50 p-3 text-center shadow-sm">
                    <p className="text-xs sm:text-sm text-amber-900 font-medium">
                      ✨ <span className="font-bold text-amber-950">แนะนำใช้ไฟล์ PDF :</span> เพื่อความแม่นยำของหน้ากระดาษตรงตามต้นฉบับ 100%
                    </p>
                    <p className="text-[11px] sm:text-xs text-red-600 font-medium mt-1">
                      ( หากใช้ไฟล์ Word / PowerPoint / Excel ระยะบรรทัดหรือการจัดหน้าอาจคลาดเคลื่อน )
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6">
                  {/* การ์ด 1. อัปโหลดไฟล์ Office */}
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => openCategoryPicker('office', officeFileInputRef)}
                    className="flex items-center gap-3 px-3.5 py-3 rounded-xl border border-neutral-200 bg-[#fbfcfb] hover:border-[#1e6541] hover:bg-[#eaf3ee]/50 text-left transition-all disabled:opacity-50 group"
                  >
                    <div className="w-9 h-9 rounded-lg bg-[#e3f1e9] text-[#1e6541] flex items-center justify-center shrink-0 group-hover:bg-[#1e6541] group-hover:text-white transition-colors">
                      <FileSpreadsheet className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-neutral-800 leading-snug">
                        1. อัปโหลดไฟล์ Office
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate">
                        Word, PowerPoint, Excel
                      </div>
                    </div>
                  </button>

                  {/* การ์ด 2. อัปโหลดไฟล์ PDF (ดีไซน์สีเหลืองเด่นชัด มินิมอลสะดุดตา) */}
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => openCategoryPicker('pdf', pdfFileInputRef)}
                    className="relative flex items-center gap-3 px-3.5 py-3 rounded-xl border-2 border-amber-400 bg-amber-50/20 hover:border-[#1e6541] hover:bg-[#eaf3ee]/50 text-left transition-all disabled:opacity-50 group"
                  >
                    {/* ป้ายแนะนำสีเหลืองเด่นสะดุดตามุมขวาบน */}
                    <span className="absolute -top-2.5 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400 border border-amber-500 text-amber-950 text-[10px] font-bold shadow-sm animate-pulse">
                      ⭐ แนะนำ
                    </span>

                    <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 group-hover:bg-[#1e6541] group-hover:text-white transition-colors">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-neutral-800 leading-snug">
                        2. อัปโหลดไฟล์ PDF
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate">
                        หน้าตรงต้นฉบับ 100%
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => openCategoryPicker('image', imageFileInputRef)}
                    className="flex items-center gap-3 px-3.5 py-3 rounded-xl border border-neutral-200 bg-[#fbfcfb] hover:border-[#1e6541] hover:bg-[#eaf3ee]/50 text-left transition-all disabled:opacity-50 group"
                  >
                    <div className="w-9 h-9 rounded-lg bg-[#e3f1e9] text-[#1e6541] flex items-center justify-center shrink-0 group-hover:bg-[#1e6541] group-hover:text-white transition-colors">
                      <ImageIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-neutral-800 leading-snug">
                        3. ไฟล์รูป JPG, JPEG
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate">
                        อัปโหลดรูปภาพเพื่อสั่งพิมพ์
                      </div>
                    </div>
                  </button>
                </div>
              </>
            )}

            {uploadError && (
              <div className="mt-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-medium flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{uploadError}</span>
              </div>
            )}
          </section>
        )}

        {/* ==================== STEP 2: SELECT PAGES & QUOTE ==================== */}
        {step === 2 && doc && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            <div className="lg:col-span-8 bg-white border border-neutral-200/90 rounded-2xl p-3.5 sm:p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-neutral-200">
                <div className="min-w-0">
                  <h2 className="font-bold text-sm sm:text-base text-neutral-900 truncate max-w-[200px] sm:max-w-md">{doc.original_name}</h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    ทั้งหมด {doc.page_count} หน้า ({formatBytes(doc.size_bytes)}) · เลือกพิมพ์{' '}
                    <strong className="text-[#1e6541]">{selectedPages.length} หน้า</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetAll}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 px-3 py-1.5 text-xs font-medium text-neutral-700"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  เปลี่ยนไฟล์
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
                <div className="inline-flex p-0.5 rounded-lg bg-neutral-100 border border-neutral-200">
                  {[
                    { k: 'all', label: `ทั้งหมด (${doc.page_count})` },
                    { k: 'color', label: `สี (${doc.summary?.color || 0})` },
                    { k: 'mono', label: `ขาวดำ (${(doc.summary?.mono || 0) + (doc.summary?.blank || 0)})` },
                  ].map((t) => (
                    <button
                      key={t.k}
                      type="button"
                      onClick={() => setPageFilter(t.k)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                        pageFilter === t.k ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-600'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setQuoteError('')
                      setSelectedPages(doc.pages.map((p) => p.page_no))
                    }}
                    className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-neutral-700 font-medium"
                  >
                    เลือกทั้งหมด
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuoteError('')
                      setSelectedPages([])
                    }}
                    className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-neutral-500 font-medium"
                  >
                    ล้างที่เลือก
                  </button>
                </div>
              </div>

              <form onSubmit={applyRangeSelection} className="flex items-center gap-2 mb-4">
                <input
                  type="text"
                  value={rangeInput}
                  onChange={(e) => setRangeInput(e.target.value)}
                  placeholder="พิมพ์ช่วงหน้าที่ต้องการ เช่น 1-3, 5, 8-10"
                  className="flex-1 h-9 px-3 rounded-lg border border-neutral-200 bg-neutral-50 focus:bg-white text-xs focus:outline-none focus:border-[#1e6541]"
                />
                <button
                  type="submit"
                  className="h-9 px-3.5 rounded-lg bg-[#1e6541] hover:bg-[#164f32] text-white text-xs font-medium shrink-0"
                >
                  ใช้ช่วงหน้า
                </button>
              </form>

              <div className="minimal-scroll grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3.5 max-h-[380px] sm:max-h-[540px] overflow-y-auto pr-1">
                {filteredPages.map((p) => {
                  const isSelected = selectedPages.includes(p.page_no)
                  const effectiveColor = colorMode === 'auto' && p.detected_type === 'color'
                  const pageSatang = effectiveColor ? pricing.price_color_satang : pricing.price_mono_satang
                  const imgUrl = `/api/documents/${doc?.id}/pages/${p.page_no}/preview?t=${encodeURIComponent(token)}`
                  return (
                    <div
                      key={p.page_no}
                      onClick={() => togglePage(p.page_no)}
                      className={`group relative rounded-xl border p-2.5 cursor-pointer select-none transition-all ${
                        isSelected
                          ? 'border-[#1e6541] bg-[#eaf3ee]/40'
                          : 'border-neutral-200 bg-neutral-50/60 opacity-55 hover:opacity-90'
                      }`}
                    >
                      <div
                        className={`absolute top-4 left-4 z-10 w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'bg-[#1e6541] border-[#1e6541] text-white'
                            : 'bg-white border-neutral-300 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                      </div>

                      <div
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation()
                          setPreviewPageNo(p.page_no)
                        }}
                        className="relative w-full aspect-[1/1.414] bg-white border border-neutral-200 rounded-lg overflow-hidden mb-2 cursor-zoom-in"
                      >
                        <span className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-md bg-neutral-900/60 hover:bg-neutral-900 text-white flex items-center justify-center">
                          <ZoomIn className="w-3.5 h-3.5" />
                        </span>
                        <img
                          src={imgUrl}
                          alt={`หน้าที่ ${p.page_no}`}
                          className={`w-full h-full object-contain bg-white ${
                            colorMode === 'mono' ? 'grayscale' : ''
                          }`}
                        />
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-neutral-900">หน้า {p.page_no}</span>
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                            p.detected_type === 'color'
                              ? 'bg-[#eaf3ee] text-[#1e6541]'
                              : 'bg-neutral-100 text-neutral-600'
                          }`}
                        >
                          {p.detected_type === 'color' ? 'สี' : p.detected_type === 'blank' ? 'ว่าง' : 'ขาวดำ'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-neutral-500 mt-1">
                        <span>สี {(p.color_ratio * 100).toFixed(1)}%</span>
                        <span className="font-semibold text-neutral-800">{formatBaht(pageSatang)} ฿</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <aside className="lg:col-span-4 lg:sticky lg:top-6 bg-white border border-neutral-200/90 rounded-2xl p-4 sm:p-5 shadow-sm">
              <h2 className="text-base font-bold text-neutral-900 mb-4">ตั้งค่าการพิมพ์</h2>

              <div className="mb-4">
                <span className="block text-xs font-semibold text-neutral-600 mb-2">โหมดสี</span>
                <div className="space-y-2">
                  <label
                    className={`flex items-start gap-2.5 p-3 border rounded-xl cursor-pointer transition-colors ${
                      colorMode === 'auto' ? 'border-[#1e6541] bg-[#eaf3ee]/40' : 'border-neutral-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="color_mode"
                      checked={colorMode === 'auto'}
                      onChange={() => {
                        setQuoteError('')
                        setColorMode('auto')
                      }}
                      className="mt-0.5 accent-[#1e6541]"
                    />
                    <div>
                      <span className="block text-sm font-semibold text-neutral-900">สีอัตโนมัติตามจริง (Auto)</span>
                      <span className="block text-xs text-neutral-500 mt-0.5">
                        (เผื่อสีคาดเคลื่อน 2%) หน้าสีคิด {formatBaht(pricing.price_color_satang)} บาท · หน้าขาวดำคิด{' '}
                        {formatBaht(pricing.price_mono_satang)} บาท
                      </span>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 border rounded-xl cursor-pointer transition-colors ${
                      colorMode === 'mono' ? 'border-[#1e6541] bg-[#eaf3ee]/40' : 'border-neutral-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="color_mode"
                      checked={colorMode === 'mono'}
                      onChange={() => {
                        setQuoteError('')
                        setColorMode('mono')
                      }}
                      className="mt-0.5 accent-[#1e6541]"
                    />
                    <div>
                      <span className="block text-sm font-semibold text-neutral-900">ขาวดำทั้งหมด (Monochrome)</span>
                      <span className="block text-xs text-neutral-500 mt-0.5">
                        แปลงภาพทุกหน้าเป็นขาวดำ
                        <br />
                        คิดหน้าละ {formatBaht(pricing.price_mono_satang)} บาท
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="mb-5">
                <div className="flex justify-between items-center mb-2">
                  <label htmlFor="copies-in" className="text-xs font-semibold text-neutral-600">
                    จำนวนชุด
                  </label>
                  <span className="text-[11px] text-neutral-400 tabular-nums">
                    สูงสุด {maxCopies} ชุด
                  </span>
                </div>
                <div className="flex items-center gap-2 mb-2.5">
                  <button
                    type="button"
                    disabled={copies <= 1}
                    onClick={() => updateCopiesLocked(copies - 1)}
                    className="w-10 h-10 rounded-lg border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 disabled:opacity-40 font-semibold"
                  >
                    −
                  </button>
                  <input
                    id="copies-in"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={copiesDraft}
                    onFocus={(e) => e.target.select()}
                    onWheel={(e) => e.currentTarget.blur()}
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E', '.'].includes(e.key)) {
                        e.preventDefault()
                      }
                      if (e.key === 'ArrowUp') {
                        e.preventDefault()
                        updateCopiesLocked(copies + 1)
                      }
                      if (e.key === 'ArrowDown') {
                        e.preventDefault()
                        updateCopiesLocked(copies - 1)
                      }
                    }}
                    onChange={handleCopiesInputChange}
                    onBlur={handleCopiesInputBlur}
                    className="flex-1 h-10 text-center font-semibold border border-neutral-300 rounded-lg tabular-nums focus:outline-none focus:border-[#1e6541]"
                  />
                  <button
                    type="button"
                    disabled={copies >= maxCopies}
                    onClick={() => updateCopiesLocked(copies + 1)}
                    className="w-10 h-10 rounded-lg border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 disabled:opacity-40 font-semibold"
                  >
                    +
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {QUICK_COPY_OPTIONS.map((n) => {
                    const overMax = n > maxCopies
                    return (
                      <button
                        key={n}
                        type="button"
                        disabled={overMax}
                        onClick={() => updateCopiesLocked(n)}
                        className={`h-8 rounded-lg border text-xs font-semibold tabular-nums transition-colors ${
                          overMax
                            ? 'border-neutral-200 bg-neutral-100 text-neutral-400 cursor-not-allowed opacity-60'
                            : copies === n
                            ? 'border-[#1e6541] bg-[#1e6541] text-white shadow-sm'
                            : 'border-neutral-200 bg-[#fbfcfb] hover:border-[#1e6541] hover:bg-[#eaf3ee]/50 text-neutral-700'
                        }`}
                      >
                        {n} ชุด
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4 mb-4 text-xs sm:text-sm space-y-2">
                <div className="flex justify-between text-neutral-600">
                  <span>จำนวนหน้าที่เลือก</span>
                  <span className="font-medium text-neutral-900 tabular-nums">{selectedPages.length} หน้า</span>
                </div>
                <div className="flex justify-between text-neutral-600">
                  <span>
                    ขาวดำ ({liveQuote?.monoPages || 0} × {formatBaht(pricing.price_mono_satang)} ฿)
                  </span>
                  <span className="font-medium text-neutral-900 tabular-nums">
                    {formatBaht((liveQuote?.monoPages || 0) * pricing.price_mono_satang)} ฿
                  </span>
                </div>
                <div className="flex justify-between text-neutral-600">
                  <span>
                    สี ({liveQuote?.colorPages || 0} × {formatBaht(pricing.price_color_satang)} ฿)
                  </span>
                  <span className="font-medium text-neutral-900 tabular-nums">
                    {formatBaht((liveQuote?.colorPages || 0) * pricing.price_color_satang)} ฿
                  </span>
                </div>
                <div className="flex justify-between text-neutral-600">
                  <span>จำนวนชุดที่พิมพ์</span>
                  <span className="font-semibold text-[#1e6541] tabular-nums">× {copies} ชุด</span>
                </div>
                <div className="flex justify-between text-neutral-600">
                  <span>รวมแผ่นกระดาษทั้งหมด</span>
                  <span className="font-medium text-neutral-900 tabular-nums">
                    {selectedPages.length * copies} แผ่น
                  </span>
                </div>
                <div className="pt-2.5 mt-2 border-t border-neutral-200 flex justify-between items-baseline">
                  <span className="font-bold text-neutral-900 text-sm">ยอดชำระสุทธิ</span>
                  <span className="text-2xl font-bold text-[#1e6541] tabular-nums">
                    {formatBaht(liveQuote?.amountSatang || 0)} ฿
                  </span>
                </div>
              </div>

              {(liveQuote?.error || quoteError) && (
                <div className="mb-3 px-3 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                  {liveQuote?.error || quoteError}
                </div>
              )}

              <button
                type="button"
                disabled={Boolean(liveQuote?.error) || isCreatingOrder}
                onClick={handleCreateOrder}
                className="w-full h-11 rounded-xl bg-[#1e6541] hover:bg-[#164f32] disabled:opacity-45 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                {isCreatingOrder ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
                ไปหน้าชำระเงิน
              </button>
            </aside>
          </section>
        )}

              {/* ==================== STEP 3: PAYMENT ==================== */}
        {step === 3 && order && (
          <section className="max-w-md mx-auto bg-white border border-neutral-200/90 rounded-2xl p-6 sm:p-7 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-4">
              <span className="text-xs font-medium text-neutral-500 font-mono">{order?.id}</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full tabular-nums">
                <Clock className="w-3.5 h-3.5" />
                {countdownText}
              </span>
            </div>

            <div className="text-center mb-5">
              <h2 className="text-lg font-bold text-neutral-900">สแกน QR เพื่อชำระเงิน</h2>
              <div className="mt-1 flex items-center justify-center">
                <span className="text-3xl font-bold text-[#1e6541] tabular-nums">
                  {formatBaht(order.amount_satang)} บาท
                </span>
              </div>
            </div>

            <div className="border border-neutral-200 rounded-2xl overflow-hidden bg-white mb-4">
              <div className="bg-[#1e6541] text-white py-2 px-4 text-center text-xs font-semibold tracking-wider">
                THAI QR PAYMENT · PROMPTPAY
              </div>
              <div className="p-5 flex flex-col items-center">
                <div className="p-3 bg-white rounded-xl border border-neutral-200">
                  <QRCodeSVG ref={qrSvgRef} value={order.payment?.qr_payload || ''} size={196} level="M" />
                </div>
                <div className="mt-3 text-center space-y-0.5">
                  <p className="text-sm font-semibold text-neutral-900">
                    ชื่อบัญชี :{' '}
                    {order.payment?.promptpay_account_name ||
                      publicCfg?.promptpay_account_name ||
                      'นายนำโชค พันธุ์วิชัย'}
                  </p>
                  <p className="text-xs text-neutral-600 font-medium">
                    พร้อมเพย์{' '}
                    {order.payment?.promptpay_id ||
                      publicCfg?.promptpay_id ||
                      publicCfg?.promptpay_masked ||
                      ''}{' '}
                    ({order.page_plan.length} หน้า × {order.copies} ชุด)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveQrImage}
                  className="mt-3 w-full h-10 rounded-xl border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4 text-[#1e6541]" />
                  บันทึกรูปภาพ QR Code
                </button>
              </div>
            </div>

            {/* กล่องอัปโหลดและพรีวิวสลิปโอนเงิน */}
            <div className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
              <div className="text-xs sm:text-sm font-bold text-neutral-800 mb-2">
                แนบรูปสลิปการโอนเงินเพื่อส่งเข้าคิวพิมพ์
              </div>

              {!slipPreviewUrl ? (
                /* กรณีที่ยังไม่ได้แนบสลิป: แสดงปุ่มเลือกรูป */
                <label
                  className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-neutral-300 bg-[#fcfdfc] hover:bg-[#eaf3ee]/40 hover:border-[#1e6541] p-6 text-center cursor-pointer transition-all ${
                    remainSec <= 0 ? 'opacity-50 cursor-not-allowed bg-neutral-50' : ''
                  }`}
                >
                  <input
                    ref={slipInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic"
                    disabled={remainSec <= 0 || isUploadingSlip}
                    onChange={handleSlipChange}
                    className="hidden"
                  />
                  <div className="w-10 h-10 rounded-full bg-[#e3f1e9] text-[#1e6541] flex items-center justify-center">
                    {isUploadingSlip ? <Loader2 className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-neutral-700">
                    {isUploadingSlip ? 'กำลังประมวลผลรูปภาพ...' : 'แตะเพื่อแนบรูปภาพสลิปโอนเงิน'}
                  </div>
                  <div className="text-[11px] text-neutral-400">
                    รองรับไฟล์ JPG, PNG, WEBP หรือ HEIC จากมือถือ
                  </div>
                </label>
              ) : (
                /* กรณีที่แนบสลิปแล้ว: แสดงภาพตัวอย่าง พร้อมปุ่มยืนยันและเปลี่ยนรูป */
                <div className="space-y-3">
                                     {/* ตัวอย่างรูปสลิปโอนเงิน (คลิกที่รูปเพื่อขยายดูเต็มจอได้) */}
                    <div 
                      onClick={() => setPreviewSlipOpen(true)}
                      className="relative rounded-xl overflow-hidden border border-neutral-200 bg-neutral-50 flex items-center justify-center p-2 max-h-72 cursor-zoom-in group transition-all hover:border-[#1e6541]"
                    >
                      <span className="absolute top-2 right-2 z-10 w-8 h-8 rounded-lg bg-neutral-950/60 hover:bg-neutral-950 text-white flex items-center justify-center shadow-sm opacity-80 group-hover:opacity-100 transition-opacity">
                        <ZoomIn className="w-4 h-4" />
                      </span>
                      <img
                        src={slipPreviewUrl}
                        alt="ตัวอย่างสลิปโอนเงิน"
                        className="max-h-64 object-contain rounded-lg shadow-sm"
                      />
                    </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs text-neutral-600 truncate">
                      <span className="font-medium text-emerald-700">✓ เลือกรูปภาพแล้ว:</span> {slipFile?.name}
                    </div>
                    <button
                      type="button"
                      onClick={handleClearSlip}
                      disabled={isUploadingSlip}
                      className="text-xs font-semibold text-red-600 hover:text-red-700 underline shrink-0"
                    >
                      เปลี่ยนรูปภาพ
                    </button>
                  </div>

                  {/* ปุ่มส่งสลิปโอนเงินอย่างเป็นทางการเพื่อเข้าคิวพิมพ์ */}
                  <button
                    type="button"
                    disabled={isUploadingSlip}
                    onClick={() => handleSlipSelected(slipFile)}
                    className="w-full h-11 rounded-xl bg-[#1e6541] hover:bg-[#164f32] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
                  >
                    {isUploadingSlip ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    <span>ยืนยันสลิปและส่งพิมพ์งาน</span>
                  </button>
                </div>
              )}
            </div>

            {slipError && (
              <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                {slipError}
              </div>
            )}

            <button
              type="button"
              onClick={handleBackToEditDocument}
              className="w-full h-10 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-neutral-600 text-xs sm:text-sm font-medium"
            >
              กลับไปแก้ไขหน้าเอกสาร
            </button>
          </section>
        )}


        {/* ==================== STEP 4: PRINT STATUS ==================== */}
        {step === 4 && order && (
          <section className="max-w-2xl mx-auto bg-white border border-neutral-200/90 rounded-3xl p-6 sm:p-8 shadow-sm">
            {/* แถบบนสุด: รหัสออเดอร์ + สถานะอัปเดตเรียลไทม์ */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-6 border-b border-neutral-100">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-neutral-100 text-xs">
                  <span className="text-neutral-500">รหัสออเดอร์:</span>
                  <strong className="font-mono text-neutral-900">{order.short_id || order?.id}</strong>
                </div>
                {(order.document_name || doc?.original_name) && (
                  <span className="text-xs text-neutral-500 truncate max-w-[200px] sm:max-w-[260px]">
                    · {order.document_name || doc?.original_name}
                  </span>
                )}
              </div>

              {!isCompleted && !isFailed ? (
                <button
                  type="button"
                  onClick={refreshOrderNow}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1e6541] bg-[#eaf3ee] hover:bg-[#dcebe2] px-3 py-1 rounded-full transition-colors"
                >
                  {isRefreshingStatus ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <span className="w-2 h-2 rounded-full bg-[#1e6541] animate-ping" />
                  )}
                  <span>อัปเดตสถานะอัตโนมัติ</span>
                </button>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${
                    isCompleted
                      ? 'bg-[#eaf3ee] text-[#1e6541]'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  {isCompleted ? 'ดำเนินการเสร็จสิ้น' : 'รายการไม่สำเร็จ'}
                </span>
              )}
            </div>

            {/* ไอคอนหลักพร้อมไฟแจ้งเตือนเครื่องพิมพ์และข้อความสถานะ */}
            <div className="text-center pb-6">
              <div
                className={`relative w-20 h-20 rounded-2xl mx-auto mb-4 border flex items-center justify-center transition-all ${
                  isCompleted
                    ? 'bg-[#eaf3ee] border-[#cde2d5] text-[#1e6541]'
                    : step4HasFault || isFailed
                    ? 'printer-fault-box border-amber-400 text-red-600'
                    : isPrinting
                    ? 'bg-[#eaf3ee] border-[#1e6541] text-[#1e6541]'
                    : 'bg-neutral-50 border-neutral-200 text-[#1e6541]'
                }`}
              >
                <span
                  className={`absolute top-2 right-2 w-2.5 h-2.5 rounded-full ${
                    step4HasFault || isFailed ? 'printer-fault-led' : 'bg-[#1e6541]'
                  }`}
                />
                {isCompleted ? (
                  <CheckCircle2 className="w-10 h-10 text-[#1e6541]" />
                ) : isFailed ? (
                  <AlertTriangle className="w-9 h-9 text-red-600" />
                ) : isPrinting ? (
                  <Loader2 className="w-9 h-9 text-[#1e6541] animate-spin" />
                ) : (
                  <Printer className="w-9 h-9 text-[#1e6541]" />
                )}
              </div>

              <h2 className="text-xl sm:text-2xl font-bold text-neutral-900">
                {isCompleted
                  ? 'พิมพ์เอกสารเสร็จสมบูรณ์แล้ว!'
                  : isFailed
                  ? 'รายการสั่งพิมพ์ขัดข้องหรือถูกยกเลิก'
                  : isPrinting
                  ? 'เครื่องพิมพ์กำลังพิมพ์เอกสารของคุณ...'
                  : isWaitingSlipVerify
                  ? 'ส่งสลิปแล้ว · กำลังตรวจสอบยอดโอนเงิน'
                  : 'อนุมัติยอดเงินแล้ว · อยู่ในคิวสั่งพิมพ์'}
              </h2>

              <p className="text-xs sm:text-sm text-neutral-500 mt-1.5 max-w-md mx-auto leading-relaxed">
                {isCompleted
                  ? `พิมพ์ครบทั้งหมด ${totalSheets} แผ่นเรียบร้อยแล้ว กรุณารับเอกสารที่ถาดออกกระดาษ`
                  : isFailed
                  ? order.error_message || 'สลิปไม่ผ่านการตรวจสอบ หรือเครื่องพิมพ์เกิดข้อผิดพลาด กรุณาติดต่อผู้ดูแลระบบ'
                  : isPrinting
                  ? 'กรุณารอสักครู่และอย่าเพิ่งดึงกระดาษออกจนกว่าเครื่องจะพิมพ์ครบทุกแผ่น'
                  : isWaitingSlipVerify
                  ? 'ระบบกำลังตรวจสอบสลิปโอนเงินของคุณ เมื่อยืนยันแล้วจะส่งเข้าคิวพิมพ์อัตโนมัติทันที'
                  : myQueuePos
                  ? `คุณอยู่คิวลำดับที่ ${myQueuePos} ของระบบ · เวลารอ${estWaitLabel}`
                  : `กำลังจัดส่งไฟล์เข้าเครื่องพิมพ์ · ${estWaitLabel}`}
              </p>

              {/* ป้ายบอกลำดับคิวเด่นชัดกรณีรอคิวหรือกำลังพิมพ์ */}
              {!isCompleted && !isFailed && (
                <div className="mt-3.5 inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#f4f7f5] border border-neutral-200 text-xs">
                  <span className="font-semibold text-neutral-700">
                    {isPrinting
                      ? 'สถานะคิว: ถึงคิวพิมพ์ของคุณแล้ว'
                      : myQueuePos
                      ? `ลำดับคิวของคุณ: คิวที่ ${myQueuePos}`
                      : `คิวรวมในระบบ: ${queueInfo.active_total === 0 ? 'ไม่มีคิวก่อนหน้า' : `${queueInfo.active_total} คิว`}`}
                  </span>
                  <span className="text-neutral-300">|</span>
                  <span className="text-[#1e6541] font-semibold">{estWaitLabel}</span>
                </div>
              )}
            </div>

            {/* ไทม์ไลน์ติดตามสถานะ 4 ขั้นตอน */}
            <div className="relative py-5 border-y border-neutral-100 mb-5">
              <div className="grid grid-cols-4 gap-2 relative z-10 text-center">
                {[
                  {
                    label: '1. ตรวจสลิป',
                    sub: isQueued || isPrinting || isCompleted ? 'ยืนยันแล้ว' : 'กำลังตรวจ',
                    done: isQueued || isPrinting || isCompleted,
                    active: isWaitingSlipVerify,
                  },
                  {
                    label: '2. รอคิวพิมพ์',
                    sub: isPrinting || isCompleted ? 'ผ่านคิวแล้ว' : myQueuePos ? `คิวที่ ${myQueuePos}` : 'จัดลำดับคิว',
                    done: isPrinting || isCompleted,
                    active: isQueued,
                  },
                  {
                    label: '3. กำลังพิมพ์',
                    sub: isCompleted ? 'พิมพ์ครบแล้ว' : isPrinting ? 'กำลังทำงาน' : `${totalSheets} แผ่น`,
                    done: isCompleted,
                    active: isPrinting,
                  },
                  {
                    label: '4. รับเอกสาร',
                    sub: isCompleted ? 'รับที่ถาดพิมพ์' : 'รอพิมพ์เสร็จ',
                    done: isCompleted,
                    active: false,
                  },
                ].map((st, idx) => (
                  <div key={idx} className="flex flex-col items-center px-1">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold mb-1.5 transition-all ${
                        st.done
                          ? 'bg-[#1e6541] text-white shadow-sm'
                          : st.active
                          ? 'bg-[#eaf3ee] text-[#1e6541] border-2 border-[#1e6541] ring-4 ring-[#eaf3ee]/70'
                          : 'bg-neutral-100 text-neutral-400 border border-neutral-200'
                      }`}
                    >
                      {st.done ? (
                        <Check className="w-4 h-4 stroke-[2.8]" />
                      ) : st.active ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        idx + 1
                      )}
                    </div>
                    <span
                      className={`text-[11px] sm:text-xs leading-tight ${
                        st.active
                          ? 'font-bold text-[#1e6541]'
                          : st.done
                          ? 'font-semibold text-neutral-800'
                          : 'text-neutral-400'
                      }`}
                    >
                      {st.label}
                    </span>
                    <span className="text-[10px] text-neutral-400 mt-0.5 hidden sm:block">{st.sub}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* แถบความคืบหน้า (Progress Bar) */}
            <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-4 mb-5">
              <div className="flex justify-between items-center text-xs font-medium text-neutral-600 mb-2">
                <span>
                  {isCompleted
                    ? 'พิมพ์เอกสารครบทุกแผ่นเรียบร้อยแล้ว'
                    : isFailed
                    ? 'หยุดการทำงานเนื่องจากพบข้อผิดพลาด'
                    : isPrinting
                    ? `กำลังส่งข้อมูลพิมพ์ออกกระดาษ (${totalSheets} แผ่น)...`
                    : isWaitingSlipVerify
                    ? 'กำลังรอผลการตรวจสอบสลิปโอนเงิน...'
                    : 'ยืนยันยอดเงินแล้ว กำลังรอเรียกคิวเข้าเครื่องพิมพ์...'}
                </span>
                <span className="tabular-nums font-bold text-[#1e6541]">{progressPct}%</span>
              </div>
              <div className="h-2.5 bg-neutral-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    isFailed ? 'bg-red-500' : 'bg-[#1e6541]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* ตารางสรุปรายละเอียดงานพิมพ์ */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-5 text-xs">
              <div className="p-3 rounded-xl bg-[#f9fbfa] border border-neutral-200/80">
                <span className="text-neutral-500 block text-[11px]">โหมดสี</span>
                <strong className="text-neutral-900 font-semibold mt-0.5 block">
                  {order.color_mode === 'mono' ? 'ขาวดำทั้งหมด' : 'สีอัตโนมัติ'}
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-[#f9fbfa] border border-neutral-200/80">
                <span className="text-neutral-500 block text-[11px]">จำนวนหน้าต่อชุด</span>
                <strong className="text-neutral-900 font-semibold mt-0.5 block tabular-nums">
                  {totalPagesPerCopy} หน้า
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-[#f9fbfa] border border-neutral-200/80">
                <span className="text-neutral-500 block text-[11px]">จำนวนชุด / แผ่นรวม</span>
                <strong className="text-neutral-900 font-semibold mt-0.5 block tabular-nums">
                  {totalCopies} ชุด ({totalSheets} แผ่น)
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-[#f9fbfa] border border-neutral-200/80">
                <span className="text-neutral-500 block text-[11px]">ยอดชำระสุทธิ</span>
                <strong className="text-[#1e6541] font-bold mt-0.5 block tabular-nums">
                  {formatBaht(order.amount_satang || 0)} บาท
                </strong>
              </div>
            </div>

            {/* กล่องแจ้งเตือนกรณีเครื่องพิมพ์ขัดข้อง */}
            {step4HasFault && !isCompleted && (
              <div className="mb-5 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong>แจ้งเตือนสถานะเครื่องพิมพ์:</strong> ขณะนี้เครื่องพิมพ์อาจกระดาษหมด กระดาษติด หรือออฟไลน์ชั่วคราว ระบบได้ล็อกคิวงานพิมพ์ของคุณไว้แล้ว และจะพิมพ์ต่อให้อัตโนมัติทันทีที่เครื่องพร้อม
                </div>
              </div>
            )}

            {/* ปุ่มควบคุมด้านล่าง */}
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={resetAll}
                className="px-7 py-2.5 rounded-xl bg-[#1e6541] hover:bg-[#164f32] text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
              >
                สั่งพิมพ์ไฟล์ใหม่
              </button>
            </div>
          </section>
        )}
      </div>

      {(publicCfg?.contact_phone ||
        publicCfg?.contact_line ||
        publicCfg?.paper_remaining !== undefined ||
        publicCfg?.auto_schedule_enabled) && (
        <footer className="max-w-5xl mx-auto px-4 sm:px-6 pb-8">
          <div className="pt-4 border-t border-neutral-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
            <div className="flex flex-wrap items-center gap-3">
              {publicCfg?.paper_remaining !== undefined && (
                <span>
                  กระดาษ A4 พร้อมพิมพ์:{' '}
                  <strong className="text-neutral-800 tabular-nums">{publicCfg.paper_remaining} แผ่น</strong>
                </span>
              )}
              {publicCfg?.auto_schedule_enabled && (
                <span>
                  เวลาทำการ:{' '}
                  <strong className="text-neutral-800 tabular-nums">
                    {publicCfg.open_time} - {publicCfg.close_time} น.
                  </strong>
                </span>
              )}
            </div>
            {(publicCfg?.contact_phone || publicCfg?.contact_line) && (
              <div className="flex flex-wrap items-center gap-2">
                <span>พบปัญหาการใช้งานติดต่อแอดมิน:</span>
                {publicCfg.contact_phone && (
                  <a
                    href={`tel:${publicCfg.contact_phone.replace(/[^0-9+]/g, '')}`}
                    className="font-semibold text-[#1e6541] hover:underline"
                  >
                    โทร {publicCfg.contact_phone}
                  </a>
                )}
                {publicCfg.contact_line && (
                  <span className="font-semibold text-neutral-800">Line : {publicCfg.contact_line}</span>
                )}
              </div>
            )}
          </div>
        </footer>
      )}

      <QueueDrawerModal
        open={queueDrawerOpen}
        onClose={() => setQueueDrawerOpen(false)}
        queueInfo={queueInfo}
        currentOrderShortId={order?.short_id}
        lookupOrderId={lookupOrderId}
        setLookupOrderId={setLookupOrderId}
        lookupError={lookupError}
        onLookupSubmit={(idText) => {
          const useTok = savedSession?.orderId === idText ? savedSession.token : ''
          resumeSavedOrder(idText, useTok)
        }}
      />
      
      <PagePreviewModal
        doc={doc}
        pageObj={previewPageObj}
        token={token}
        colorMode={colorMode}
        isSelected={previewPageObj ? selectedPages.includes(previewPageObj.page_no) : false}
        onTogglePage={togglePage}
        onPrev={() => setPreviewPageNo((p) => Math.max(1, p - 1))}
        onNext={() => setPreviewPageNo((p) => Math.min(doc.page_count, p + 1))}
        onClose={() => setPreviewPageNo(null)}
      />
            {/* Modal สำหรับขยายดูรูปภาพสลิปโอนเงินแบบเต็มจอ */}
      {previewSlipOpen && slipPreviewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
          <div className="relative max-w-lg w-full bg-white rounded-3xl overflow-hidden shadow-2xl p-4 flex flex-col items-center animate-in fade-in zoom-in-95 duration-200">
            {/* ปุ่มปิด */}
            <button
              type="button"
              onClick={() => setPreviewSlipOpen(false)}
              className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-800 flex items-center justify-center transition-colors shadow-sm"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="text-sm sm:text-base font-bold text-neutral-900 mb-3.5 self-start pl-1">
              ตรวจสอบรูปภาพสลิปของคุณ
            </div>
            <div className="w-full overflow-hidden flex items-center justify-center bg-neutral-50 rounded-2xl p-1.5 border border-neutral-100">
              <img
                src={slipPreviewUrl}
                alt="สลิปโอนเงินขยายเต็มจอ"
                className="max-h-[65vh] object-contain rounded-xl"
              />
            </div>
            <button
              type="button"
              onClick={() => setPreviewSlipOpen(false)}
              className="mt-4 w-full h-10 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs sm:text-sm font-semibold transition-colors"
            >
              ปิดหน้าต่างตรวจสอบ
            </button>
          </div>
        </div>
      )}
    </div> 
  )
}
