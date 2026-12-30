import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const browserParser = readFileSync(new URL('../web/markdown-it.min.js', import.meta.url), 'utf8')
const rendererSource = readFileSync(new URL('../web/markdown.js', import.meta.url), 'utf8')

// Exercise the same classic browser scripts used by Notes with a stand-in for
// clean(). Checking the unsanitized HTML also detects unsafe renderer output.
function setup(clean = html => html, includeParser = true) {
  const context = vm.createContext({clean})
  context.window = context
  if (includeParser) vm.runInContext(browserParser, context)
  vm.runInContext(rendererSource, context)
  return context.renderNoteMarkdown
}

test('Markdown paste renders individual bullets, nested lists and non-ASCII spaces', () => {
  const render = setup()
  for (const marker of ['-','*','+']) {
    assert.equal(render(marker+' 条目'), '<ul><li>条目</li></ul>')
  }
  assert.equal(render('- 第一项\r\n  - 子项\r\n- 第二项'), '<ul><li>第一项<ul><li>子项</li></ul></li><li>第二项</li></ul>')
  assert.equal(render('-　第一项\n　-\u00a0子项\n-\u00a0第二项'), '<ul><li>第一项<ul><li>子项</li></ul></li><li>第二项</li></ul>')
  assert.equal(render('1. 事项\n   - 子项\n2. 下一项'), '<ol><li>事项<ul><li>子项</li></ul></li><li>下一项</li></ol>')
  assert.equal(render('1) 事项'), '<ol><li>事项</li></ol>')
  assert.equal(render('3. 事项\n4. 下一项'), '<ol start="3"><li>事项</li><li>下一项</li></ol>')
  assert.equal(render('1. 第一项\n1. 第二项'), '<ol><li>第一项</li><li>第二项</li></ol>')
})

test('automatic Markdown detection leaves ordinary text, dates, times and calculations intact', () => {
  let cleanCalls = 0
  const render = setup(html => { cleanCalls++; return html })
  for (const text of [
    '这里是一段文字。\n第二行', '普通破折号 — 后续内容', '— 事项', '-- 分隔', '--',
    '-10', '- 10', '- 3.5%', '- 2 kg', '- 7 - 2', '+ 3', '5*3*4',
    '12:30 会议', '2026-12-29 会议', '2026. 会议纪要', '3. 15. 2026', '2026. 1. 会议',
    '42. 摘录编号', '1. 2026-12-29', '3. 第一项\n18. 第二项',
    '#话题', '#', '---', '\\- 字面量', '    普通缩进', '<div>原文</div>'
  ]) assert.equal(render(text), null, text)
  assert.equal(cleanCalls, 0)
  assert.equal(render('普通文档\n第二行', true), '<p>普通文档<br>第二行</p>')
  assert.equal(render('42. 摘录编号', true), '<ol start="42"><li>摘录编号</li></ol>')
  assert.equal(cleanCalls, 2)
})

test('headings, quotes, inline formatting, links and paragraphs fit the editable vocabulary', () => {
  const render = setup()
  assert.equal(render('# 标题\n## 标题二\n### 小标题\n#### 小标题二'), '<h2>标题</h2><h2>标题二</h2><h3>小标题</h3><h3>小标题二</h3>')
  assert.equal(render('> 第一行\n> 第二行\n\n**粗体** 和 *斜体* 及 ~~划线~~\n末行'), '<blockquote><p>第一行<br>第二行</p></blockquote><p><strong>粗体</strong> 和 <em>斜体</em> 及 <s>划线</s><br>末行</p>')
  assert.equal(render('第一行\n第二行  \n第三行\n\n[文档](https://example.org/?a=1&b=2)'), '<p>第一行<br>第二行<br>第三行</p><p><a href="https://example.org/?a=1&amp;b=2">文档</a></p>')
  assert.equal(render('紧凑\n\n- 项目一\n\n- 项目二'), '<p>紧凑</p><ul><li><p>项目一</p></li><li><p>项目二</p></li></ul>')
  assert.equal(render('A | B\n:--- | ---:\n甲 | 乙'), '<table><thead><tr><th style="text-align:left">A</th><th style="text-align:right">B</th></tr></thead><tbody><tr><td style="text-align:left">甲</td><td style="text-align:right">乙</td></tr></tbody></table>')
})

test('fenced and indented code keeps its literal spaces and newlines', () => {
  const render = setup()
  const code = '\nconst text = "<p>&";\r\n\r\n  -　不是列表\r\n\t-\u00a0不是列表\r\n'
  assert.equal(render('```js\n'+code+'```'), '<pre><code>\nconst text = &quot;&lt;p&gt;&amp;&quot;;\n\n  -　不是列表\n\t-\u00a0不是列表\n</code></pre>')
  assert.equal(render('# Code\n\n    -　原样保留\n        value'), '<h2>Code</h2><pre><code>-　原样保留\n    value\n</code></pre>')
  assert.equal(render('`<img>`'), '<p><code>&lt;img&gt;</code></p>')
})

test('task markers become the editor’s writable checkboxes', () => {
  const render = setup()
  assert.equal(render('- [ ] 待办\n  - [x] **完成**\n- [X]'), '<ul><li><div><input type="checkbox">待办</div><ul><li><div><input type="checkbox" checked><strong>完成</strong></div></li></ul></li><li><div><input type="checkbox" checked>\u200b</div></li></ul>')
  assert.equal(render('- [　]　全角任务'), '<ul><li><div><input type="checkbox">全角任务</div></li></ul>')
  assert.equal(render('- \\[x] 原文'), '<ul><li>[x] 原文</li></ul>')
  assert.equal(render('[x] 原文'), null)
})

test('raw HTML is escaped, image targets remain visible without generating image elements', () => {
  const render = setup()
  const html = render('# 说明\n\n<script>alert(1)</script>\n<img src="https://example.org/pixel" onerror="alert(1)">\n\n![图片 **描述**](https://example.org/p.png?q=a&b=c)\n\n![](https://example.org/picture.png)\n\n![内联图片](data:image/png;base64,AAAA)\n\n[坏链接](javascript:alert(1))')
  assert.doesNotMatch(html, /<(?:img|script)\b|<a\s+[^>]*javascript:/i)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /&lt;img src=&quot;https:\/\/example\.org\/pixel&quot;/)
  assert.match(html, /图片 描述 \(https:\/\/example\.org\/p\.png\?q=a&amp;b=c\)/)
  assert.match(html, /<p>https:\/\/example\.org\/picture\.png<\/p>/)
  assert.match(html, /内联图片 \(data:image\/png;base64,AAAA\)/)
  assert.match(html, /\[坏链接\]\(javascript:alert\(1\)\)/)
})

test('always runs the existing sanitizer and rejects oversized or failed conversion', () => {
  let cleaned = ''
  const render = setup(html => { cleaned = html; return 'sanitized' })
  assert.equal(render('- 条目'), 'sanitized')
  assert.equal(cleaned, '<ul><li>条目</li></ul>')
  const limit = 512 * 1024
  assert.equal(render('a'.repeat(limit+1), true), null)
  assert.equal(render('汉'.repeat(Math.floor(limit/3)+1), true), null)
  assert.equal(render('🚀'.repeat(Math.floor(limit/4)+1), true), null)
  assert.equal(render('', true), null)
  assert.equal(render(null, true), null)
  assert.equal(cleaned, '<ul><li>条目</li></ul>')
  assert.equal(setup(() => { throw Error('unavailable') })('- 条目'), null)
  assert.equal(setup(() => '')('- 条目'), null)
  assert.equal(setup(html => html, false)('- 条目'), null)
})
