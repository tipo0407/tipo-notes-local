'use strict';
(() => {
  const styles = {
    default: ['默认', 'Default'],
    letter: ['书信', 'Letter'],
    annual: ['年终总结', 'Annual Review'],
    travel: ['旅行日记', 'Travel Journal'],
    tech: ['技术笔记', 'Technical Notes'],
    essay: ['个人随笔', 'Personal Essay']
  }
  const modes = [
    ['original', 'note', '原版', 'Original'],
    ['read', 'book', '阅读', 'Read'],
    ['contents', 'folder', '目录', 'Contents'],
    ['continuous', 'note', '连续阅读', 'Continuous'],
    ['edit', 'edit', '编辑', 'Edit']
  ]
  const inkNames = ['black', 'white', 'red', 'orange', 'pink', 'brown', 'green', 'teal', 'blue', 'purple', 'gray']
  const highlightNames = ['yellow', 'orange', 'red', 'pink', 'green', 'teal', 'blue', 'purple', 'gray']
  const validStyle = value => Object.hasOwn(styles, value)
  const styleLabel = value => ui(...styles[value])
  const isPDF = file => file && ((file.type || '').split(';')[0].trim().toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file.name))
  const pdfIndices = n => (n.files || []).flatMap((file, index) => isPDF(file) ? [index] : [])
  const choices = new Map()
  let noteId, selectedMode = 'edit', selectedFile = -1, originalFileId = '', rendered, view, job, modeGroup
  function node(tag, className, content) {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (content != null) el.textContent = content
    return el
  }
  function folderStyle(id) {
    const seen = new Set()
    while (id && !seen.has(id)) {
      seen.add(id)
      const folder = get(id)
      if (folder?.kind !== 'book') break
      if (validStyle(folder.readingStyle)) return folder.readingStyle
      id = folder.parent
    }
    return 'default'
  }
  function hasBody(n) {
    // A converted PDF with only an empty paragraph should open its original.
    // Retain inline media and authored controls even if they contain no text.
    return !!(summary(n).text || /<(?:img|input|table|details)\b/i.test(n.html))
  }
  function defaultMode(n) {
    const pdf = pdfIndices(n)
    if (window.pageGraph?.isCollection(current) && !n.trash) return 'read'
    if (!pdf.length) return n.trash ? 'read' : 'edit'
    if (!hasBody(n)) return 'original'
    const remembered = choices.get(current)
    return remembered && (!n.trash || remembered.mode !== 'edit') ? remembered.mode : n.trash ? 'read' : 'edit'
  }
  function effectiveStyle(n, id = current) {
    const inherited = window.pageGraph?.style(id)
    return validStyle(n.readingStyle) ? n.readingStyle : validStyle(inherited) ? inherited : folderStyle(n.book)
  }
  function dateValue(n) {
    for (const value of [n.created, n.updated]) {
      if (value && Number.isFinite(new Date(value).getTime())) return new Date(value)
    }
    return null
  }
  function formatDate(date) {
    return date ? new Intl.DateTimeFormat(language, {year: 'numeric', month: 'long', day: 'numeric'}).format(date) : ''
  }
  function makeAction(label, glyph, onClick, visibleLabel) {
    const b = node('button', 'icon reader-action')
    b.type = 'button'
    b.title = label
    b.setAttribute('aria-label', label)
    b.innerHTML = icon(glyph)
    if (visibleLabel) b.append(node('span', '', visibleLabel))
    b.onclick = event => {
      event.stopPropagation()
      if (b.getAttribute('aria-expanded') === 'true') closeMenu(true)
      else { closeMenu(); onClick(b) }
    }
    return b
  }
  function controls(n) {
    const bar = $('#actions')
    if (!bar) return
    if (!modeGroup) {
      modeGroup = node('div', 'reader-modes')
      modeGroup.setAttribute('role', 'group')
    }
    if (!n) {
      modeGroup.remove()
      return
    }
    const buttons = n.trash ? modes.slice(0, 2) : modes
    const available = buttons.filter(([mode]) => {
      if (mode === 'original') return pdfIndices(n).length
      if (mode === 'contents' || mode === 'continuous') return !!window.anthology && window.pageGraph?.isCollection(current)
      return true
    })
    const key = language + ':' + available.map(m => m[0]).join(',')
    if (modeGroup.dataset.key !== key) {
      modeGroup.dataset.key = key
      modeGroup.setAttribute('aria-label', ui('笔记模式', 'Note view'))
      modeGroup.replaceChildren(...available.map(([mode, glyph, zh, en]) => {
        const b = node('button', 'reader-mode-button')
        b.dataset.readerMode = mode
        b.type = 'button'
        b.title = ui(zh, en)
        b.setAttribute('aria-label', ui(zh, en))
        b.innerHTML = icon(glyph)
        b.append(node('span', 'reader-mode-label', ui(zh, en)))
        b.onclick = event => {
          event.stopPropagation()
          closeMenu()
          open(mode)
        }
        return b
      }))
    }
    for (const b of modeGroup.children) b.setAttribute('aria-pressed', String(b.dataset.readerMode === selectedMode))
    if (!modeGroup.isConnected) {
      const spacer = bar.querySelector('.spacer')
      if (spacer) spacer.after(modeGroup)
      else bar.append(modeGroup)
    }
  }
  function clearView() {
    rendered = undefined
    if (view) {
      const previous = view
      view = null
      try { previous.dispose() } catch {}
      previous.root.remove()
    }
    $('#noteReader')?.remove()
    $('#paper')?.removeAttribute('data-reader-mode')
    $('#scroll')?.firstElementChild?.removeAttribute('inert')
  }
  function readKey(n) {
    return {
      id: current,
      title: n.title, html: n.html, date: n.created || n.updated, link: n.link,
      template: effectiveStyle(n), language,
      tags: JSON.stringify(n.tags || []),
      files: JSON.stringify(n.files || []),
      pageKey: window.notePages?.readerKey(current,n),
      anthologyKey: window.anthology?.navigationKey(current)
    }
  }
  function sameKey(a, b) {
    return !!a && Object.keys(b).every(key => key === 'collectionKey' ? window.anthology.sameKey(a[key], b[key]) : a[key] === b[key])
  }
  function updateOriginal(n) {
    const indices = pdfIndices(n)
    if (!indices.length) {
      selectedFile = -1
      originalFileId = ''
      if (selectedMode === 'original') selectedMode = 'read'
      return
    }
    if (!indices.includes(selectedFile) || originalFileId !== n.files[selectedFile].id) {
      selectedFile = indices.find(i => n.files[i].id === originalFileId) ?? indices[0]
    }
    originalFileId = n.files[selectedFile].id
  }
  function sync(n) {
    if (!n || n.kind !== 'note') {
      noteId = undefined
      selectedMode = 'edit'
      selectedFile = -1
      originalFileId = ''
      clearView()
      controls(null)
      window.anthology?.reset()
      if (job) {
        job.session.dispose()
        job.host.remove()
      }
      return
    }
    if (noteId !== current) {
      clearView()
      noteId = current
      selectedMode = defaultMode(n)
      selectedFile = pdfIndices(n).length && hasBody(n) ? choices.get(current)?.index ?? -1 : -1
      originalFileId = isPDF(n.files?.[selectedFile]) ? n.files[selectedFile].id : ''
    }
    updateOriginal(n)
    if (selectedMode === 'edit' && n.trash) selectedMode = 'read'
    if (['contents','continuous'].includes(selectedMode) && !window.pageGraph?.isCollection(current)) selectedMode = 'read'
    if (pdfIndices(n).length && hasBody(n)) choices.set(current, {mode: selectedMode, index: selectedFile})
    else choices.delete(current)
    controls(n)
    if (selectedMode === 'edit') {
      if (view || rendered) clearView()
      return
    }
    const combined = selectedMode === 'contents' || selectedMode === 'continuous'
    const key = combined ? {id: current, mode: selectedMode, language, collectionKey: window.anthology.key(current)} : selectedMode === 'read' ? readKey(n) : {
      id: current, mode: 'original', file: selectedFile,
      files: JSON.stringify(n.files || []), language
    }
    if (sameKey(rendered, key) && view?.root.isConnected) return
    const priorY = rendered?.id === current && (combined && rendered.mode === selectedMode || selectedMode === 'read' && rendered.template === key.template) ? $('#scroll').scrollTop : 0
    clearView()
    const wrapper = node('div', 'reader-host')
    wrapper.id = 'noteReader'
    wrapper.dataset.mode = selectedMode
    $('#scroll').append(wrapper)
    $('#paper').dataset.readerMode = selectedMode
    $('#scroll').firstElementChild.setAttribute('inert', '')
    if (combined) {
      const session = window.anthology.mount(current, selectedMode)
      wrapper.append(session.root)
      view = {root: wrapper, dispose: session.dispose}
      session.start()
      $('#scroll').scrollTop = priorY
    } else if (selectedMode === 'read') {
      const session = makeDocument(n, false, current)
      wrapper.append(session.root)
      const chrome = node('div', 'reader-chrome')
      const choose = makeAction(ui('阅读模板', 'Reading template') + ' · ' + styleLabel(key.template), 'appearance', b => style(b, null), styleLabel(key.template))
      choose.setAttribute('aria-haspopup', 'menu')
      choose.setAttribute('aria-expanded', 'false')
      if (!n.trash) chrome.append(choose)
      chrome.append(makeAction(ui('导出排版 PDF', 'Export styled PDF'), 'download', print, ui('导出 PDF', 'Export PDF')))
      wrapper.prepend(chrome)
      const disposePages = window.notePages?.renderReader(current, n, session.root)
      window.anthology?.addNavigation(current, session.root, chrome)
      view = {root: wrapper, dispose: () => {session.dispose(); if (typeof disposePages === 'function') disposePages()}}
      session.start()
      $('#scroll').scrollTop = priorY
    } else {
      const stage = node('div', 'reader-pdf-stage')
      const select = node('select', 'reader-pdf-select')
      select.setAttribute('aria-label', ui('选择原版 PDF', 'Choose original PDF'))
      for (const index of pdfIndices(n)) {
        const opt = node('option', '', n.files[index].name)
        opt.value = String(index)
        select.append(opt)
      }
      select.value = String(selectedFile)
      select.onchange = () => open('original', Number(select.value))
      if (select.options.length > 1) wrapper.append(select)
      wrapper.append(stage)
      let dispose
      try {
        if (!window.tipoPDF?.mount) throw Error()
        dispose = window.tipoPDF.mount(stage, n.files[selectedFile])
      } catch {
        stage.replaceChildren(node('p', 'reader-unavailable', ui('暂时无法打开原版 PDF。', 'The original PDF is currently unavailable.')))
      }
      view = {root: wrapper, dispose: () => { if (typeof dispose === 'function') dispose() }}
      $('#scroll').scrollTop = 0
    }
    rendered = key
  }
  function open(mode, index) {
    if (typeof composing !== 'undefined' && composing || typeof unsaved !== 'undefined' && unsaved) return
    const n = cur()
    if (!n || n.kind !== 'note') return
    if (mode === 'reading') mode = 'read'
    if (!modes.some(item => item[0] === mode) || mode === 'edit' && n.trash || ['contents','continuous'].includes(mode) && (!window.anthology || !window.pageGraph?.isCollection(current))) return
    if (noteId !== current) sync(n)
    if (mode === 'original') {
      const indices = pdfIndices(n)
      if (!indices.length) return
      if (indices.includes(index)) {
        selectedFile = index
        originalFileId = n.files[index].id
      }
    }
    if (selectedMode !== mode) {
      clearView()
      selectedMode = mode
      $('#scroll').scrollTop = 0
    }
    sync(n)
    // Restore keyboard navigation to the chosen mode if it was activated as a control.
    const button = modeGroup?.querySelector('[data-reader-mode="' + mode + '"]')
    if (button && (document.activeElement === document.body || modeGroup.contains(document.activeElement))) {
      button.focus({preventScroll: true})
    }
    if (mode === 'edit') {
      resizeTitle()
      requestAnimationFrame(resizeTitle)
    }
  }
  function style(anchor, bookId) {
    const isFolder = bookId != null
    const target = isFolder ? bookId : current
    const item = isFolder ? get(target) : cur()
    if (!item || item.trash || isFolder && (target === 'inbox' || item.kind !== 'book')) return
    const parentStyle = !isFolder && window.pageGraph?.style(target)
    const inherited = isFolder ? folderStyle(item.parent) : validStyle(parentStyle) ? parentStyle : folderStyle(item.book)
    const own = validStyle(item.readingStyle) ? item.readingStyle : ''
    const set = value => {
      const latest = get(target)
      if (!latest || latest.trash) return
      if (isFolder) {
        if (latest.kind !== 'book') return
        const copy = {...latest}
        if (value) copy.readingStyle = value
        else delete copy.readingStyle
        lib.save(target, copy)
        draw()
      } else if (latest.kind === 'note' && changeNote(target, {readingStyle: value || null})) {
        if (current === target) open('read')
      }
    }
    menu(anchor, [
      [own ? 'folder' : 'check', ui('继承默认模板', 'Inherit default template') + ' · ' + styleLabel(inherited), () => set('')],
      null,
      ...Object.keys(styles).map(value => [own === value ? 'check' : 'book', styleLabel(value), () => set(value)])
    ])
  }
  function mapColors(body) {
    for (const el of body.querySelectorAll('[style]')) {
      const color = hexColor(el.style.color)
      const ink = textColors.findIndex(palette => palette.includes(color))
      if (color === defaultInk) el.style.color = 'var(--reader-ink)'
      else if (ink === 0 || ink === 1) {
        el.classList.add('reader-ink-' + inkNames[ink])
        el.style.removeProperty('color')
      } else if (ink >= 2) {
        el.dataset.readerInk = inkNames[ink]
        el.style.color = 'var(--format-' + inkNames[ink] + ')'
      }
      const background = hexColor(el.style.backgroundColor)
      const highlight = highlightColors.findIndex(palette => palette.includes(background))
      if (highlight >= 0) {
        el.classList.add('reader-mark')
        el.style.backgroundColor = 'var(--highlight-' + highlightNames[highlight] + ')'
      }
    }
  }
  function highlightCode(body) {
    const tokens = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|\b(?:const|let|var|function|class|return|if|else|for|while|break|continue|async|await|import|export|from|new|try|catch|throw|switch|case|def|in|is|elif|with|yield|SELECT|FROM|WHERE|JOIN|ORDER|GROUP|INSERT|UPDATE|CREATE|true|false|null|None|True|False)\b|\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b)/g
    for (const pre of body.querySelectorAll('pre')) {
      if (pre.querySelector(':not(code)')) continue
      const target = pre.firstElementChild?.tagName === 'CODE' && pre.childNodes.length === 1 ? pre.firstElementChild : pre
      const raw = target.textContent
      if (raw.length > 100000) continue
      const fragment = document.createDocumentFragment()
      let end = 0
      for (const match of raw.matchAll(tokens)) {
        fragment.append(raw.slice(end, match.index))
        const value = match[0]
        const kind = /^(\/\/|\/\*|#)/.test(value) ? 'comment' : /^["'`]/.test(value) ? 'string' : /^\d/.test(value) ? 'number' : 'keyword'
        fragment.append(node('span', 'reader-code-' + kind, value))
        end = match.index + value.length
      }
      fragment.append(raw.slice(end))
      target.replaceChildren(fragment)
    }
  }
  function techOutline(body) {
    const toc = node('nav', 'reader-toc')
    toc.setAttribute('aria-label', ui('目录', 'Contents'))
    toc.append(node('h2', '', ui('目录', 'Contents')))
    const list = node('ol')
    // Group top-level headings into natural collapsible sections while keeping
    // nested authored blocks and existing details intact.
    let currentSection
    for (const child of [...body.childNodes]) {
      if (child.nodeType === 1 && child.matches('h2,h3') && child.textContent.trim()) {
        const details = node('details', 'reader-tech-section')
        details.open = true
        const summary = node('summary')
        body.insertBefore(details, child)
        summary.append(child)
        details.append(summary)
        currentSection = node('div', 'reader-tech-section-body')
        details.append(currentSection)
      } else if (currentSection) currentSection.append(child)
    }
    for (const heading of body.querySelectorAll('h2,h3')) {
      if (!heading.textContent.trim()) continue
      const item = node('li', heading.tagName === 'H3' ? 'reader-toc-sub' : '')
      const button = node('button', '', heading.textContent.trim())
      button.type = 'button'
      button.onclick = () => {
        for (let details = heading.closest('details'); details; details = details.parentElement?.closest('details')) details.open = true
        heading.scrollIntoView({block: 'start', behavior: 'auto'})
        heading.setAttribute('tabindex', '-1')
        heading.focus({preventScroll: true})
      }
      item.append(button)
      list.append(item)
    }
    if (!list.childElementCount) return null
    toc.append(list)
    return toc
  }
  function makeDocument(n, forPrint, id = current, skipCover = false) {
    const template = effectiveStyle(n, id)
    const root = node('section', 'reader-sheet reader-' + template)
    const header = node('div', 'reader-heading')
    const date = dateValue(n)
    const title = node('h1', 'reader-title', nameOf(n))
    const dateText = formatDate(date)
    const dateLine = node('time', 'reader-date', dateText)
    if (date) dateLine.dateTime = date.toISOString()
    const body = node('div', 'reader-body')
    body.innerHTML = clean(n.html, true)
    // clean retains only verified local attachment references and embedded raster data.
    for (const input of body.querySelectorAll('input[type="checkbox"]')) {
      input.disabled = true
      input.tabIndex = -1
    }
    mapColors(body)
    let sunset
    if (template === 'annual') {
      const year = window.pageGraph?.year(id) || /(?:^|[^\d])((?:19|20)\d{2})(?:[^\d]|$)/.exec(n.title)?.[1] || date?.getFullYear()
      if (year) header.append(node('div', 'reader-annual-year', String(year)))
      if (title.textContent.length > 50) title.classList.add('reader-title-compact')
      if (title.textContent.length > 120) title.classList.add('reader-title-very-long')
      header.append(title)
      if (dateText) header.append(dateLine)
      if (typeof window.tipoSunset === 'string' && /^data:image\/(?:png|webp|jpeg|svg\+xml)[;,]/.test(window.tipoSunset)) {
        sunset = node('img', 'reader-sunset')
        sunset.alt = ''
        sunset.src = window.tipoSunset
      }
    } else {
      header.append(title)
      if (dateText) header.append(dateLine)
    }
    if (n.link && urlOf(n.link)) {
      const source = node('a', 'reader-source', n.link)
      source.href = urlOf(n.link)
      source.target = '_blank'
      source.rel = 'noopener noreferrer'
      header.append(source)
    }
    if (n.tags?.length && template !== 'letter') {
      const tags = node('div', 'reader-tags')
      for (const tag of n.tags) tags.append(node('span', '', tag))
      header.append(tags)
    }
    if (sunset) header.append(sunset)
    root.append(header)
    if (template === 'tech') {
      highlightCode(body)
      const toc = techOutline(body)
      if (toc) root.append(toc)
    }
    if (template === 'letter') {
      const ending = [...body.children].filter(el => el.textContent.trim()).slice(-3)
      for (const block of ending) {
        const text = block.textContent.trim()
        if (text.length <= 100 && /^(?:此致(?:敬礼)?|敬礼|祝好|顺颂|谨上|敬上|诚挚|此上|Best(?: regards)?|Sincerely|Yours(?: truly| faithfully)?|Kind regards|Regards|With love)(?:[,，。！!\s]|$)/i.test(text)) {
          let signed = false
          for (const item of ending.slice(ending.indexOf(block))) {
            if (item.textContent.trim().length > 100) break
            item.classList.add('reader-signature')
            signed = true
          }
          if (signed) break
        }
      }
    }
    const photos = (n.files || []).filter(isPhoto)
    const fileMap = new Map(photos.map(file => [file.id, file]))
    const usedPhotos = new Set()
    for (const img of body.querySelectorAll('img[data-file]')) {
      const matches = photos.map((file, index) => ({file, index})).filter(({file}) => file.id === img.dataset.file)
      const match = matches.find(({file, index}) => !usedPhotos.has(index) && file.name === img.alt) ||
        matches.find(({index}) => !usedPhotos.has(index)) || matches[0]
      if (!match) {
        const missing = node('span', 'reader-unavailable', img.alt || ui('图片不可用', 'Image unavailable'))
        missing.dataset.readerMissing = ''
        img.replaceWith(missing)
        continue
      }
      usedPhotos.add(match.index)
    }
    photos.forEach((file, index) => {
      if (usedPhotos.has(index) || skipCover && n.cover === file.id) return
      const figure = node('figure', 'reader-photo')
      const img = node('img')
      img.dataset.file = file.id
      img.alt = file.name
      figure.append(img)
      body.append(figure)
    })
    if (template === 'travel') {
      const firstImage = body.querySelector('img')
      if (firstImage) firstImage.classList.add('reader-travel-lead')
    }
    for (const table of body.querySelectorAll('table')) {
      const wrapper = node('div', 'reader-table')
      wrapper.tabIndex = 0
      wrapper.setAttribute('role', 'region')
      wrapper.setAttribute('aria-label', ui('表格', 'Table'))
      table.before(wrapper)
      wrapper.append(table)
    }
    root.append(body)
    const attachments = (n.files || []).map((file, index) => ({file, index})).filter(({file}) => !isPhoto(file))
    if (attachments.length && !forPrint) {
      const footer = node('section', 'reader-attachments')
      footer.append(node('h2', '', ui('附件', 'Attachments')))
      const list = node('ul')
      for (const {file, index} of attachments) {
        const item = node('li')
        const label = file.name + ' · ' + fileLabel(file.size)
        const b = node('button', '', label)
        b.type = 'button'
        b.title = label
        b.onclick = () => {
          if (!isPDF(file)) return getFile(file)
          if (id !== current) window.pageGraph?.open(id, 'read')
          if (id === current) open('original', index)
        }
        item.append(b)
        list.append(item)
      }
      footer.append(list)
      root.append(footer)
    }
    if (forPrint) {
      root.querySelectorAll('details').forEach(details => { details.open = true })
      // WebKit can ignore break-after on headings. Keep a short opening
      // paragraph with its heading, only in the disposable print snapshot.
      for (const heading of body.querySelectorAll('h2,h3')) {
        const first = heading.nextElementSibling
        if (!first?.matches('p,div,blockquote') || first.textContent.length > 360 ||
            first.querySelector('img,table,details,pre,h2,h3') || first.querySelectorAll('br').length > 6) continue
        const group = node('section', 'reader-print-lead')
        heading.before(group)
        while (group.nextSibling !== first) group.append(group.nextSibling)
        group.append(first)
      }
    }
    const media = imageSession(root, fileMap)
    return {...media, root}
  }
  function imageSession(root, fileMap) {
    const groups = new Map(), urls = new Set(), queue = new Set(), inFlight = new Map()
    const abort = new AbortController()
    let active = 0, observer
    for (const img of root.querySelectorAll('img[data-file]')) {
      const file = fileMap.get(img.dataset.file)
      if (!file) continue
      img.decoding = 'async'
      img.dataset.readerState = 'waiting'
      if (!groups.has(file.id)) groups.set(file.id, {file, images: []})
      groups.get(file.id).images.push(img)
    }
    function dispose() {
      if (abort.signal.aborted) return
      abort.abort()
      observer?.disconnect()
      queue.clear()
      for (const url of urls) URL.revokeObjectURL(url)
      urls.clear()
      for (const img of root.querySelectorAll('img[data-file]')) img.removeAttribute('src')
      groups.clear()
    }
    function run() {
      if (abort.signal.aborted) return
      while (active < 3 && queue.size) {
        const id = queue.values().next().value
        queue.delete(id)
        const group = groups.get(id)
        if (!group) continue
        active++
        load(group).then(group.finish, group.finish).finally(() => { active--; run() })
      }
    }
    function request(id) {
      if (abort.signal.aborted) return Promise.resolve(false)
      if (inFlight.has(id)) return inFlight.get(id)
      const group = groups.get(id)
      if (!group) return Promise.resolve(false)
      const task = new Promise(resolve => { group.finish = resolve })
      inFlight.set(id, task)
      queue.add(id)
      run()
      return task
    }
    async function load(group) {
      const {file, images} = group
      for (const img of images) {
        observer?.unobserve(img)
        img.dataset.readerState = 'loading'
      }
      try {
        const blob = await lib.files.read(file)
        if (abort.signal.aborted) return false
        const mime = await rasterMime(blob)
        if (abort.signal.aborted) return false
        if (!mime) throw Error()
        const url = URL.createObjectURL(blob.slice(0, blob.size, mime))
        urls.add(url)
        for (const img of images) img.src = url
        const results = await Promise.all(images.map(img => ready(img, abort.signal)))
        if (abort.signal.aborted) return false
        if (!results.every(Boolean)) throw Error()
        for (const img of images) {
          img.dataset.readerState = 'ready'
          img.onclick = img.onkeydown = null
          img.removeAttribute('tabindex')
          img.removeAttribute('title')
          if (img.naturalWidth <= 48 && img.naturalHeight <= 48) img.classList.add('reader-small-image')
        }
        return true
      } catch {
        if (abort.signal.aborted) return false
        for (const img of images) {
          if (urls.has(img.src)) {
            URL.revokeObjectURL(img.src)
            urls.delete(img.src)
          }
          img.dataset.readerState = 'error'
          img.removeAttribute('src')
          img.title = ui('图片不可用，点击重试', 'Image unavailable, click to retry')
          img.tabIndex = 0
          img.onclick = () => {
            if (img.dataset.readerState !== 'error') return
            inFlight.delete(file.id)
            request(file.id)
          }
          img.onkeydown = event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              img.click()
            }
          }
        }
        return false
      }
    }
    function start() {
      if ('IntersectionObserver' in window) {
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) if (entry.isIntersecting) request(entry.target.dataset.file)
        }, {root: $('#scroll'), rootMargin: '500px 0px'})
        for (const group of groups.values()) group.images.forEach(img => observer.observe(img))
      } else for (const id of groups.keys()) request(id)
    }
    async function all() {
      if (root.querySelector('[data-reader-missing]')) return false
      const results = await Promise.all([...groups.keys()].map(request))
      if (abort.signal.aborted || !results.every(Boolean)) return false
      const embedded = [...root.querySelectorAll('img:not([data-file])')]
      return (await Promise.all(embedded.map(img => ready(img, abort.signal)))).every(Boolean) && !abort.signal.aborted
    }
    abort.signal.addEventListener('abort', () => {
      for (const group of groups.values()) group.finish?.(false)
    }, {once: true})
    return {start, all, dispose, signal: abort.signal}
  }
  function ready(img, signal) {
    if (signal.aborted) return Promise.resolve(false)
    if (img.complete) return Promise.resolve(img.naturalWidth > 0)
    return new Promise(resolve => {
      const finish = value => {
        clearTimeout(timeout)
        img.removeEventListener('load', loaded)
        img.removeEventListener('error', failed)
        signal.removeEventListener('abort', failed)
        resolve(value)
      }
      const loaded = () => finish(img.naturalWidth > 0)
      const failed = () => finish(false)
      const timeout = setTimeout(failed, 25000)
      img.addEventListener('load', loaded, {once: true})
      img.addEventListener('error', failed, {once: true})
      signal.addEventListener('abort', failed, {once: true})
      if (img.complete) loaded()
    })
  }
  async function print() {
    const n = cur()
    if (!n || job || window.anthology?.busy() || typeof composing !== 'undefined' && composing || typeof unsaved !== 'undefined' && unsaved) return
    const title = nameOf(n), session = makeDocument(n, true)
    const host = node('div', 'reader-print-host')
    host.id = 'notePrint'
    host.setAttribute('aria-hidden', 'true')
    host.inert = true
    host.append(session.root)
    document.body.append(host)
    job = {session, host}
    const preparing = ui('正在准备 PDF…', 'Preparing PDF…')
    try {
      toast(preparing)
      if (!await session.all()) {
        if (!session.signal.aborted) toast(ui('部分图片不可用，请获取原件后重试。', 'Some images are unavailable. Retrieve the originals and try again.'))
        return
      }
      await document.fonts?.ready
      if (session.signal.aborted) return
      if ($('#toast').textContent === preparing) $('#toast').hidden = true
      if (typeof window.tipoPrintDocument !== 'function') throw Error()
      const cancelled = new Promise(resolve => session.signal.addEventListener('abort', resolve, {once: true}))
      await Promise.race([window.tipoPrintDocument(title), cancelled])
    } catch {
      if (!session.signal.aborted) toast(ui('PDF 导出未完成，请重试。', 'PDF export did not finish. Try again.'))
    } finally {
      if ($('#toast').textContent === preparing) $('#toast').hidden = true
      session.dispose()
      host.remove()
      if (job?.session === session) job = undefined
    }
  }
  function reset() { choices.clear(); sync(null) }
  window.noteReader = {sync, open, style, print, reset, makeDocument, imageSession,
    effectiveStyle, mode: () => selectedMode, busy: () => !!job || !!window.anthology?.busy()}
})()
