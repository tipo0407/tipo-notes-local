// A read-only PDF viewer. The attachment vault verifies the original bytes;
// PDF.js receives local data and draws one page at a time into a bounded canvas.
(() => {
  const MAX_CANVAS_PIXELS = 12000000
  const MAX_CANVAS_EDGE = 8192
  const MAX_CSS_EDGE = 16384
  const RANGE_CHUNK = 65536
  const TIME_LIMIT = 45000

  function mount(container, file) {
    const root = document.createElement('section')
    root.className = 'tipo-pdf'
    root.setAttribute('aria-label', ui('PDF 阅读器', 'PDF reader'))
    root.tabIndex = 0

    const toolbar = document.createElement('div')
    toolbar.className = 'tipo-pdf-toolbar'
    const controls = document.createElement('div')
    controls.className = 'tipo-pdf-controls'
    const group = document.createElement('div')
    group.className = 'tipo-pdf-controls tipo-pdf-zoom-controls'
    toolbar.append(controls, group)

    function button(parent, name, label, content, action) {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'tipo-pdf-' + name
      element.title = label
      element.setAttribute('aria-label', label)
      element.innerHTML = content
      element.onclick = action
      parent.append(element)
      return element
    }
    const prev = button(controls, 'prev', ui('上一页', 'Previous page'), icon('back'), () => turn(-1))
    const pageField = document.createElement('input')
    pageField.className = 'tipo-pdf-page'
    pageField.type = 'number'
    pageField.inputMode = 'numeric'
    pageField.setAttribute('aria-label', ui('页码', 'Page number'))
    pageField.min = '1'
    pageField.step = '1'
    pageField.value = '1'
    controls.append(pageField)
    const count = document.createElement('span')
    count.className = 'tipo-pdf-count'
    count.textContent = '/ —'
    controls.append(count)
    const next = button(controls, 'next', ui('下一页', 'Next page'), icon('back'), () => turn(1))
    const zoomOut = button(group, 'zoom-out', ui('缩小', 'Zoom out'), '−', () => zoomBy(1 / 1.25))
    const zoomValue = document.createElement('span')
    zoomValue.className = 'tipo-pdf-zoom-value'
    zoomValue.textContent = '—'
    group.append(zoomValue)
    const zoomIn = button(group, 'zoom-in', ui('放大', 'Zoom in'), icon('plus'), () => zoomBy(1.25))
    const fit = button(group, 'fit', ui('适合宽度', 'Fit width'), icon('expand') + '<span>' + ui('适宽', 'Fit width') + '</span>', fitWidth)
    fit.setAttribute('aria-pressed', 'true')
    button(toolbar, 'download', ui('下载原件', 'Download original'), icon('download') + '<span>' + ui('下载', 'Download') + '</span>', () => {
      if (original) download(filename(file.name), original, 'application/octet-stream')
      else getFile(file)
    })

    const scroll = document.createElement('div')
    scroll.className = 'tipo-pdf-scroll'
    scroll.tabIndex = 0
    scroll.setAttribute('aria-label', ui('PDF 页面', 'PDF page'))
    const status = document.createElement('p')
    status.className = 'tipo-pdf-status'
    status.setAttribute('role', 'status')
    status.setAttribute('aria-live', 'polite')
    const sheet = document.createElement('div')
    sheet.className = 'tipo-pdf-sheet'
    sheet.hidden = true
    const canvas = document.createElement('canvas')
    canvas.className = 'tipo-pdf-canvas'
    canvas.hidden = true
    canvas.setAttribute('role', 'img')
    sheet.append(canvas)
    scroll.append(status, sheet)
    root.append(toolbar, scroll)
    container.replaceChildren(root)

    let disposed = false, original = null, pdf = null, page = null
    let nativeWorker = null, worker = null, workerURL = '', loadingTask = null
    let currentPage = 1, displayedPage = 0, scale = 1, manualScale = null
    let generation = 0, completed = 0, drawing = false, renderTask = null
    let loadTimer = null, renderTimer = null, resizeTimer = null
    let lastWidth = 0, jumpToTop = false

    function showStatus(message, failed = false) {
      status.textContent = message
      status.hidden = false
      status.classList.toggle('tipo-pdf-error', failed)
      sheet.hidden = canvas.hidden = true
      root.setAttribute('aria-busy', String(!failed))
    }
    function updateControls() {
      const enabled = !!pdf
      const total = pdf?.numPages || 0
      pageField.value = String(currentPage)
      pageField.max = total ? String(total) : '1'
      count.textContent = total ? '/ ' + total : '/ —'
      pageField.disabled = !enabled
      prev.disabled = !enabled || currentPage === 1
      next.disabled = !enabled || currentPage === total
      zoomIn.disabled = !enabled || scale >= 6
      zoomOut.disabled = !enabled || scale <= .001
      fit.disabled = !enabled
      fit.setAttribute('aria-pressed', String(manualScale === null))
      zoomValue.textContent = enabled ? Math.round(scale * 100) + '%' : '—'
    }
    function goTo(number) {
      if (!pdf || !Number.isInteger(number)) {
        updateControls()
        return
      }
      const target = Math.min(pdf.numPages, Math.max(1, number))
      if (target === currentPage) {
        updateControls()
        return
      }
      currentPage = target
      queueRender(true)
    }
    function turn(by) { goTo(currentPage + by) }
    function zoomBy(factor) {
      if (!pdf) return
      const previous = manualScale ?? scale
      manualScale = Math.max(.001, Math.min(6, previous * factor))
      queueRender(false)
    }
    function fitWidth() {
      if (!pdf || manualScale === null) return
      manualScale = null
      queueRender(false)
    }
    function queueRender(resetScroll) {
      if (!pdf || disposed) return
      jumpToTop ||= resetScroll
      generation++
      updateControls()
      renderTask?.cancel()
      if (!drawing) void drawLatest()
    }
    function clearCanvas() {
      // Assigning the size clears the backing store, including after disposal.
      canvas.width = canvas.height = 0
    }
    function shutdown() {
      clearTimeout(loadTimer)
      loadTimer = null
      clearTimeout(renderTimer)
      renderTask?.cancel()
      const task = loadingTask, sourceWorker = nativeWorker, pdfWorker = worker, url = workerURL
      loadingTask = nativeWorker = worker = pdf = page = null
      workerURL = ''
      let closed = false
      function close() {
        if (closed) return
        closed = true
        clearTimeout(killTimer)
        pdfWorker?.destroy()
        sourceWorker?.terminate()
        if (url) URL.revokeObjectURL(url)
      }
      // A malformed input can make the worker unresponsive. Give the normal
      // PDF.js destruction protocol a chance, then terminate the dedicated worker.
      const killTimer = setTimeout(close, 750)
      if (task) task.destroy().catch(() => {}).finally(close)
      else close()
    }
    function fail(message) {
      if (disposed) return
      generation++
      shutdown()
      clearCanvas()
      updateControls()
      showStatus(message, true)
    }
    function genericFailure() {
      fail(ui('无法预览此 PDF，可以下载原件查看。', 'This PDF could not be previewed. Download the original to view it.'))
    }
    function loadingFailure() {
      fail(ui('读取 PDF 超时，可以下载原件查看。', 'PDF preview timed out. Download the original to view it.'))
    }

    async function drawLatest() {
      if (drawing) return
      drawing = true
      try {
        while (!disposed && pdf && completed !== generation) {
          const ticket = generation, target = currentPage
          completed = ticket
          const resetScroll = jumpToTop || target !== displayedPage
          jumpToTop = false
          const previousX = scroll.scrollLeft, previousY = scroll.scrollTop
          showStatus(ui('正在绘制页面…', 'Rendering page…'))
          clearTimeout(renderTimer)
          renderTimer = setTimeout(loadingFailure, TIME_LIMIT)
          try {
            if (page && page.pageNumber !== target) {
              page.cleanup()
              page = null
            }
            if (!page) page = await pdf.getPage(target)
            if (disposed || !pdf || generation !== ticket) continue
            const base = page.getViewport({ scale: 1 })
            if (!(base.width > 0 && base.height > 0 && Number.isFinite(base.width) && Number.isFinite(base.height))) throw Error('Invalid PDF page bounds')
            lastWidth = scroll.clientWidth
            const availableWidth = Math.max(1, lastWidth - (lastWidth < 500 ? 16 : 32))
            const fitScale = Math.min(6, availableWidth / base.width)
            const chosenScale = manualScale ?? fitScale
            scale = Math.min(chosenScale, MAX_CSS_EDGE / base.width, MAX_CSS_EDGE / base.height)
            if (!(scale > 0)) throw Error('Invalid PDF scale')
            const viewport = page.getViewport({ scale })
            const ratio = Math.min(window.devicePixelRatio || 1, 2.5, MAX_CANVAS_EDGE / viewport.width, MAX_CANVAS_EDGE / viewport.height, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)))
            const width = Math.max(1, Math.floor(viewport.width * ratio))
            const height = Math.max(1, Math.floor(viewport.height * ratio))
            clearCanvas()
            canvas.width = width
            canvas.height = height
            canvas.style.width = `${viewport.width}px`
            canvas.style.height = `${viewport.height}px`
            const context = canvas.getContext('2d', { alpha: false })
            if (!context) throw Error('Canvas unavailable')
            renderTask = page.render({ canvas, canvasContext: context, viewport, transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0], background: '#fff' })
            await renderTask.promise
            if (disposed || !pdf || generation !== ticket) continue
            displayedPage = target
            canvas.setAttribute('aria-label', ui(`第 ${target} 页，共 ${pdf.numPages} 页`, `Page ${target} of ${pdf.numPages}`))
            status.hidden = true
            sheet.hidden = canvas.hidden = false
            root.setAttribute('aria-busy', 'false')
            scroll.scrollTo(resetScroll ? 0 : previousX, resetScroll ? 0 : previousY)
            updateControls()
          } catch (error) {
            if (!disposed && pdf && generation === ticket && error?.name !== 'RenderingCancelledException') {
              clearCanvas()
              showStatus(ui('此页无法显示，可以翻页或下载原件。', 'This page could not be rendered. Change pages or download the original.'), true)
              updateControls()
            }
          } finally {
            clearTimeout(renderTimer)
            renderTask = null
          }
        }
      } finally {
        drawing = false
        if (disposed) clearCanvas()
      }
    }

    pageField.onchange = () => goTo(Number(pageField.value))
    pageField.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        goTo(Number(pageField.value))
        scroll.focus()
      }
    }
    root.onkeydown = event => {
      if (event.target === pageField || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return
      const action = {
        ArrowLeft: () => turn(-1), PageUp: () => turn(-1),
        ArrowRight: () => turn(1), PageDown: () => turn(1),
        Home: () => goTo(1), End: () => goTo(pdf?.numPages),
        '+': () => zoomBy(1.25), '=': () => zoomBy(1.25), '-': () => zoomBy(1 / 1.25), '0': fitWidth
      }[event.key]
      if (action && pdf) {
        event.preventDefault()
        event.stopPropagation()
        action()
      }
    }
    const resize = () => {
      if (disposed || !pdf || manualScale !== null || Math.abs(lastWidth - scroll.clientWidth) < 2) return
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => queueRender(false), 100)
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
    observer?.observe(scroll)
    if (!observer) window.addEventListener('resize', resize)

    async function open() {
      showStatus(ui('正在读取 PDF…', 'Reading PDF…'))
      updateControls()
      loadTimer = setTimeout(loadingFailure, TIME_LIMIT)
      try {
        const blob = await lib.files.read(file)
        if (disposed || !loadTimer) return
        if (!(blob instanceof Blob) || blob.size !== file.size || !blob.size) throw Error('Invalid PDF attachment')
        original = blob
        const engine = window.tipoPDFEngine
        if (!engine) throw Error('PDF engine unavailable')
        const fileData = {}
        if (blob.size <= 16 * 1024 * 1024) {
          fileData.data = new Uint8Array(await blob.arrayBuffer())
        } else {
          // Large originals stay in their verified blob. Only ranges requested by
          // PDF.js are copied over to its worker, avoiding a full extra array.
          class BlobRange extends engine.PDFDataRangeTransport {
            aborted = false
            async requestDataRange(begin, end) {
              try {
                const chunk = new Uint8Array(await blob.slice(begin, end).arrayBuffer())
                if (!this.aborted) this.onDataRange(begin, chunk)
              } catch {
                if (!this.aborted && !disposed) genericFailure()
              }
            }
            abort() { this.aborted = true }
          }
          const initial = new Uint8Array(await blob.slice(0, RANGE_CHUNK).arrayBuffer())
          fileData.range = new BlobRange(blob.size, initial)
        }
        if (disposed || !loadTimer) return
        workerURL = engine.workerURL()
        nativeWorker = new Worker(workerURL, { type: 'module' })
        nativeWorker.addEventListener('error', event => { event.preventDefault(); genericFailure() })
        nativeWorker.addEventListener('messageerror', genericFailure)
        worker = new engine.PDFWorker({ port: nativeWorker, verbosity: engine.VerbosityLevel.ERRORS })
        loadingTask = engine.getDocument({ ...fileData, worker, BinaryDataFactory: engine.BinaryDataFactory,
          useWorkerFetch: false, useWasm: false, isEvalSupported: false, enableXfa: false,
          disableStream: true, disableAutoFetch: true, rangeChunkSize: RANGE_CHUNK,
          disableWorkerRendering: true, isOffscreenCanvasSupported: false, isImageDecoderSupported: false,
          maxImageSize: 40000000, canvasMaxAreaInBytes: 96 * 1024 * 1024,
          verbosity: engine.VerbosityLevel.ERRORS })
        loadingTask.onPassword = () => fail(ui('此 PDF 已加密，请下载原件并输入密码。', 'This PDF is password protected. Download the original to enter its password.'))
        const opened = await loadingTask.promise
        if (disposed || !loadTimer) return
        if (!Number.isInteger(opened.numPages) || opened.numPages < 1) throw Error('Empty PDF')
        clearTimeout(loadTimer)
        loadTimer = null
        pdf = opened
        queueRender(true)
      } catch {
        if (!disposed && loadTimer) genericFailure()
      }
    }
    void open()
    return function dispose() {
      if (disposed) return
      disposed = true
      observer?.disconnect()
      if (!observer) window.removeEventListener('resize', resize)
      clearTimeout(resizeTimer)
      shutdown()
      original = null
      clearCanvas()
      root.remove()
    }
  }
  window.tipoPDF = Object.freeze({ mount })
})()
