'use strict';
(() => {
  const graph = () => window.pageGraph
  const styles = {
    default: ['默认', 'Default'], letter: ['书信', 'Letter'], annual: ['年终总结', 'Annual Review'],
    travel: ['旅行日记', 'Travel Journal'], tech: ['技术笔记', 'Technical Notes'], essay: ['个人随笔', 'Personal Essay']
  }
  const has = id => {
    const n = get(id)
    return n?.kind === 'note' && !n.trash && !n.demo
  }
  const path = id => [...graph().ancestors(id), id].map(k => nameOf(get(k))).join(' / ')
  const folder = n => keyFor(n)
  const yearNow = () => new Date().getFullYear()
  const blocked = () => composing || unsaved || pendingImports
  const yearFrom = value => String(value).trim() ? Number(value) : null
  const yearOK = value => value == null || Number.isInteger(value) && value >= 1 && value <= 9999
  const validStyle = value => Object.hasOwn(styles, value)
  const siblings = parent => parent ? graph().children(parent) : graph().roots().filter(id => graph().isCollection(id))
  const element = (tag, className, text) => {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (text != null) el.textContent = text
    return el
  }
  function button(className, label, glyph, onClick, text) {
    const b = element('button', className)
    b.type = 'button'
    b.title = label
    b.setAttribute('aria-label', label)
    if (glyph) b.innerHTML = icon(glyph)
    if (text != null) b.append(element('span', '', text))
    b.onclick = e => {
      e.stopPropagation()
      if (blocked()) return
      if (b.getAttribute('aria-haspopup') === 'menu' && b.getAttribute('aria-expanded') === 'true') { closeMenu(true); return }
      closeMenu()
      onClick(b)
    }
    return b
  }
  function pageIcon(n, collection) {
    const el = element('span', 'page-symbol')
    el.setAttribute('aria-hidden', 'true')
    if (n.icon) el.textContent = n.icon
    else el.innerHTML = icon(collection ? 'book' : 'note')
    return el
  }
  function readFold() {
    try {
      const value = JSON.parse(localStorage.getItem('tipo-page-folded') || '[]')
      return new Set(Array.isArray(value) ? value : [])
    } catch { return new Set() }
  }
  const folded = readFold()
  function saveFold() {
    try { localStorage.setItem('tipo-page-folded', JSON.stringify([...folded])) } catch {}
  }
  function unfold(id) {
    for (const k of [...graph().ancestors(id), id]) folded.delete(k)
    saveFold()
  }
  function openPage(id, mode) {
    if (!has(id) || blocked()) return
    cancelSelection()
    unfold(id)
    graph().open(id, mode)
  }
  function newChild(id) {
    if (!availableNote(id) || !has(id) || blocked()) return
    const parent = get(id), child = crypto.randomUUID()
    const n = {...blank(folder(parent)), parentPageId: id, sortOrder: graph().appendOrder(id)}
    lib.save(child, n)
    collect()
    unfold(id)
    openPage(child, 'edit')
    $('#title')?.focus()
  }
  function drawNav() {
    const nav = $('#nav')
    if (!nav || !graph()) return
    nav.querySelector('.page-tree')?.remove()
    const roots = graph().roots().filter(id => graph().isCollection(id))
    if (!roots.length) return
    const section = element('section', 'page-tree')
    const heading = element('div', 'group page-tree-heading', ui('页面与文集', 'Pages & collections'))
    heading.dataset.pageRootDrop = ''
    heading.append(button('icon', ui('新建文集', 'New collection'), 'plus', newCollection))
    section.append(heading)
    const activeAncestors = new Set(graph().ancestors(current))
    const stack = roots.slice().reverse().map(id => [id, 0])
    while (stack.length) {
      const [id, depth] = stack.pop(), n = get(id)
      if (!has(id)) continue
      const kids = graph().children(id)
      const expanded = !folded.has(id)
      const row = element('div', 'page-tree-row')
      row.dataset.pageDrop = id
      row.style.setProperty('--page-indent', Math.min(depth * 13, 78) + 'px')
      if (activeAncestors.has(id)) row.classList.add('page-tree-ancestor')
      if (kids.length) {
        const toggle = button('page-tree-toggle', (expanded ? ui('折叠 ', 'Collapse ') : ui('展开 ', 'Expand ')) + nameOf(n), 'down', () => {
          if (expanded) folded.add(id); else folded.delete(id)
          saveFold()
          drawNav()
          nav.querySelector('.page-tree-row[data-page-drop="' + CSS.escape(id) + '"] .page-tree-toggle')?.focus({preventScroll: true})
        })
        toggle.setAttribute('aria-expanded', String(expanded))
        row.append(toggle)
      } else row.append(element('span', 'page-tree-toggle-space'))
      const title = button('page-tree-title' + (current === id ? ' selected' : ''), nameOf(n), null, () => openPage(id))
      title.dataset.pageDrag = id
      title.draggable = true
      if (current === id) title.setAttribute('aria-current', 'page')
      title.append(pageIcon(n, graph().isCollection(id)), element('span', 'ellipsis', nameOf(n)))
      row.append(title)
      const more = button('icon page-tree-more', ui('更多操作', 'More actions') + ' · ' + nameOf(n), 'more', anchor => noteMenu(anchor, id))
      more.setAttribute('aria-haspopup', 'menu')
      more.setAttribute('aria-expanded', 'false')
      row.append(more)
      section.append(row)
      if (expanded) for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], depth + 1])
    }
    const tags = nav.querySelector('.tag-heading')
    if (tags) tags.before(section)
    else nav.append(section)
  }
  function drawList() {
    if (!graph()) return
    for (const row of $('#list')?.querySelectorAll('.noterow .row[data-id]') || []) {
      const id = row.dataset.id
      if (!has(id)) continue
      row.dataset.pageDrag = id
      row.closest('.noterow').dataset.pageDrop = id
      row.draggable = true
      const n = get(id), heading = row.querySelector('.heading')
      if (heading && !heading.querySelector('.page-list-symbol') && (n.icon || graph().isCollection(id) || graph().parent(id))) {
        const mark = pageIcon(n, graph().isCollection(id))
        mark.classList.add('page-list-symbol')
        heading.prepend(mark)
      }
    }
    refreshSelection()
  }
  // The open note and the selection have separate state. A plain click
  // still opens a note, while selection gestures leave the editor alone.
  const selectedNotes = new Set()
  let selectionAnchor = '', selectingNotes = false, explicitSelection = false
  let selectionFilter, selectionQuery
  const noteRows = () => [...$('#list').querySelectorAll('.row[data-id]')].filter(row => has(row.dataset.id))
  function selectionBar() {
    let bar = $('#listPane .note-selection')
    if (bar) return bar
    bar = element('div', 'note-selection')
    const count = element('span', 'note-selection-count')
    count.setAttribute('role', 'status')
    const move = button('note-selection-move', '', 'folder', selectionMoveMenu, '')
    move.setAttribute('aria-haspopup', 'menu')
    move.setAttribute('aria-expanded', 'false')
    const cancel = element('button', 'note-selection-cancel')
    cancel.type = 'button'
    cancel.onclick = () => cancelSelection(true)
    bar.append(count, move, cancel)
    $('#listPane header').after(bar)
    return bar
  }
  function refreshSelection() {
    if (selectionFilter !== filter || selectionQuery !== query) {
      endNoteDrag()
      selectedNotes.clear()
      selectionAnchor = ''
      selectingNotes = explicitSelection = false
      selectionFilter = filter; selectionQuery = query
    }
    let bar = $('#listPane .note-selection')
    if (!selectingNotes && !bar && !dragFromList) {
      if (selectionAnchor && (!has(selectionAnchor) || !$('#list .row[data-id="'+CSS.escape(selectionAnchor)+'"]'))) selectionAnchor = ''
      return
    }
    const rows = noteRows(), visibleIds = new Set(rows.map(row => row.dataset.id))
    if (dragFromList && dragged.some(id => !visibleIds.has(id))) endNoteDrag()
    for (const id of selectedNotes) if (!visibleIds.has(id)) selectedNotes.delete(id)
    if (!visibleIds.has(selectionAnchor)) selectionAnchor = ''
    if (!rows.length || !selectedNotes.size && !explicitSelection) selectingNotes = explicitSelection = false
    for (const row of $('#list').querySelectorAll('.row[data-id]')) {
      if (selectingNotes && visibleIds.has(row.dataset.id)) row.setAttribute('aria-pressed', String(selectedNotes.has(row.dataset.id)))
      else row.removeAttribute('aria-pressed')
    }
    if (!selectingNotes) {
      if (bar?.contains(menuOrigin)) closeMenu()
      bar?.remove()
      return
    }
    bar = bar || selectionBar()
    bar.querySelector('.note-selection-count').textContent = ui('已选 '+selectedNotes.size+' 篇', selectedNotes.size+' selected')
    const move = bar.querySelector('.note-selection-move'), cancel = bar.querySelector('.note-selection-cancel')
    move.querySelector('span').textContent = move.title = ui('移动', 'Move')
    move.setAttribute('aria-label', ui('移动到文件夹', 'Move to folder'))
    move.disabled = !selectedNotes.size
    cancel.textContent = ui('取消', 'Cancel')
  }
  function cancelSelection(restoreFocus = false) {
    const wasSelecting = selectingNotes || !!dragged.length
    const focus = selectionAnchor && $('#list .row[data-id="'+CSS.escape(selectionAnchor)+'"]')
    endNoteDrag()
    selectingNotes = explicitSelection = false
    selectedNotes.clear()
    selectionAnchor = ''
    refreshSelection()
    if (restoreFocus && wasSelecting) (focus || $('#list .row.current'))?.focus({preventScroll: true})
    return wasSelecting
  }
  function selectMenuItem(anchor, id) {
    if (!anchor?.closest('#list .noterow') || !has(id)) return null
    return ['check', ui('多选笔记', 'Select notes'), () => {
      if (!noteRows().some(row => row.dataset.id === id)) return
      selectingNotes = explicitSelection = true
      selectedNotes.add(id)
      selectionAnchor = id
      refreshSelection()
    }]
  }
  function listStepMenu(anchor, id) {
    if (!anchor?.closest('#list .noterow') || !has(id) || !graph()) return []
    return [-1, 1].filter(direction => graph().listStep(id, direction)).map(direction => [
      direction < 0 ? 'folderUp' : 'folderDown',
      direction < 0 ? ui('上移', 'Move up') : ui('下移', 'Move down'),
      () => {
        if (!graph().listStep(id, direction, true)) toast(ui('排序未完成，请重试', 'Could not reorder. Try again.'))
      }
    ])
  }
  function handleListClick(e, row) {
    if (!row?.matches('#list .row[data-id]')) return false
    const id = row.dataset.id, multiple = e.metaKey || e.ctrlKey
    if (!has(id)) {
      if (multiple || e.shiftKey || explicitSelection) { e.preventDefault(); return true }
      cancelSelection(); return false
    }
    if (!multiple && !e.shiftKey && !explicitSelection) {
      cancelSelection()
      selectionAnchor = id
      return false
    }
    e.preventDefault()
    if (!selectingNotes && selectionAnchor && selectionAnchor !== id) selectedNotes.add(selectionAnchor)
    selectingNotes = true
    if (e.shiftKey) {
      const ids = noteRows().map(row => row.dataset.id)
      const start = ids.indexOf(selectionAnchor), end = ids.indexOf(id)
      if (!multiple) selectedNotes.clear()
      if (start < 0) { selectedNotes.add(id); selectionAnchor = id }
      else for (const k of ids.slice(Math.min(start,end),Math.max(start,end)+1)) selectedNotes.add(k)
    } else {
      if (selectedNotes.has(id)) selectedNotes.delete(id)
      else selectedNotes.add(id)
      selectionAnchor = id
    }
    refreshSelection()
    return true
  }
  function selectionMoveMenu(anchor) {
    const ids = [...selectedNotes]
    if (!ids.length) return
    menu(anchor, [...tree.order,'inbox'].map(book => ['folder', bookPath(book), () => {
      // A background redraw may have changed which rows are selectable while
      // the menu was open. Never perform a different selection's move.
      if (ids.length !== selectedNotes.size || ids.some(id => !selectedNotes.has(id))) {
        toast(ui('选择已更新，请重试', 'Selection changed. Try again.')); return
      }
      if (graph().moveToFolder(ids,book) && !cancelSelection(true)) $('#list .row.current')?.focus({preventScroll: true})
    }]))
  }
  function choice(label, name, entries, selected) {
    return '<label>' + esc(label) + '<select name="' + name + '">' +
      entries.map(([value, text]) => '<option value="' + esc(value) + '"' + (String(value) === String(selected ?? '') ? ' selected' : '') + '>' + esc(text) + '</option>').join('') + '</select></label>'
  }
  function styleChoice(label, name, selected) {
    return choice(label, name, [['', ui('继承', 'Inherit')], ...Object.entries(styles).map(([key, titles]) => [key, ui(...titles)])], selected)
  }
  const yearField = value => field(ui('年份（选填）', 'Year (optional)'), 'year', value ?? '', 4, 'type="number" min="1" max="9999" step="1" inputmode="numeric"')
  function properties(id) {
    const n = availableNote(id)
    if (!n || !has(id)) return
    const covers = (n.files || []).filter(isPhoto).map(f => [f.id, f.name])
    ask(ui('页面属性', 'Page properties'),
      field(ui('图标（Emoji 或简短符号）', 'Icon (emoji or short symbol)'), 'icon', n.icon || '', 12) +
      yearField(n.year) + choice(ui('封面（本页图片附件）', 'Cover (image attached to this page)'), 'cover', [['', ui('无', 'None')], ...covers], n.cover) +
      styleChoice(ui('阅读样式', 'Reading style'), 'readingStyle', n.readingStyle) +
      styleChoice(ui('子页面默认阅读样式', 'Default reading style for subpages'), 'childStyle', n.childStyle) +
      choice(ui('显示为文集', 'Show as collection'), 'collection', [['', ui('自动（有子页面时）', 'Automatic (when subpages exist)')], ['yes', ui('始终', 'Always')]], n.collection ? 'yes' : '') +
      choice(ui('结构模板', 'Structure template'), 'template', [['', ui('普通页面', 'Regular page')], ['yes', ui('可复用模板', 'Reusable template')]], n.template ? 'yes' : ''),
      ui('保存', 'Save'), data => {
        const latest = availableNote(id)
        if (!latest || !has(id)) return
        const year = yearFrom(data.year)
        if (!yearOK(year) || data.cover && !(latest.files || []).some(f => isPhoto(f) && f.id === data.cover)) {
          toast(ui('请选择有效的年份或图片', 'Choose a valid year or image.')); return false
        }
        if (year && latest.seriesId && seriesMembers(id).some(k => k !== id && get(k).year === year)) {
          toast(ui('系列中已有这个年份', 'This series already has that year.')); return false
        }
        const next = {...latest}
        const values = {year, icon: data.icon.trim(), cover: data.cover, readingStyle: data.readingStyle,
          childStyle: data.childStyle, collection: data.collection === 'yes', template: data.template === 'yes'}
        for (const [key, value] of Object.entries(values)) {
          if (value) next[key] = value
          else delete next[key]
        }
        lib.save(id, next)
        draw()
      })
  }
  function moveDialog(id) {
    if (!availableNote(id) || !has(id)) return
    const forbidden = new Set(graph().walk(id))
    const candidates = graph().roots().flatMap(root => graph().walk(root)).filter(k => !forbidden.has(k) && has(k))
    const currentParent = graph().parent(id)
    ask(ui('移动页面', 'Move page'), choice(ui('移动到', 'Move to'), 'parent',
      [['', ui('顶层 · 保留文件夹', 'Top level · Keep folder')], ...candidates.map(k => [k, path(k) + ' · ' + bookPath(folder(get(k)))])], currentParent),
      ui('移动', 'Move'), data => {
        if (data.parent === currentParent) return
        if (!graph().move(id, data.parent)) { toast(ui('不能移动到这个页面，请重试', 'Cannot move to that page. Try again.')); return false }
        if (data.parent) unfold(data.parent)
        drawNav()
      })
  }
  function moveSibling(id, direction) {
    const parent = graph().parent(id), list = siblings(parent), index = list.indexOf(id)
    if (index < 0 || index + direction < 0 || index + direction >= list.length) return
    const before = direction < 0 ? list[index - 1] : list[index + 2] || ''
    if (!graph().move(id, parent, before)) toast(ui('排序未完成，请重试', 'Could not reorder. Try again.'))
  }
  function seriesMembers(id) {
    const root = graph().root(id) || id, source = get(root)
    if (!source?.seriesId) return [root]
    return graph().roots().filter(k => get(k)?.seriesId === source.seriesId)
      .sort((a, b) => (get(a).year || 0) - (get(b).year || 0) || nameOf(get(a)).localeCompare(nameOf(get(b)), language))
  }
  function folderChoice(selected) {
    return '<label>' + esc(ui('文件夹', 'Folder')) + '<select name="book">' + folderOptions(selected) + '</select></label>'
  }
  function createRoot(title, book, year, extra = {}) {
    const id = crypto.randomUUID()
    const n = {...blank(book), title, sortOrder: graph().appendOrder(''), ...extra}
    if (year) n.year = year
    lib.save(id, n)
    collect()
    openPage(id, 'edit')
    return id
  }
  function newCollection() {
    ask(ui('新建文集', 'New collection'),
      field(ui('名称', 'Name'), 'title', '', 300, 'required') + yearField(yearNow()) +
      folderChoice(books[filter] ? filter : 'inbox') + styleChoice(ui('阅读样式', 'Reading style'), 'readingStyle') +
      styleChoice(ui('子页面默认阅读样式', 'Default reading style for subpages'), 'childStyle'),
      ui('创建', 'Create'), data => {
        const year = yearFrom(data.year), title = data.title.trim()
        if (!title || !yearOK(year) || !Object.hasOwn(books, data.book)) return false
        const extra = {collection: true, seriesId: crypto.randomUUID()}
        if (validStyle(data.readingStyle)) extra.readingStyle = data.readingStyle
        if (validStyle(data.childStyle)) extra.childStyle = data.childStyle
        createRoot(title, data.book, year, extra)
      })
  }
  function titleForYear(title, from, to) {
    if (!to || !from || from === to) return title
    return title.replace(new RegExp('(^|[^0-9])' + from + '(?=[^0-9]|$)', 'g'), (_, prefix) => prefix + to)
  }
  // A structural copy never duplicates body, attachments, cover, tags or links.
  function copyStructure(sourceId, options) {
    if (!has(sourceId) || blocked()) return false
    const ids = graph().walk(sourceId)
    const old = get(sourceId), fromYear = graph().year(sourceId)
    const mapping = new Map(ids.map(id => [id, crypto.randomUUID()]))
    const copies = []
    for (const [index, id] of ids.entries()) {
      const n = get(id)
      if (!has(id)) return false
      const copy = blank(options.book)
      copy.title = index === 0 ? options.title : titleForYear(n.title, fromYear, options.year)
      copy.sortOrder = index === 0 ? graph().appendOrder('') : Number.isFinite(n.sortOrder) ? n.sortOrder : index
      if (index > 0) {
        copy.parentPageId = mapping.get(graph().parent(id))
        if (!copy.parentPageId) return false
      } else {
        if (graph().isCollection(sourceId)) copy.collection = true
        if (options.seriesId) copy.seriesId = options.seriesId
      }
      for (const key of ['icon','readingStyle','childStyle','collection']) if (n[key]) copy[key] = n[key]
      if (index === 0) {
        const inherited = graph().style(sourceId)
        if (validStyle(inherited)) {
          if (!copy.readingStyle) copy.readingStyle = inherited
          if (!copy.childStyle) copy.childStyle = inherited
        }
      }
      if (index === 0 && options.year) copy.year = options.year
      else if (index && n.year) copy.year = options.year && n.year === fromYear ? options.year : n.year
      // Persist only after the entire tree is valid.
      copies.push([mapping.get(id), copy])
    }
    if (options.joinSeries && !old.seriesId) lib.save(sourceId, {...old, seriesId: options.seriesId})
    for (const [id, n] of copies) lib.save(id, n)
    collect()
    openPage(mapping.get(sourceId), 'edit')
    toast(ui('页面结构已创建', 'Page structure created.'))
    return true
  }
  function copyYear(id) {
    id = graph().root(id) || id
    if (!availableNote(id) || !has(id)) return
    const n = get(id), originalYear = graph().year(id), nextYear = originalYear ? Math.min(9999, originalYear + 1) : yearNow()
    ask(ui('复制到新年份', 'Copy to a new year'),
      field(ui('年份', 'Year'), 'year', nextYear, 4, 'type="number" min="1" max="9999" required step="1" inputmode="numeric"') +
      field(ui('名称', 'Name'), 'title', titleForYear(nameOf(n), originalYear, nextYear), 300, 'required') +
      '<p>' + esc(ui('将复制页面和所有子页面的标题、层级、顺序和阅读样式。新文集的正文及附件为空。', 'Copies page and subpage titles, hierarchy, order and reading styles. The new collection has empty bodies and attachments.')) + '</p>',
      ui('创建', 'Create'), data => {
        const year = yearFrom(data.year), title = data.title.trim(), latest = availableNote(id)
        if (!latest || !has(id)) return
        if (!title || !year || !yearOK(year)) return false
        if (seriesMembers(id).some(k => graph().year(k) === year)) {
          toast(ui('该系列已有这个年份', 'That year already exists in this series.')); return false
        }
        return copyStructure(id, {title, year, book: folder(latest), seriesId: latest.seriesId || crypto.randomUUID(), joinSeries: true})
      })
    const input = $('#form [name="year"]'), titleInput = $('#form [name="title"]')
    if (input && titleInput) input.addEventListener('input', () => {
      if (!titleInput.dataset.edited) titleInput.value = titleForYear(nameOf(n), originalYear, yearFrom(input.value))
    })
    titleInput?.addEventListener('input', () => { titleInput.dataset.edited = 'yes' })
  }
  function templates() {
    return graph().roots().flatMap(id => graph().walk(id)).filter(id => has(id) && get(id).template)
  }
  function useTemplate() {
    const choices = templates()
    if (!choices.length) { toast(ui('先将一个页面设为结构模板', 'Mark a page as a reusable structure template first.')); return }
    ask(ui('使用结构模板', 'Use a structure template'),
      choice(ui('选择模板', 'Choose template'), 'source', choices.map(id => [id, path(id)]), choices[0]) +
      field(ui('新页面名称', 'New page name'), 'title', nameOf(get(choices[0])), 300, 'required') +
      yearField(graph().year(choices[0])) + folderChoice(books[filter] ? filter : 'inbox') +
      '<p>' + esc(ui('仅复制页面结构、标题、图标和样式，正文及附件为空。', 'Copies only page structure, titles, icons and styles, with empty bodies and attachments.')) + '</p>',
      ui('创建', 'Create'), data => {
        const year = yearFrom(data.year), title = data.title.trim()
        if (!title || !yearOK(year) || !has(data.source) || !get(data.source).template || !Object.hasOwn(books, data.book)) return false
        return copyStructure(data.source, {title, year, book: data.book, seriesId: graph().isCollection(data.source) ? crypto.randomUUID() : ''})
      })
    const source = $('#form [name="source"]')
    if (source) source.addEventListener('change', () => {
      const n = get(source.value)
      if (!n) return
      $('#form [name="title"]').value = nameOf(n)
      $('#form [name="year"]').value = graph().year(source.value) || ''
    })
  }
  function toggleTemplate(id) {
    const n = availableNote(id)
    if (!n || !has(id)) return
    const next = {...n}
    if (n.template) delete next.template
    else next.template = true
    lib.save(id, next)
    draw()
    toast(n.template ? ui('已取消结构模板', 'Structure template removed.') : ui('已保存为结构模板', 'Saved as a reusable structure template.'))
  }
  function menuItems(id, anchor) {
    if (!has(id) || !graph()) return []
    const n = get(id), parent = graph().parent(id), list = siblings(parent), ix = list.indexOf(id)
    const items = [
      ['plus', ui('新建子页面', 'New subpage'), () => newChild(id)],
      ['folder', ui('移动到页面…', 'Move to page…'), () => moveDialog(id)],
      ['settings', ui('页面属性…', 'Page properties…'), () => properties(id)]
    ]
    if (parent || graph().isCollection(id) && !anchor?.closest('#list .noterow')) {
      if (ix > 0) items.push(['sort', ui('上移一位', 'Move up'), () => moveSibling(id, -1)])
      if (ix >= 0 && ix < list.length - 1) items.push(['sort', ui('下移一位', 'Move down'), () => moveSibling(id, 1)])
    }
    items.push(['book', n.template ? ui('取消结构模板', 'Remove as reusable template') : ui('保存为结构模板', 'Save as reusable template'), () => toggleTemplate(id)])
    if (graph().isCollection(id) || n.year || n.seriesId) items.push(['copy', ui('复制到新年份…', 'Copy to a new year…'), () => copyYear(id)])
    return [...items, null]
  }
  function createItems() {
    const result = [['book', ui('新建空文集', 'New empty collection'), newCollection]]
    if (templates().length) result.push(['copy', ui('使用结构模板…', 'Use a structure template…'), useTemplate])
    return result
  }

  function coverFile(n) { return (n.files || []).find(f => f.id === n.cover && isPhoto(f)) }
  // The same file vault used by the editor/reader verifies original local
  // bytes. Load only near-visible covers and release object URLs on redraw.
  function mediaSession() {
    let disposed = false, running = 0
    const urls = new Set(), waiting = [], files = new Map()
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target)
        schedule(entry.target)
      }
    }, {rootMargin: '150px'}) : null
    function schedule(img) {
      if (disposed) return
      waiting.push(img)
      run()
    }
    function run() {
      while (!disposed && running < 2 && waiting.length) {
        const img = waiting.shift(), file = files.get(img)
        if (!file || !img.isConnected) continue
        running++
        load(img, file).finally(() => { running--; run() })
      }
    }
    async function load(img, file) {
      try {
        const blob = await lib.files.read(file), mime = await rasterMime(blob)
        if (!mime || disposed || !img.isConnected) return
        const url = URL.createObjectURL(new Blob([blob], {type: mime}))
        urls.add(url)
        img.onerror = () => { URL.revokeObjectURL(url); urls.delete(url); img.closest('.page-cover')?.remove() }
        img.src = url
      } catch { if (!disposed) img.closest('.page-cover')?.remove() }
    }
    return {
      mount(container, file, variant) {
        if (!file) return
        const holder = element('div', 'page-cover ' + variant), img = element('img')
        img.alt = file.name
        img.decoding = 'async'
        holder.append(img)
        files.set(img, file)
        container.append(holder)
        if (observer) observer.observe(img)
        else requestAnimationFrame(() => schedule(img))
      },
      dispose() {
        disposed = true
        observer?.disconnect()
        waiting.length = 0
        files.clear()
        for (const url of urls) URL.revokeObjectURL(url)
        urls.clear()
      }
    }
  }
  function readerKey(id, n, includeLanguage = true) {
    if (!n || n.trash || n.demo || !graph()) return ''
    const ancestors = graph().ancestors(id).map(k => [k, get(k)?.title])
    const series = seriesMembers(id).map(k => [k, get(k)?.year, get(k)?.title])
    const kids = graph().children(id).map(k => {
      const child = get(k)
      return [k, child.title, child.icon, child.cover, coverFile(child)?.name, summary(child).text.slice(0, 180), child.link, child.files?.[0]?.name, graph().children(k).length]
    })
    return JSON.stringify([id, ancestors, series, kids, n.icon, n.year, graph().year(id), n.cover, coverFile(n)?.name, n.collection, n.template, includeLanguage ? language : ''])
  }
  function pageHeader(id, n, mode, media) {
    const parents = graph().ancestors(id), series = seriesMembers(id), collection = graph().isCollection(id)
    if (!parents.length && series.length < 2 && !n.icon && !n.year && !n.cover && !collection && !n.template) return null
    const root = element('div', 'page-heading')
    const top = element('div', 'page-heading-line')
    if (parents.length) {
      const crumbs = element('nav', 'page-crumbs')
      crumbs.setAttribute('aria-label', ui('页面路径', 'Page breadcrumbs'))
      for (const parent of parents) {
        const label = nameOf(get(parent))
        crumbs.append(button('page-crumb', label, null, () => openPage(parent, mode), label), element('span', 'page-crumb-separator', '/'))
      }
      const currentLabel = element('span', 'page-current-label', ui('当前页面', 'Current page'))
      currentLabel.setAttribute('aria-current', 'page')
      crumbs.append(currentLabel)
      top.append(crumbs)
    }
    if (series.length > 1) {
      const select = element('select', 'page-year-switch')
      select.setAttribute('aria-label', ui('切换文集年份', 'Switch collection year'))
      const rootId = graph().root(id) || id
      for (const k of series) {
        const peer = get(k), option = element('option', '', peer.year ? String(peer.year) : nameOf(peer))
        option.value = k
        select.append(option)
      }
      select.value = rootId
      select.onchange = () => openPage(select.value, mode)
      top.append(select)
    }
    if (top.childElementCount) root.append(top)
    media.mount(root, coverFile(n), 'page-cover-hero')
    const traits = element('div', 'page-traits')
    if (n.icon) traits.append(element('span', 'page-heading-icon', n.icon))
    if (graph().year(id)) traits.append(element('span', 'page-trait', String(graph().year(id))))
    if (collection) traits.append(element('span', 'page-trait', ui('文集', 'Collection')))
    if (n.template) traits.append(element('span', 'page-trait', ui('结构模板', 'Structure template')))
    if (traits.childElementCount) root.append(traits)
    return root
  }
  function subpageList(id, n, mode, media) {
    const kids = graph().children(id)
    if (!kids.length && !graph().isCollection(id)) return null
    const section = element('section', 'page-subpages')
    const heading = element('div', 'page-subpages-heading')
    const label = element('h2', '', ui('子页面', 'Subpages'))
    heading.append(label)
    if (kids.length) heading.append(element('span', 'page-subpage-count', String(kids.length)))
    const add = button('page-add-subpage', ui('新建子页面', 'New subpage'), 'plus', () => newChild(id), ui('新建子页面', 'New subpage'))
    heading.append(add)
    section.append(heading)
    if (!kids.length) {
      section.append(element('p', 'page-subpage-empty', ui('这个文集还没有子页面。', 'This collection has no subpages yet.')))
      return section
    }
    const list = element('div', 'page-subpage-list')
    for (const childId of kids) {
      const child = get(childId)
      const card = element('div', 'page-subpage-card')
      card.dataset.pageDrop = childId
      const open = button('page-subpage-open', nameOf(child), null, () => openPage(childId, mode))
      open.dataset.pageDrag = childId
      open.draggable = true
      media.mount(open, coverFile(child), 'page-cover-thumb')
      const body = element('div', 'page-subpage-main')
      const title = element('div', 'page-subpage-title')
      title.append(pageIcon(child, graph().isCollection(childId)), element('span', 'ellipsis', nameOf(child)))
      const info = summary(child)
      const description = info.text.slice(0, 180) || child.link || child.files?.[0]?.name || ui('暂无内容', 'No content')
      body.append(title, element('div', 'page-subpage-summary', description))
      const count = graph().children(childId).length
      if (count) body.append(element('span', 'page-subpage-count', ui(count + ' 个子页面', count + (count === 1 ? ' subpage' : ' subpages'))))
      open.append(body)
      card.append(open)
      const more = button('icon page-card-more', ui('更多操作', 'More actions') + ' · ' + nameOf(child), 'more', anchor => noteMenu(anchor, childId))
      more.setAttribute('aria-haspopup', 'menu')
      more.setAttribute('aria-expanded', 'false')
      card.append(more)
      list.append(card)
    }
    section.append(list)
    return section
  }
  let editorKey, editorMedia
  function renderEditor(id, n) {
    if (!graph()) return
    const article = $('#scroll>article'), key = readerKey(id, n)
    if (!article) return
    if (editorKey === key) return
    editorKey = key
    editorMedia?.dispose()
    article.querySelectorAll(':scope>.page-heading,:scope>.page-subpages').forEach(el => el.remove())
    if (!key) return
    editorMedia = mediaSession()
    const header = pageHeader(id, n, 'edit', editorMedia), list = subpageList(id, n, 'edit', editorMedia)
    if (header) article.prepend(header)
    if (list) article.querySelector('#meta')?.after(list)
  }
  function renderReader(id, n, host) {
    if (!graph() || !n || n.trash || n.demo || !host) return () => {}
    const media = mediaSession()
    const header = pageHeader(id, n, 'read', media), list = subpageList(id, n, 'read', media)
    if (header) host.prepend(header)
    if (list) {
      const body = host.querySelector('.reader-body')
      if (body) body.before(list)
      else host.append(list)
    }
    return media.dispose
  }

  // Only a drag initiated on one of our note rows is handled here. Native
  // file drops and external text drops continue through the editor.
  let dragged = [], marked = null, dragPoint = null, dragFrame = 0, dragFromList = false, noteDragClick = false
  const clearDrop = () => {
    if (marked) {
      marked.removeAttribute('data-page-drop-position')
      marked.classList.remove('note-drop-target')
    }
    marked = null
  }
  const dragElement = e => e.target.closest?.('[data-page-drag]')
  function folderDropTarget(el) {
    const target = el?.closest?.('#nav .bookrow,#list [data-subfolder]')
    if (!target) return
    const book = target.dataset.subfolder || target.querySelector('[data-filter]')?.dataset.filter
    if (Object.hasOwn(books,book)) return {target, book}
  }
  function edgePosition(y, target) {
    const rect = target.getBoundingClientRect(), percent = (y - rect.top) / Math.max(1, rect.height)
    return percent < .23 ? 'before' : percent > .77 ? 'after' : ''
  }
  function lastListRow(root) {
    let last = root
    while (Number(last.nextElementSibling?.dataset.pageDepth) > 0) last = last.nextElementSibling
    return last
  }
  function listDropAction(target, position) {
    const id = target.dataset.pageDrop, after = position === 'after'
    const rootId = graph().root(id)
    const root = id === rootId ? target : $('#list .noterow[data-page-drop="'+CSS.escape(rootId)+'"]')
    if (!root) return
    const last = after ? lastListRow(root) : root
    // The bottom edge of the final subpage is also the end of its root's
    // subtree. Other subpage edges cannot turn a root into a child.
    if (id !== rootId && (!after || target !== last)) return
    if (graph().listDrop(dragged, rootId, after)) return {target: last, listTarget: rootId, position}
  }
  function dropPosition(y, target) {
    if (target.hasAttribute('data-page-root-drop')) return {parent: '', before: '', position: 'inside'}
    const id = target.dataset.pageDrop, source = dragged[0]
    if (!has(id) || id === source) return
    const ordered = graph().parent(id) || graph().isCollection(id)
    const position = ordered && edgePosition(y, target) || 'inside'
    const parent = position === 'inside' ? id : graph().parent(id)
    if (parent === source || graph().ancestors(parent).includes(source)) return
    const adjacent = siblings(parent).filter(k => k !== source)
    const index = adjacent.indexOf(id)
    const before = position === 'before' ? id : position === 'after' ? adjacent[index + 1] || '' : ''
    return {parent, before, position}
  }
  function dropAction(el,y) {
    if (!dragged.length || blocked() || !graph() || dragged.some(id => !has(id))) return
    const folder = folderDropTarget(el)
    if (folder) return folder
    const target = el?.closest?.('[data-page-drop],[data-page-root-drop]')
    if (dragFromList && target?.matches('#list .noterow') && dragged.some(id => !graph().parent(id))) {
      const position = edgePosition(y, target)
      if (position) return listDropAction(target, position)
    }
    if (dragged.length !== 1) return
    const action = target && dropPosition(y, target)
    if (action) return {target, ...action}
  }
  function markDrop(action) {
    clearDrop()
    if (!action) return
    marked = action.target
    if (action.book) marked.classList.add('note-drop-target')
    else marked.dataset.pageDropPosition = action.position
  }
  function scrollNoteDrag() {
    dragFrame = 0
    if (!dragged.length || !dragPoint) return
    const {x,y} = dragPoint, pane = document.elementFromPoint(x,y)?.closest('#nav,#list')
    if (!pane) return
    const rect = pane.getBoundingClientRect(), edge = Math.min(45,rect.height / 3)
    const amount = y < rect.top + edge ? -Math.ceil((rect.top + edge - y) / 4) :
      y > rect.bottom - edge ? Math.ceil((y - rect.bottom + edge) / 4) : 0
    if (!amount) return
    const previous = pane.scrollTop
    pane.scrollTop += amount
    if (pane.scrollTop === previous) return
    markDrop(dropAction(document.elementFromPoint(x,y),y))
    dragFrame = requestAnimationFrame(scrollNoteDrag)
  }
  function endNoteDrag() {
    dragged = []
    dragFromList = false
    dragPoint = null
    cancelAnimationFrame(dragFrame)
    dragFrame = 0
    clearDrop()
  }
  document.addEventListener('dragstart', e => {
    endNoteDrag()
    const el = dragElement(e), id = el?.dataset.pageDrag
    if (!id || !has(id) || !e.dataTransfer) return
    if (blocked()) { e.preventDefault(); return }
    dragFromList = el.matches('#list .row[data-id]')
    dragged = dragFromList && selectedNotes.has(id) ? [...selectedNotes] : [id]
    noteDragClick = true
    e.dataTransfer.setData('application/x-tipo-page', id)
    e.dataTransfer.effectAllowed = 'move'
    closeMenu()
  })
  // Capture internal page drags so a drop on the editor cannot be treated
  // as pasted text. File and folder drags use their existing handlers.
  document.addEventListener('dragover', e => {
    if (!dragged.length) return
    const action = dropAction(e.target,e.clientY)
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer) e.dataTransfer.dropEffect = action ? 'move' : 'none'
    markDrop(action)
    dragPoint = {x: e.clientX,y: e.clientY}
    if (!dragFrame) dragFrame = requestAnimationFrame(scrollNoteDrag)
  }, true)
  document.addEventListener('dragleave', e => {
    if (dragged.length && !e.relatedTarget) { clearDrop(); dragPoint = null }
  })
  document.addEventListener('drop', e => {
    if (!dragged.length) return
    e.preventDefault()
    e.stopPropagation()
    const action = dropAction(e.target,e.clientY), ids = dragged
    endNoteDrag()
    if (!action) return
    if (action.book) {
      if (graph().moveToFolder(ids,action.book)) cancelSelection()
    } else if (action.listTarget) {
      if (graph().reorderList(ids, action.listTarget, action.position === 'after')) cancelSelection()
      else toast(ui('排序未完成，请重试', 'Could not reorder. Try again.'))
    } else if (graph().move(ids[0], action.parent, action.before)) {
      if (action.parent) unfold(action.parent)
      drawNav()
      cancelSelection()
    } else toast(ui('移动未完成，请重试', 'Could not move page. Try again.'))
  }, true)
  document.addEventListener('dragend', endNoteDrag)
  document.addEventListener('pointerdown', () => {
    if (dragged.length) endNoteDrag()
    noteDragClick = false
  }, true)
  document.addEventListener('click', e => {
    if (noteDragClick && e.detail && e.target.closest?.('#list,#nav,.page-subpage-list')) {
      e.preventDefault(); e.stopImmediatePropagation()
    }
    noteDragClick = false
  }, true)
  window.notePages = {drawNav, drawList, renderEditor, renderReader, readerKey, menuItems, createItems,
    selectMenuItem, listStepMenu, handleListClick, cancelSelection}
})()
