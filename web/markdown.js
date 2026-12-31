// Plain-text paste and explicit Markdown import share the same renderer.
// Only the editor's own clean() function may admit its result into a note.
window.renderNoteMarkdown = (() => {
  const limit = 512 * 1024
  const taskMarker = /^\[([ xX\u00a0\u3000])\](?:[ \t\u00a0\u3000]+|$)/
  const wideSpace = /[\u00a0\u3000]/
  const listPrefix = /^([ \t\u00a0\u3000]*)([-+*]|\d{1,9}[.)])([ \t\u00a0\u3000]+)(?=[^ \t\u00a0\u3000])/
  const inlineFormat = new Set(['strong_open','em_open','s_open','code_inline','link_open','image'])
  let parser

  function withinLimit(text, byteLimit) {
    if (text.length > byteLimit) return false
    let bytes = 0
    for (const char of text) {
      const point = char.codePointAt(0)
      bytes += point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4
      if (bytes > byteLimit) return false
    }
    return true
  }

  function createParser() {
    const md = window.markdownit({html:false,breaks:true,linkify:false,typographer:false})
    const {escapeHtml} = md.utils
    const {renderer} = md
    // markdown-it normally adds pretty-print whitespace between tags. The
    // editor uses white-space: pre-wrap, so those newlines become blank lines.
    renderer.renderToken = function(tokens, i) {
      const token = tokens[i]
      if (token.hidden) return ''
      return '<'+(token.nesting === -1 ? '/' : '')+token.tag+this.renderAttrs(token)+'>'
    }
    renderer.rules.softbreak = renderer.rules.hardbreak = () => '<br>'
    renderer.rules.fence = renderer.rules.code_block = (tokens, i) =>
      '<pre><code>'+escapeHtml(tokens[i].content)+'</code></pre>'
    // External and embedded image sources are kept visible as text. No image
    // element is generated, even temporarily, so the source cannot be loaded.
    renderer.rules.image = (tokens, i, options, env, self) => {
      const token = tokens[i]
      const alt = self.renderInlineAsText(token.children, options, env)
      const src = token.attrGet('src') || ''
      return escapeHtml(alt && src ? alt+' ('+src+')' : alt || src)
    }
    renderer.rules.hr = (tokens, i) => '<div>'+escapeHtml(tokens[i].markup)+'</div>'
    renderer.rules.paragraph_open = (tokens, i, options, env, self) => {
      const token = tokens[i]
      if (token.meta && token.meta.task) {
        return '<div><input type="checkbox"'+(token.meta.checked ? ' checked' : '')+'>'
      }
      return self.renderToken(tokens, i, options)
    }
    renderer.rules.paragraph_close = (tokens, i, options, env, self) =>
      tokens[i].meta && tokens[i].meta.task ? '</div>' : self.renderToken(tokens, i, options)
    return md
  }

  function normalizeListSpaces(lines, tokens) {
    if (!lines.some(line => wideSpace.test(line))) return false
    const codeLines = new Set()
    for (const token of tokens) {
      if (token.type !== 'fence' && token.type !== 'code_block') continue
      for (let i = token.map[0]; i < token.map[1]; i++) codeLines.add(i)
    }
    let changed = false
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (codeLines.has(i) || !wideSpace.test(line)) continue
      const normalized = line.replace(listPrefix, (_, indent, marker, separator) =>
        indent.replace(/\u00a0/g,' ').replace(/\u3000/g,'  ')+marker+separator.replace(/[\u00a0\u3000]/g,' '))
      if (line !== normalized) {
        lines[i] = normalized
        changed = true
      }
    }
    return changed
  }

  // A lone sign before a number, a calculation or a date is ordinary text.
  function meaningful(text) {
    return /\S/.test(text) && !/^[\s\d.,:;/%％+−\-–—*×÷=<>()[\]{}°℃℉$￥¥€£]+$/.test(text) &&
      !/^\s*\d+(?:[.,]\d+)?\s*[a-zA-Z]{1,4}\s*$/.test(text)
  }

  function looksLikeMarkdown(tokens, lines) {
    const lists = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (token.type === 'heading_open' && tokens[i+1]?.content.trim()) return true
      if (token.type === 'fence' || token.type === 'table_open') return true
      if (token.type === 'blockquote_open') {
        const quote = lines[token.map[0]].replace(/^[ \t]*>[ \t]*/, '')
        if (meaningful(quote)) return true
      }
      if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
        const ordered = token.type === 'ordered_list_open'
        const parent = lists[lists.length-1]
        const sameLine = parent && parent.itemLine === token.map[0]
        lists.push({ordered,start:Number(token.attrGet('start') || 1),items:0,text:false,sequential:true,ones:true,sameLine})
      }
      if (token.type === 'list_item_open') {
        const list = lists[lists.length-1]
        const number = Number(token.info)
        list.sequential = list.sequential && number === list.start+list.items
        list.ones = list.ones && number === 1
        list.items++
        list.itemLine = token.map[0]
        const inline = tokens[i+2]
        if (tokens[i+1]?.type === 'paragraph_open' && inline?.type === 'inline') {
          const firstLine = inline.content.split('\n',1)[0]
          list.text = list.text || taskMarker.test(firstLine) || meaningful(firstLine)
        }
      }
      if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') {
        const list = lists.pop()
        const conventionalNumbering = list.start === 1 && (list.items === 1 || list.sequential || list.ones)
        const consecutive = list.start < 100 && list.items > 1 && list.sequential
        if (!list.sameLine && list.text && (!list.ordered || conventionalNumbering || consecutive)) return true
      }
      if (token.type === 'inline' && meaningful(token.content) && token.children.some(child => inlineFormat.has(child.type))) return true
    }
    return false
  }

  function adaptEditorTokens(tokens) {
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (token.type === 'heading_open' || token.type === 'heading_close') {
        token.tag = token.tag === 'h1' || token.tag === 'h2' ? 'h2' : 'h3'
      }
      if (token.type !== 'list_item_open' || tokens[i+1]?.type !== 'paragraph_open') continue
      const paragraph = tokens[i+1]
      const inline = tokens[i+2]
      const close = tokens[i+3]
      if (inline?.type !== 'inline' || close?.type !== 'paragraph_close') continue
      const marker = inline.content.match(taskMarker)
      const first = inline.children[0]
      if (!marker || first?.type !== 'text' || !first.content.startsWith(marker[0])) continue
      paragraph.meta = close.meta = {task:true,checked:marker[1].toLowerCase() === 'x'}
      first.content = first.content.slice(marker[0].length)
      if (!first.content && inline.children.length === 1) first.content = '\u200b'
    }
  }

  return function renderNoteMarkdown(text, force = false, byteLimit = limit) {
    if (typeof text !== 'string' || !text.trim() || !withinLimit(text,byteLimit) || typeof window.markdownit !== 'function') return null
    try {
      const md = parser || (parser = createParser())
      const lines = text.replace(/\r\n?/g,'\n').split('\n')
      let env = {}
      let tokens = md.parse(lines.join('\n'), env)
      if (normalizeListSpaces(lines, tokens)) {
        env = {}
        tokens = md.parse(lines.join('\n'), env)
      }
      if (!force && !looksLikeMarkdown(tokens, lines)) return null
      adaptEditorTokens(tokens)
      return clean(md.renderer.render(tokens, md.options, env)) || null
    } catch {
      return null
    }
  }
})()
