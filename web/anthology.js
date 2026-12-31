'use strict';
(() => {
  const graph = () => window.pageGraph
  const reader = () => window.noteReader
  let job

  function element(tag, className, value) {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (value != null) el.textContent = value
    return el
  }
  function button(label, handler, glyph) {
    const el = element('button', 'anthology-button')
    el.type = 'button'
    if (glyph) el.innerHTML = icon(glyph)
    el.append(element('span', '', label))
    el.onclick = handler
    return el
  }
  function entries(id) {
    return [...new Set(graph()?.walk(id) || [])].flatMap(pageId => {
      const note = get(pageId)
      return note?.kind === 'note' && !note.trash ? [{id:pageId, note}] : []
    })
  }
  function key(id) {
    return entries(id).map(({id, note}) => [id, note, reader().effectiveStyle(note,id), graph().year(id)])
  }
  function sameKey(a,b) {
    return !!a && a.length === b.length && a.every((row,i) => row.every((v,j) => v === b[i][j]))
  }
  function collectionRoot(id) {
    const root = graph()?.root(id)
    return root && graph().isCollection(root) ? root : ''
  }
  function navigationKey(id) {
    const root = collectionRoot(id)
    return root ? JSON.stringify(entries(root).map(({id,note}) => [id,note.title,graph().parent(id)])) : ''
  }
  function open(id, mode) {
    if (!get(id) || get(id).trash) return
    if (current !== id) graph().open(id, 'read')
    if (current === id) reader().open(mode)
  }
  function menuFor(anchor,id) {
    if (!graph()?.isCollection(id)) return
    menu(anchor, [
      ['folder', ui('查看目录','Open contents'), () => open(id,'contents')],
      ['book', ui('逐篇阅读','Read this page'), () => open(id,'read')],
      ['note', ui('连续阅读全部页面','Read all pages continuously'), () => open(id,'continuous')],
      null,
      ['download', ui('导出文集 PDF','Export collection PDF'), () => print(id)],
      ['download', ui('导出文集 Markdown','Export collection Markdown'), () => markdown(id)],
      ['download', ui('导出文集备份','Export collection backup'), () => graph().backup(id)]
    ])
  }
  function toolbar(rootId,mode) {
    const bar = element('div','reader-chrome anthology-toolbar')
    if (mode === 'continuous') bar.append(button(ui('返回目录','Contents'), () => open(rootId,'contents'), 'back'))
    else bar.append(button(ui('阅读全部','Read all'), () => open(rootId,'continuous'), 'book'))
    bar.append(button(ui('导出文集','Export collection'), event => menuFor(event.currentTarget,rootId), 'download'))
    return bar
  }
  function cover(rootId,note,forPrint) {
    const root = element('header','anthology-cover')
    const media = (note.files || []).find(f => f.id === note.cover && isPhoto(f))
    const map = new Map()
    if (media) {
      const img = element('img','anthology-art')
      img.dataset.file = media.id
      img.alt = media.name
      root.append(img)
      map.set(media.id,media)
    }
    const year = graph().year(rootId)
    const title = element('h1','anthology-title',nameOf(note))
    if (note.icon) root.append(element('span','anthology-icon',note.icon))
    root.append(title)
    const count = Math.max(0,entries(rootId).length - 1)
    const label = ui(count+' 篇子页面', count+' '+(count === 1 ? 'page' : 'pages'))
    root.append(element('p','anthology-meta', [year,label].filter(Boolean).join(' · ')))
    return {...reader().imageSession(root,map), root}
  }
  function rootPageHasContent(note) {
    return !!(summary(note).text || /<(?:img|input|table|details)\b/i.test(note.html) ||
      note.link || (note.files || []).some(file => isPhoto(file) && file.id !== note.cover))
  }
  function toc(rootId,rows,forPrint) {
    const root = element('nav','anthology-toc')
    root.setAttribute('aria-label',ui('目录','Contents'))
    root.append(element('h2','',ui('目录','Contents')))
    const byParent = new Map()
    for (const row of rows.slice(1)) {
      const parent = graph().parent(row.id)
      if (!byParent.has(parent)) byParent.set(parent,[])
      byParent.get(parent).push(row)
    }
    function makeList(parent,seen) {
      const list = element('ol')
      for (const {id,note} of byParent.get(parent) || []) {
        if (seen.has(id)) continue
        seen.add(id)
        const item = element('li')
        const label = [note.icon,nameOf(note)].filter(Boolean).join(' ')
        if (forPrint) item.append(element('span','anthology-toc-label',label))
        else item.append(button(label, () => open(id, 'read')))
        if (byParent.has(id)) item.append(makeList(id,seen))
        list.append(item)
      }
      return list
    }
    const list = element('ol')
    const parent = element('li')
    const title = ui('文集首页','Collection page')+' · '+nameOf(rows[0].note)
    if (forPrint) parent.append(element('span','anthology-toc-label',title))
    else parent.append(button(title, () => open(rootId,'read')))
    if (!forPrint || rootPageHasContent(rows[0].note)) list.append(parent)
    const nested = makeList(rootId,new Set([rootId]))
    list.append(...nested.children)
    root.append(list)
    return root
  }
  function adjacent(rootId, id, rows, navigate) {
    const nav = element('nav','anthology-adjacent')
    nav.setAttribute('aria-label',ui('篇章导航','Chapter navigation'))
    const i = rows.findIndex(row => row.id === id)
    const previous = rows[i-1], next = rows[i+1]
    if (previous) nav.append(button(ui('上一章','Previous')+' · '+nameOf(previous.note), () => navigate(previous.id)))
    nav.append(button(ui('返回目录','Contents'), () => open(rootId,'contents')))
    if (next) nav.append(button(ui('下一章','Next')+' · '+nameOf(next.note), () => navigate(next.id)))
    return nav
  }
  function addNavigation(id, root, chrome) {
    const rootId = collectionRoot(id)
    if (!rootId) return
    chrome.prepend(button(ui('文集目录','Collection contents'), () => open(rootId,'contents'), 'back'))
    root.append(adjacent(rootId,id,entries(rootId),id => open(id,'read')))
  }
  function combined(rootId, mode, forPrint = false) {
    const rows = entries(rootId)
    const root = element('div',forPrint ? 'anthology-print' : 'anthology-reading')
    const sessions = []
    const chapters = new Map()
    if (!rows.length) return {root, start(){}, dispose(){}, all: async () => false}
    const front = cover(rootId,rows[0].note,forPrint)
    sessions.push(front)
    const opening = element('section','anthology-opening reader-sheet reader-default')
    opening.append(front.root)
    if (mode === 'contents' || forPrint) opening.append(toc(rootId,rows,forPrint))
    if (!forPrint) root.append(toolbar(rootId,mode))
    root.append(opening)
    if (mode === 'continuous') {
      const go = id => {
        const chapter = chapters.get(id)
        chapter?.scrollIntoView({block:'start'})
        chapter?.focus({preventScroll:true})
      }
      const readable = !rootPageHasContent(rows[0].note) ? rows.slice(1) : rows
      for (const {id,note} of readable) {
        const session = reader().makeDocument(note,forPrint,id,id === rootId)
        sessions.push(session)
        session.root.classList.add('anthology-chapter')
        session.root.dataset.chapter = id
        if (!forPrint) {
          session.root.tabIndex = -1
          session.root.append(adjacent(rootId,id,readable,go))
        }
        chapters.set(id,session.root)
        root.append(session.root)
      }
    }
    return {
      root,
      start: () => sessions.forEach(session => session.start()),
      dispose: () => sessions.forEach(session => session.dispose()),
      async all() {
        for (const session of sessions) if (!await session.all()) return false
        return true
      }
    }
  }
  function readyToExport(id) {
    return !job && !reader().busy() && !composing && !unsaved && graph()?.isCollection(id)
  }
  function reset() {
    if (!job) return
    job.abort.abort()
    job.dispose?.()
    job.host?.remove()
  }
  async function print(id) {
    if (!readyToExport(id)) return
    const heading = nameOf(get(id))
    const session = combined(id,'continuous',true)
    const host = element('div','reader-print-host')
    host.id = 'notePrint'
    host.dataset.anthology = 'true'
    host.dataset.native = String(window.tipoNativePDF === true && !!window.webkit?.messageHandlers?.tipoLogin)
    host.inert = true
    host.setAttribute('aria-hidden','true')
    host.append(session.root)
    const abort = new AbortController()
    job = {abort,host,dispose:session.dispose}
    document.body.append(host)
    const preparing = ui('正在准备文集 PDF…','Preparing collection PDF…')
    try {
      toast(preparing)
      if (!await session.all()) {
        if (!abort.signal.aborted) toast(ui('部分图片不可用，请获取原件后重试。','Some images are unavailable. Retrieve the originals and try again.'))
        return
      }
      await document.fonts?.ready
      if (abort.signal.aborted) return
      if ($('#toast').textContent === preparing) $('#toast').hidden = true
      await Promise.race([
        window.tipoPrintDocument(heading),
        new Promise(resolve => abort.signal.addEventListener('abort',resolve,{once:true}))
      ])
    } catch {
      if (!abort.signal.aborted) toast(ui('PDF 导出未完成，请重试。','PDF export did not finish. Try again.'))
    } finally {
      if ($('#toast').textContent === preparing) $('#toast').hidden = true
      session.dispose()
      host.remove()
      job = undefined
    }
  }
  const escapeMarkdown = text => String(text).replace(/[\\`*_{}\[\]<>#+.!|~]/g,'\\$&')
  const dataURL = blob => new Promise((resolve,reject) => {
    const file = new FileReader()
    file.onload = () => resolve(file.result)
    file.onerror = reject
    file.readAsDataURL(blob)
  })
  function serialize(node,level) {
    if (node.nodeType === 3) return escapeMarkdown(node.nodeValue)
    if (node.nodeType !== 1) return ''
    const tag = node.localName
    if (node.hasAttribute('style') || ['details','table','u','mark','img'].includes(tag)) return node.outerHTML
    const value = () => [...node.childNodes].map(n => serialize(n,level)).join('')
    if (tag === 'br') return '  \n'
    if (tag === 'p' || tag === 'div') return value()+'\n\n'
    if (/^h[1-6]$/.test(tag)) return '#'.repeat(Math.min(6,level+Number(tag[1])-1))+' '+value()+'\n\n'
    if (tag === 'b' || tag === 'strong') return '**'+value()+'**'
    if (tag === 'i' || tag === 'em') return '*'+value()+'*'
    if (tag === 's' || tag === 'strike') return '~~'+value()+'~~'
    if (tag === 'input') return '- ['+(node.checked?'x':' ')+'] '
    if (tag === 'a') return '['+value()+'](<'+node.href+'>)'
    if (tag === 'blockquote') return value().trimEnd().split('\n').map(line => '> '+line).join('\n')+'\n\n'
    if (tag === 'pre' || tag === 'code') {
      const raw = node.textContent
      const ticks = '`'.repeat(Math.max(tag === 'pre' ? 3 : 1,...[...raw.matchAll(/`+/g)].map(m => m[0].length+1)))
      return tag === 'pre' ? ticks+'\n'+raw+'\n'+ticks+'\n\n' : ticks+' '+raw+' '+ticks
    }
    // HTML lists preserve nesting, numbering, tasks and formatted list items.
    if (tag === 'ul' || tag === 'ol') return node.outerHTML+'\n\n'
    return value()
  }
  async function bodyMarkdown(note,level,signal) {
    const body = document.createElement('div')
    body.innerHTML = clean(note.html,true)
    const photos = (note.files || []).filter(isPhoto)
    const used = new Set()
    const urls = new Map()
    async function source(file) {
      if (urls.has(file.id)) return urls.get(file.id)
      const blob = await lib.files.read(file)
      const mime = await rasterMime(blob)
      if (!mime || signal.aborted) throw Error()
      const url = await dataURL(blob.slice(0,blob.size,mime))
      urls.set(file.id,url)
      return url
    }
    for (const img of body.querySelectorAll('img[data-file]')) {
      const file = photos.find(item => item.id === img.dataset.file && item.name === img.alt && !used.has(item)) ||
        photos.find(item => item.id === img.dataset.file && !used.has(item)) ||
        photos.find(item => item.id === img.dataset.file)
      if (!file) throw Error()
      used.add(file)
      img.src = await source(file)
      img.removeAttribute('data-file')
    }
    for (const file of photos) if (!used.has(file)) {
      const img = element('img')
      img.alt = file.name
      img.src = await source(file)
      body.append(img)
    }
    const files = (note.files || []).filter(file => !isPhoto(file))
    const attachmentList = files.length ? '\n\n**'+ui('附件','Attachments')+'**\n\n'+files.map(file => '- '+escapeMarkdown(file.name)).join('\n') : ''
    return Array.from(body.childNodes).map(n => serialize(n,level)).join('') + attachmentList
  }
  async function markdown(id) {
    if (!readyToExport(id)) return
    const abort = new AbortController()
    job = {abort}
    try {
      toast(ui('正在准备文集 Markdown…','Preparing collection Markdown…'))
      const rows = entries(id)
      if (!rows.length) return
      const depth = new Map(rows.map(({id:pageId}) => [pageId,Math.max(0,graph().ancestors(pageId).indexOf(id) < 0 ? 0 : graph().ancestors(pageId).length - graph().ancestors(pageId).indexOf(id))]))
      const title = nameOf(rows[0].note)
      const output = ['# '+escapeMarkdown(title), '## '+ui('目录','Contents'), ...rows.map(({id,note}) => '  '.repeat(depth.get(id))+'- '+escapeMarkdown(nameOf(note)))]
      output.push('')
      for (const {id:pageId,note} of rows) {
        const level = Math.min(6,2+depth.get(pageId))
        const heading = pageId === id ? ui('文集首页','Collection page') : nameOf(note)
        output.push('#'.repeat(level)+' '+escapeMarkdown(heading),'')
        if (note.link && urlOf(note.link)) output.push('<'+urlOf(note.link)+'>','')
        output.push(await bodyMarkdown(note,Math.min(6,level+1),abort.signal),'')
        if (abort.signal.aborted) return
      }
      download(filename(title).slice(0,80)+'.md',output.join('\n'),'text/markdown;charset=utf-8')
      toast(ui('文集 Markdown 已准备完成','Collection Markdown is ready'))
    } catch {
      if (!abort.signal.aborted) toast(ui('文集导出失败，请检查图片原件后重试。','Collection export failed. Check the original images and try again.'))
    } finally { job = undefined }
  }
  window.anthology = {menu: menuFor, key, sameKey, navigationKey, addNavigation,
    mount: (id,mode) => combined(id,mode), reset, busy: () => !!job, print, markdown}
})()
