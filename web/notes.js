'use strict'
const $ = s => document.querySelector(s)
let language=(localStorage.getItem('note-language')||document.documentElement.lang)==='en'?'en':'zh-CN'
try{localStorage.setItem('note-language',language)}catch{}
function ui(zh,en){return language==='en'?en:zh}
// Capture only explicitly annotated UI from the original document before rendering any notes.
const staticLanguageItems=[]
for(const el of document.querySelectorAll('[data-ui-text],[data-ui-aria-label],[data-ui-placeholder],[data-ui-title],[data-ui-data-placeholder]')){
  if(el.hasAttribute('data-ui-text')){
    const node=[...el.childNodes].find(n=>n.nodeType===3&&n.textContent.trim())
    if(node){const zh=node.textContent,en=el.getAttribute('data-ui-text');staticLanguageItems.push(()=>{node.textContent=ui(zh,en)})}
  }
  for(const attr of ['aria-label','placeholder','title','data-placeholder']){
    const en=el.getAttribute('data-ui-'+attr)
    if(en===null)continue
    const zh=el.getAttribute(attr)
    staticLanguageItems.push(()=>{
      const label=ui(zh,en)
      el.setAttribute(attr,label)
      if(attr==='aria-label'&&el.hasAttribute('data-i'))el.title=label
    })
  }
}
function applyStaticLanguage(){
  document.documentElement.lang=language
  for(const update of staticLanguageItems)update()
}
const isMacApp=Boolean(window.webkit?.messageHandlers?.tipoLogin)
const clipShortcut=isMacApp?'⌥ ⌘ L':'⇧ ⌘ L'
function notifyLanguage(){window.webkit?.messageHandlers?.tipoLogin?.postMessage('language:'+language)}
applyStaticLanguage()
const themes={get ink(){return ui('墨黑','Ink Black')},get graphite(){return ui('石墨','Graphite')},get white(){return ui('亮白','Bright White')},get paper(){return ui('暖纸','Warm Paper')},get mint(){return ui('青绿','Jade')},get system(){return ui('跟随系统','System')}}
const systemTheme=matchMedia('(prefers-color-scheme: dark)')
let themeChoice=localStorage.getItem('note-theme')
if(!Object.hasOwn(themes,themeChoice))localStorage.setItem('note-theme',themeChoice='ink')
function applyTheme(notify=true){
  const root=document.documentElement
  root.dataset.theme=themeChoice==='system'?(systemTheme.matches?'ink':'white'):themeChoice
  const color=getComputedStyle(root).getPropertyValue('--bg').trim()
  if(color)$('meta[name="theme-color"]').content=color
  if(notify)window.webkit?.messageHandlers?.tipoLogin?.postMessage('theme:'+themeChoice)
}
applyTheme()
systemTheme.addEventListener('change',()=>{if(themeChoice==='system')applyTheme(false)})
const layout = $('#layout'), editor = $('#editor'), titleField = $('#title'), modal = $('#modal')
const textSizeDialog=$('#textSizeDialog'), sizeInputs=[...textSizeDialog.querySelectorAll('input[data-size]')]
const sizeViewport=matchMedia('(max-width: 680px)'), sizeDefaults={sidebar:14,list:14.5,body:17}
const defaultSize=key=>key==='body'&&sizeViewport.matches?16:sizeDefaults[key]
const textSizes={}
try{
  const saved=JSON.parse(localStorage.getItem('note-text-sizes'))
  for(const input of sizeInputs){
    const value=saved?.[input.dataset.size]
    if(typeof value==='number'&&value>=+input.min&&value<=+input.max&&Number.isInteger((value-+input.min)/+input.step))textSizes[input.dataset.size]=value
  }
}catch{}
function refreshSizeControls(){
  for(const input of sizeInputs){
    const size=textSizes[input.dataset.size]??defaultSize(input.dataset.size),row=input.parentElement
    input.value=String(size)
    input.setAttribute('aria-valuetext',size+ui(' 像素'," pixels"))
    row.querySelector('output').value=String(size)
    row.querySelector('[data-size-step="-1"]').disabled=size<=+input.min
    row.querySelector('[data-size-step="1"]').disabled=size>=+input.max
  }
}
function applyTextSizes(){
  const scrollers=[$('#nav'),$('#list'),$('#scroll')],positions=scrollers.map(el=>el.scrollTop)
  for(const input of sizeInputs){
    const key=input.dataset.size,property='--size-'+key,style=document.documentElement.style
    if(Object.hasOwn(textSizes,key))style.setProperty(property,textSizes[key]+'px')
    else style.removeProperty(property)
  }
  resizeTitle()
  scrollers.forEach((el,i)=>el.scrollTop=positions[i])
  refreshSizeControls()
}
function saveTextSizes(){
  applyTextSizes()
  try{
    if(Object.keys(textSizes).length)localStorage.setItem('note-text-sizes',JSON.stringify(textSizes))
    else localStorage.removeItem('note-text-sizes')
  }catch{toast(ui('字号已调整，但无法保存设置',"Font size changed, but the setting could not be saved"))}
}
function setTextSize(input,value){
  if(!Number.isFinite(value))return
  value=Math.max(+input.min,Math.min(+input.max,value))
  const key=input.dataset.size
  if(value===defaultSize(key))delete textSizes[key]
  else textSizes[key]=value
  saveTextSizes()
}
for(const input of sizeInputs){
  input.addEventListener('input',()=>setTextSize(input,input.valueAsNumber))
  for(const button of input.parentElement.querySelectorAll('[data-size-step]')){
    button.addEventListener('click',()=>setTextSize(input,input.valueAsNumber+Number(button.dataset.sizeStep)*Number(input.step)))
  }
}
textSizeDialog.querySelector('[data-size-reset]').onclick=()=>{
  for(const key of Object.keys(textSizes))delete textSizes[key]
  saveTextSizes()
}
textSizeDialog.querySelectorAll('[data-size-close]').forEach(button=>button.onclick=()=>textSizeDialog.close())
sizeViewport.addEventListener('change',refreshSizeControls)
applyTextSizes()
const lib = new Library(), icons = {
  folder:'M3 7V5a1 1 0 0 1 1-1h5l2.3 2.5H20a1 1 0 0 1 1 1V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  opened:'M3 17V6a2 2 0 0 1 2-2h4l2.4 2.5H19a2 2 0 0 1 2 2M3 18l3-7h16l-3 9H4Z',
  panel:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  plus:'M5 12h14M12 5v14', down:'m6 9 6 6 6-6',back:'m14 5-7 7 7 7',
  folderUp:'M12 20V4m-6 6 6-6 6 6',folderDown:'M12 4v16m-6-6 6 6 6-6',
  note:'M6 3h9l5 5v11q0 2-2 2H6q-2 0-2-2V5q0-2 2-2ZM14 3v6h6M8 12h7M8 16h5',
  star:'m12 2 3.1 6.3 7 1-5.1 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5.1-5 7-1Z',
  link:'M10 14a4.7 4.7 0 0 0 6.6 0l3.2-3.2a4.7 4.7 0 0 0-6.6-6.6l-1.8 1.7M14 10a4.7 4.7 0 0 0-6.6 0l-3.2 3.2a4.7 4.7 0 0 0 6.6 6.6l1.8-1.7',
  trash:'M3 6h18M9 6V3h6v3M5.5 6l1 13q.1 2 2 2h7q2 0 2-2l1-13M10 10v7M14 10v7',
  book:'M6 21h13V3H7Q4 3 4 6v12a3 3 0 0 0 3 3M4 19q0-3 3-3h12M9 3v13',
  tag:'M3 4q0-1 1-1h8l9 9q1 1 0 2l-7 7q-1 1-2 0l-9-9ZM8 7a1 1 0 1 1-1 1 1 1 0 0 1 1-1',
  pin:'M6 3h12M8 3v7L5 13v2h14v-2l-3-3V3M12 15v7',
  lock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  refresh:'M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-14-5M4 13a8 8 0 0 0 14 5',
  settings:'M10 3h4l.8 2.5 2 .9 2.5-1 2 3.5-2 2v2l2 2-2 3.5-2.5-1-2 .9L14 21h-4l-.8-2.7-2-.9-2.5 1-2-3.5 2-2v-2l-2-2 2-3.5 2.5 1 2-.9ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  appearance:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 3v18M12 8l4-4M12 14l7-7M12 20l8-8',
  textSize:'M3 19 8.5 5 14 19M5.2 14h6.6M14 19l3.5-9 3.5 9M15.5 16h4',
  sort:'M9 5h12M9 11h9M9 17h6M4 4v16m-2-3 2 3 2-3',
  compactView:'M4 6h16M4 12h16M4 18h16',
  summaryView:'M4 4h16v6H4ZM4 14h16v6H4ZM7 7h7M7 17h7',
  edit:'M13 6H6q-2 0-2 2v10q0 2 2 2h10q2 0 2-2v-7M17 4l3 3M9 15l1-4 9-9 3 3-9 9Z',
  more:'M4 12h.1M12 12h.1M20 12h.1',expand:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5',shrink:'M8 4v5H3m18 0h-5V4M3 15h5v5m8 0v-5h5',
  bold:'M6 4h7a4 4 0 1 1 0 8H6ZM6 12h8a4 4 0 1 1 0 8H6Z',
  italic:'M10 4h9M5 20h9m1-16L9 20',strikeThrough:'M17 7q-1-4-6-3-5 1-4 5M3 12h18M7 17c2 6 15 3 10-3',
  textColor:'M5 17 12 3l7 14M8 12h8',
  highlight:'m9 12 8-9 4 4-8 9-5 1-1-1 2-4Zm0 0 4 4',
  underline:'M6 3v9a6 6 0 0 0 12 0V3M4 21h16',
  removeFormat:'M4 4h16M12 4v12M8 18h4m3 0 5 4m0-4-5 4',
  justifyLeft:'M4 5h16M4 10h10M4 15h16M4 20h10',
  justifyCenter:'M4 5h16M7 10h10M4 15h16M7 20h10',
  justifyRight:'M4 5h16M10 10h10M4 15h16M10 20h10',
  code:'m8 6-6 6 6 6m8-12 6 6-6 6m-3-16-2 20',
  markdown:'M3 6h18v12H3ZM6 14v-4l2 2 2-2v4m5-4v4m-2-2 2 2 2-2',
  insertUnorderedList:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
  insertOrderedList:'M10 5h11M10 12h11M10 19h11M3 4l2-1v6M3 14c0-3 6-2 3 2l-3 4h4',
  table:'M3 4h18v16H3ZM3 9h18M3 15h18M9 4v16M15 4v16',
  toggle:'M6 8l5 4-5 4M14 7h7M14 12h7M14 17h7',
  toc:'M5 4h14v16H5ZM8 8h8M8 12h6M10 16h6',
  task:'M5 4h14q1 0 1 2v12q0 2-2 2H6q-2 0-2-2V6q0-2 1-2ZM8 12l3 3 6-7',
  quote:'M4 7h6v6q0 5-6 6l3-6H4Zm11 0h6v6q0 5-6 6l3-6h-3Z',
  attachment:'M21 11 11 21a6 6 0 0 1-8-8L13 3a4 4 0 0 1 6 6L9 19a2 2 0 0 1-3-3l9-9',
  photo:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l6-6 5 5 3-3 4 4M16 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  undo:'m8 4-5 5 5 5M3 9h10a7 7 0 0 1 7 7v3',redo:'m16 4 5 5-5 5m5-5H11a7 7 0 0 0-7 7v3',
  check:'M4 12l5 5L20 6',x:'m6 6 12 12M18 6 6 18',copy:'M9 9h12v12H9ZM5 15H3V3h12v2',
  download:'M4 16v4h16v-4M12 3v12l5-5M7 10l5 5',upload:'M4 16v4h16v-4M12 15V3l5 5M7 8l5-5',
  external:'M13 3h8v8M10 14 21 3M10 5H5q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-5',
  mac:'M4 4h16v12H4ZM2 19h20',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  language:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18'
}
function icon(k) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="'+(k==='bold'?2.8:k==='more'?3.4:1.7)+'"><path d="'+icons[k]+'"/></svg>'
}
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function ib(k,label,act=k,cl='') {
  return '<button class="icon '+cl+'" data-do="'+act+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+icon(k)+'</button>'
}
$('#brandIcon').innerHTML = '<svg viewBox="0 0 40 40"><rect x="1" y="1" width="38" height="38" rx="11" fill="#236b50"/><path d="M10 10h8q3 0 5 2v19q-2-2-5-2h-8z" fill="#f6f5e6"/><path d="M24 13q4-3 7-3v18q-3 0-7 3z" fill="#afddba"/><path d="M16 9h4v11l-2-2-2 2z" fill="#e9b363"/></svg>'
document.querySelector('link[rel=icon]').href='data:image/svg+xml,'+encodeURIComponent($('#brandIcon').innerHTML.replace('<svg','<svg xmlns="http://www.w3.org/2000/svg"'))
document.querySelectorAll('[data-i]').forEach(el=>{el.innerHTML=icon(el.dataset.i);el.title=el.ariaLabel||''})

// A small original, deterministic landscape for the first editable notebook page.
function landscape() {
  const c = document.createElement('canvas'), g=c.getContext('2d')
  c.width=1500; c.height=430
  let seed=97
  const rnd=()=> (seed=seed*16807%2147483647)/2147483647
  function grad(y,z,a,b){const v=g.createLinearGradient(0,y,0,z);v.addColorStop(0,a);v.addColorStop(1,b);return v}
  function poly(points,color) { g.fillStyle=color;g.beginPath();for (const [x,y] of points) g.lineTo(x,y);g.closePath();g.fill() }
  g.fillStyle=grad(0,280,'#d0e2dd','#fff1d3');g.fillRect(0,0,1500,430)
  g.fillStyle='#e7a36b';g.beginPath();g.arc(992,129,51,0,Math.PI*2);g.fill()
  const line=(a,b,x)=>a+(b-a)*x
  function ridge(hs,color,base,rough=4) {
    const points=[[0,base]]
    for(let x=0;x<1500;x++){
      const t=x/1500*(hs.length-1), i=Math.floor(t),y=line(hs[i],hs[i+1],t-i)
      points.push([x,y+rough*(Math.sin(x/17)+Math.sin(x/38)+.35*Math.sin(x/4)+rnd()-.5)])
    }
    poly([...points,[1500,base]],color)
  }
  ridge([120,151,80,159,141,183,112,186,156,201,170,132,175,142,111,136],grad(90,270,'#acc9bf','#f2edce'),275,6)
  ridge([98,147,114,163,195,210,168,219,204,233,222,208,180,135,172,112,80],grad(120,282,'#80a99e','#d5e1c9'),282,6)
  ridge([133,156,198,207,193,235,248,258,267,241,216,185,197,118,96],grad(180,286,'#558a80','#afc9b7'),290,4)
  g.fillStyle=grad(275,430,'#efe9cd','#8ab5a8');g.fillRect(0,275,1500,155)
  for(let i=0;i<980;i++){const y=275+rnd()*150;g.fillStyle=rnd()>.35?'#fffde45a':'#548d791e';g.fillRect(rnd()*1500,y,3+rnd()*55,1+rnd()*2)}
  for(let i=0;i<80;i++){g.fillStyle='#fef0c0ae';g.fillRect(930+rnd()*100,276+rnd()*140,10+40*rnd(),2)}
  function pine(x,y,h,color) {
    g.fillStyle=color;g.fillRect(x-h*.013,y-h,h*.026,h)
    for(let b=0;b<23;b++){const yy=y-h+h*b/27,w=(.03+b/115)*h*(.65+rnd()*.5)
      for(const d of [-1,1])poly([[x,yy],[x+w*d,yy+w*.72],[x+d*w*.45,yy+w*.59],[x+d*w*.8,yy+w*.93],[x,yy+w*.64]],color)}
  }
  for (const [flip,color,xmax,h0,y] of [[0,'#396f64',710,126,303],[1,'#43796e',400,122,324],[0,'#20574e',420,111,373],[1,'#254f48',265,85,403]]) {
    g.save(); if(flip){g.translate(1500,0);g.scale(-1,1)}
    const points=[[0,y+7]]
    for(let x=0;x<xmax;x+=3){
      const u=1-x/xmax,yy=y-h0*u**1.35+Math.sin(x/31)*6
      points.push([x,yy]);pine(x,yy+4,rnd()*48*u+8,color)
    }
    poly([...points,[xmax,y+9]],color);g.restore()
  }
  for(let i=0;i<45;i++)pine(rnd()*308-12,450,54+rnd()*155,'#163f39')
  for(let i=0;i<25;i++)pine(1500-rnd()*160,449,76+rnd()*221,'#193f38')
  pine(93,455,382,'#173d37');pine(215,453,284,'#163f38')
  for(let i=0;i<6;i++){const x=590+rnd()*163,y=51+rnd()*58;g.strokeStyle='#3a625b';g.lineWidth=2.2;g.beginPath();g.moveTo(x-10,y-4);g.quadraticCurveTo(x-3,y-5,x,y+2);g.quadraticCurveTo(x+3,y-6,x+13,y-7);g.stroke()}
  poly([[799,345],[856,345],[845,352],[811,352]],'#326159')
  poly([[830,295],[830,341],[801,341]],'#fff8e1');poly([[833,305],[833,341],[852,341]],'#f5d3a3')
  const pixels=g.getImageData(0,0,1500,430)
  for(let i=0;i<pixels.data.length;i+=4){const noise=(rnd()-.5)*16;for(let j=0;j<3;j++)pixels.data[i+j]+=noise}
  g.putImageData(pixels,0,0)
  return c.toDataURL('image/jpeg',.84)
}
const cover=landscape()
function blank(book='inbox') { return {kind:'note',title:'',html:'',link:'',book,created:Date.now(),updated:Date.now(),tags:[],pin:false,star:false,trash:false} }
const task = text => '<div><input type="checkbox">'+esc(text)+'</div>'
function makeExamples(){
const examples = {
  welcome:{...blank(),title:ui('欢迎使用拾页本地版',"Welcome to Tipo Notes Local"),tags:[ui('使用指南',"Getting Started")],html:ui('<img data-cover="1"><p>把一闪而过的想法、读到的好句子，或是值得留存的网页，都收在这里。</p><h3>从一条笔记开始</h3>',"<img data-cover=\"1\"><p>Keep fleeting thoughts, memorable quotes, and useful web pages here.</p><h3>Start with a note</h3>")+task(ui('点左上角「新建笔记」，写下今天的第一件事',"Click New Note at the top left and write down your first thought today"))+task(ui('把图片拖进正文，或直接粘贴一张截图',"Drag a photo into the note or paste a screenshot"))+task(ui('点击右上角的星星，收藏常用笔记',"Click the star in the upper right to keep a note handy"))+ui('<blockquote>试着勾选上面的清单。笔记保存在本机加密库中，可随时导出备份。</blockquote>',"<blockquote>Try checking the items above. Notes are kept in the encrypted library on this computer. Export a backup at any time.</blockquote>")},
  weekly:{...blank(),title:ui('一周计划',"Weekly Plan"),tags:[ui('模板',"Template")],html:ui('<h3>本周最重要的三件事</h3>',"<h3>Three priorities for the week</h3>")+task(ui('确定一个小目标',"Set a small goal"))+task(ui('给专注工作留出时间',"Make time for focused work"))+task(ui('周五回顾完成情况',"Review your progress on Friday"))+ui('<h3>随手记</h3><p><br></p><h3>本周回顾</h3><p>下周，想继续做的一件事是……</p>',"<h3>Quick notes</h3><p><br></p><h3>Weekly review</h3><p>One thing I want to continue next week is…</p>")},
  reading:{...blank(),title:ui('阅读摘录',"Reading Notes"),tags:[ui('模板',"Template")],html:ui('<p><b>书名与作者</b>　</p><p><b>章节或页码</b>　</p><h3>值得记住的句子</h3><blockquote>在这里粘贴一段原文。</blockquote><h3>我的想法</h3><p><br></p>',"<p><b>Book and author</b> </p><p><b>Chapter or page</b> </p><h3>Memorable quotes</h3><blockquote>Paste a quotation here.</blockquote><h3>My thoughts</h3><p><br></p>")}
}
for(const doc of Object.values(examples)) { doc.demo=true; doc.created=doc.updated=0 }
return examples
}
let examples=makeExamples()
const legacyBooks = {'b-work':'工作','b-life':'生活','b-read':'阅读'}
const palette = Array.from({length:6},(_,i)=>'var(--folder-'+(i+1)+',currentColor)')
const filters = {get all(){return [ui('全部笔记','All Notes'),'note']},get star(){return [ui('星标笔记','Starred Notes'),'star']},get web(){return [ui('网页摘录','Web Clips'),'link']},get trash(){return [ui('废纸篓','Trash'),'trash']}}
let filter='all', query='', current=localStorage.getItem('last-note')||'welcome', sort=localStorage.getItem('note-order')||'updated'
let view=localStorage.getItem('note-view')==='summary'?'summary':'compact'
let showExamples=localStorage.getItem('show-examples')==='yes'
let formatToolbarOpen=localStorage.getItem('note-format-toolbar')==='yes'
let tagsOpen=localStorage.getItem('note-tags-open')==='yes'
let loaded, notes=[], books={}, tags=[], timer, selection, composing=false
const ids = (...list)=>[...new Set(list.flat())]
function get(id) {
  if(id==='inbox')return {kind:'book',title:'未分类'}
  const v=lib.get(id)
  if(v!==undefined)return v
  if(Object.hasOwn(legacyBooks,id))return {kind:'book',title:legacyBooks[id]}
  if(Object.hasOwn(examples,id))return examples[id]
}
const cur = ()=>get(current)
const keyFor = n => Object.hasOwn(books,n.book)?n.book:'inbox'
const bookLabel = id=>id==='inbox'?ui('未分类','Unfiled'):books[id]
const bookPath = id=>id==='inbox'?bookLabel(id):tree.path(id)
const nameOf = n=> n.title.trim()||ui('无标题笔记',"Untitled Note")
// Folder orders live in folder records. Virtual lists have their own
// library records so reordering a list never rewrites any of its notes.
const automaticSorts=['updated','created','name']
const manualOrderKey=scope=>'note-manual-order:'+scope
const manualSortKey=scope=>'note-manual-sort:'+scope
const orderRecoveryKey=scope=>'note-order-recovery:'+scope+':'
const virtualListScope=scope=>scope==='all'||scope==='inbox'
const virtualOrderId=scope=>'order:'+scope
function listScope(){return !query&&(filter==='all'||Object.hasOwn(books,filter))?filter:''}
function cleanListOrder(value){
  return Array.isArray(value)?[...new Set(value.filter(id=>typeof id==='string'&&/^(?!b-|inbox$)[\w-]{1,80}$/.test(id)&&!/[^\w-]/.test(id)))]:null
}
function sameListOrder(a,b){
  return a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((id,i)=>id===b[i])
}
function validListOrder(value){
  return value===null||Array.isArray(value)&&sameListOrder(value,cleanListOrder(value))
}
function virtualOrderDoc(order){return {kind:'listOrder',noteOrder:order}}
function isVirtualOrderDoc(row){
  return row?.kind==='listOrder'&&Object.hasOwn(row,'noteOrder')&&Object.keys(row).length===2&&validListOrder(row.noteOrder)
}
function fitsListOrder(order){return new Blob([JSON.stringify(virtualOrderDoc(order))]).size<=1600000}
function legacyListOrder(scope){
  try{
    const value=JSON.parse(localStorage.getItem(manualOrderKey(scope)))
    return value?.length&&validListOrder(value)&&fitsListOrder(value)?value:null
  }catch{return null}
}
function listOrder(scope){
  if(!scope)return null
  if(virtualListScope(scope)){
    const row=lib.get(virtualOrderId(scope))
    if(row===undefined)return legacyListOrder(scope)
    return isVirtualOrderDoc(row)?row.noteOrder:null
  }
  return cleanListOrder(get(scope)?.noteOrder)
}
function saveListOrder(scope,order){
  if(!scope)return false
  if(virtualListScope(scope)){
    const id=virtualOrderId(scope),row=lib.get(id)
    if((row!==undefined&&!isVirtualOrderDoc(row))||!validListOrder(order)){
      toast(ui('无法保存手动排序','Could not save manual order'));return false
    }
    if(!fitsListOrder(order)){toast(ui('手动排序列表过大','Manual order is too large'));return false}
    lib.save(id,virtualOrderDoc(order))
    return true
  }
  const book=get(scope)
  if(book?.kind!=='book')return false
  if(order===null&&lib.get(scope)===undefined)return true
  const next={...book}
  if(order===null)delete next.noteOrder
  else next.noteOrder=order
  if(new Blob([JSON.stringify(next)]).size>1600000){toast(ui('手动排序列表过大','Manual order is too large'));return false}
  lib.save(scope,next)
  return true
}
// A failed concurrent order edit or a pre-sync device preference can be
// recovered explicitly. Persist alternatives before allowing a draft to be
// displaced; store only opaque note IDs (or an explicit reset).
function readOrderRecovery(scope){
  try{
    const prefix=orderRecoveryKey(scope),entries=[]
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i)
      if(!key?.startsWith(prefix))continue
      const raw=localStorage.getItem(key)
      if(raw===null)continue
      try{
        const order=JSON.parse(raw)
        if(validListOrder(order)&&fitsListOrder(order))entries.push({key,order})
      }catch{}
    }
    return entries
  }catch{return null}
}
function retainOrderConflict(scope,order){
  if(!virtualListScope(scope)||!validListOrder(order)||!fitsListOrder(order))return false
  const entries=readOrderRecovery(scope)
  if(!entries)return false
  if(entries.some(entry=>sameListOrder(entry.order,order)))return true
  try{
    // Independent keys prevent two windows preserving different orders
    // from replacing each other's recovery preference.
    localStorage.setItem(orderRecoveryKey(scope)+crypto.randomUUID(),JSON.stringify(order))
    return true
  }catch{return false}
}
function reconcileLegacyOrders(){
  for(const scope of ['all','inbox']){
    const id=virtualOrderId(scope),row=lib.get(id),legacy=legacyListOrder(scope)
    if(row===undefined){
      if(legacy)lib.save(id,virtualOrderDoc(legacy))
      continue
    }
    if(!isVirtualOrderDoc(row))continue
    if(legacy){
      const same=sameListOrder(legacy,row.noteOrder)
      // Retain the legacy source until the migrated draft has been
      // acknowledged, or the different device order is safely recoverable.
      if((same&&!lib.drafts.has(id))||(!same&&retainOrderConflict(scope,legacy))){
        try{if(sameListOrder(legacy,legacyListOrder(scope)))localStorage.removeItem(manualOrderKey(scope))}catch{}
      }
    }
    if(!lib.drafts.has(id)){
      for(const entry of readOrderRecovery(scope)||[]){
        if(sameListOrder(entry.order,row.noteOrder))try{localStorage.removeItem(entry.key)}catch{}
      }
    }
  }
}
function availableOrderRecovery(scope){
  if(!virtualListScope(scope))return []
  const row=lib.get(virtualOrderId(scope))
  if(row!==undefined&&!isVirtualOrderDoc(row))return []
  const candidates=(readOrderRecovery(scope)||[]).map(entry=>entry.order)
  const legacy=legacyListOrder(scope)
  if(legacy&&row!==undefined)candidates.push(legacy)
  const current=listOrder(scope),unique=[]
  for(const order of candidates){
    if(!sameListOrder(order,current)&&!unique.some(value=>sameListOrder(value,order)))unique.push(order)
  }
  return unique
}
function recoverListOrder(scope,order){
  if(composing||unsaved||listScope()!==scope)return
  const before=listOrder(scope),override=listSortOverride(scope)
  if(!availableOrderRecovery(scope).some(value=>sameListOrder(value,order)))return
  if(!saveListOrder(scope,order))return
  setListSortOverride(scope,null)
  drawList()
  toast(ui('已采用本机保留的排序','Saved device sort applied'),()=>{
    if(composing||unsaved||listScope()!==scope||!sameListOrder(listOrder(scope),order)||listSortOverride(scope)!==null){
      toast(ui('笔记顺序已发生变化，无法撤销','Note order changed. Unable to undo.'));return
    }
    if(!saveListOrder(scope,before))return
    setListSortOverride(scope,override)
    drawList()
    toast(ui('已撤销排序','Reorder undone'))
  })
}
function orderRecoveryItems(scope){
  const alternatives=availableOrderRecovery(scope)
  if(!alternatives.length)return []
  return [null,...alternatives.map((order,i)=>{
    const label=order===null?ui('采用本机保留的自动排序','Use saved device automatic sort'):ui('采用本机保留的手动排序','Use saved device manual order')
    return ['undo',label+(alternatives.length>1?' '+(i+1):''),()=>recoverListOrder(scope,order)]
  })]
}
function listSortOverride(scope){
  const value=scope&&localStorage.getItem(manualSortKey(scope))
  return automaticSorts.includes(value)?value:null
}
function setListSortOverride(scope,value){
  if(value)localStorage.setItem(manualSortKey(scope),value)
  else localStorage.removeItem(manualSortKey(scope))
}
function listSort(scope=listScope(),order=listOrder(scope)){
  return order?(listSortOverride(scope)||'manual'):(automaticSorts.includes(sort)?sort:'updated')
}
function chooseListSort(value){
  const scope=listScope(),order=listOrder(scope)
  if(value==='manual'){
    if(scope&&pageGraph.enableManualOrder())drawList()
    return
  }
  if(scope&&order)setListSortOverride(scope,value)
  else localStorage.setItem('note-order',sort=value)
  drawList()
}
function compareNotes(a,b,mode){
  return mode==='name'?nameOf(a.n).localeCompare(nameOf(b.n),language):b.n[mode]-a.n[mode]
}
function toast(message,undo) {
  const el=$('#toast')
  el.textContent=message;el.hidden=false
  if(undo){
    const button=document.createElement('button')
    button.textContent=ui('撤销',"Undo");button.onclick=()=>{el.hidden=true;undo()};el.append(button)
  }
  clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,undo?9000:3200)
}
const urlOf = value => {
  try { const u = new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:'' } catch { return '' }
}
// The stored palette keys are stable across themes and versions. Also accept
// the old and current display values browsers may write back during editing.
const textColors=[
  ['黑色','#000000'],
  ['白色','#ffffff'],
  ['红色','#a12828','#ffb4b4','#d20a0a','#ff7a76','#ff5b55','#950000','#800000'],
  ['橙色','#9a4815','#ffcd9d','#c24b00','#ff993d','#873300','#712900'],
  ['粉色','#b31869','#c51e7c','#ff80cc','#ff70c1','#850954','#77054a'],
  ['棕色','#725017','#e9d1a7','#82501d','#e8ad76','#d79a65','#68400e','#58330a'],
  ['绿色','#206432','#b4e9bc','#087129','#73dc7b','#0c5120','#0c471c'],
  ['青色','#08626a','#a1e8e7','#00737c','#53d8d4','#00545a','#004449'],
  ['蓝色','#2257a1','#b6d6ff','#005ab5','#80b6ff','#143c82'],
  ['紫色','#794291','#e8c6fa','#8136be','#d89cff','#66308b','#55246f'],
  ['灰色','#525252','#dedede','#565656','#cccccc','#383838','#303030']
]
const highlightColors=[
  ['黄色','#f9e7ac','#594518','#ffe34f','#ffe14a'],
  ['橙色','#faddc5','#603a23','#ffbc67','#ffb359'],
  ['红色','#ff8f8b','#ff9691'],
  ['粉色','#f6d6dc','#623343','#ffa9d0','#ffa6cc'],
  ['绿色','#d2ead9','#2b4d34','#b2e77d','#a9ea75'],
  ['青色','#caeae8','#254c4b','#8de9e1','#7de8de'],
  ['蓝色','#dbe7fa','#314567','#aad4ff','#a8d3ff'],
  ['紫色','#ebddf6','#50375e','#d8b7fc','#d8b5ff'],
  ['灰色','#e5e5e5','#484848','#d6d6d6','#d4d6dc']
]
const defaultInk='#242424'
const namedColors={red:'#ff0000',orange:'#ffa500',green:'#008000',teal:'#008080',blue:'#0000ff',purple:'#800080',
  black:'#000000',white:'#ffffff',gray:'#808080',grey:'#808080',yellow:'#ffff00',pink:'#ffc0cb'}
const textAliases={'#ff0000':'#a12828','#ffa500':'#9a4815','#008000':'#206432','#008080':'#08626a',
  '#0000ff':'#2257a1','#800080':'#794291','#808080':'#525252','#ffc0cb':'#b31869'}
const highlightAliases={'#ffff00':'#f9e7ac','#ffa500':'#faddc5','#ff0000':'#ff8f8b','#ffc0cb':'#f6d6dc','#008000':'#d2ead9',
  '#008080':'#caeae8','#0000ff':'#dbe7fa','#800080':'#ebddf6','#808080':'#e5e5e5'}
function hexColor(raw){
  let value=String(raw||'').trim().toLowerCase()
  if(Object.hasOwn(namedColors,value))value=namedColors[value]
  if(/^#[0-9a-f]{3}$/.test(value))value='#'+[...value.slice(1)].map(x=>x+x).join('')
  if(/^#[0-9a-f]{6}$/.test(value))return value
  const rgb=value.match(/^rgba?\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})(?:,\s*1(?:\.0+)?)?\s*\)$/)
  if(rgb&&rgb.slice(1).every(n=>+n<=255))return '#'+rgb.slice(1).map(n=>(+n).toString(16).padStart(2,'0')).join('')
  return ''
}
function formatColor(raw,colors,aliases){
  const value=hexColor(raw)
  return colors.find(([, ...values])=>values.includes(value))?.[1]||aliases[value]||''
}
const inkColor=raw=>hexColor(raw)===defaultInk?defaultInk:formatColor(raw,textColors,textAliases)
const backgroundColor=raw=>formatColor(raw,highlightColors,highlightAliases)
// Parse inertly, then reconstruct only the small editor vocabulary. Unknown
// attributes, remote images and foreign namespaces never enter the live DOM.
const dataPic = v=>/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(v)
function clean(raw,display=false) {
  const t=document.createElement('template')
  t.innerHTML=raw
  const render = node=>{
    if(node.nodeType===3)return esc(node.nodeValue)
    if(node.nodeType!==1 || node.namespaceURI!=='http://www.w3.org/1999/xhtml')return ''
    let k=node.localName
    // Controls added for the live editor do not belong to the note's HTML.
    if(!display&&k==='span'&&node.hasAttribute('data-photo-controls'))return ''
    if(k==='button'&&node.hasAttribute('data-toggle-control'))return ''
    if (k==='br') return '<br>'
    if (k==='input' && node.type==='checkbox')return '<input type="checkbox"'+(node.hasAttribute('checked')?' checked':'')+'>'
    if (k==='img'){
      if(node.hasAttribute('data-cover')) return '<img data-cover="1"'+(display?' src="'+cover+'"':'')+'>'
      if(rightId(node.dataset.file))return inlineMarkup({id:node.dataset.file,name:(node.getAttribute('alt')||'图片').slice(0,512)})
      const src=node.getAttribute('src')||''
      return dataPic(src)?'<img src="'+src+'">':''
    }
    if(k==='details'){
      const label=Array.from(node.children).find(el=>el.localName==='summary')
      const children=Array.from(node.childNodes).filter(child=>child!==label)
      const body=children.map(child=>child.nodeType===1&&child.localName==='div'&&child.hasAttribute('data-toggle-body')?
        Array.from(child.childNodes,render).join(''):render(child)).join('')
      return '<details data-toggle="1"'+(node.hasAttribute('open')?' open':'')+'>'+
        (label?render(label):'<summary><br></summary>')+'<div data-toggle-body="1">'+(body||'<br>')+'</div></details>'
    }
    let text = Array.from(node.childNodes,render).join('')
    const styles=[]
    const ink=inkColor(node.style.color||(k==='font'?node.getAttribute('color'):''))
    const background=backgroundColor(node.style.backgroundColor)
    if(ink)styles.push('color: '+ink)
    if(background)styles.push('background-color: '+background)
    const align=node.style.textAlign||node.getAttribute('align')
    if(/^(div|p|h2|h3|blockquote|ol|ul|li|pre|td|th|summary)$/.test(k)&&/^(left|center|right|justify)$/.test(align))styles.push('text-align: '+align)
    if(k==='span'||k==='font'){
      if(['bold','700'].includes(node.style.fontWeight))text='<b>'+text+'</b>'
      if(node.style.fontStyle==='italic')text='<i>'+text+'</i>'
      const decoration=node.style.textDecoration+' '+node.style.textDecorationLine
      if(decoration.includes('line-through'))text='<s>'+text+'</s>'
      if(decoration.includes('underline'))text='<u>'+text+'</u>'
    }
    // Render legacy marks in an editable form so the highlight command
    // can change or clear the original selection using the browser undo stack.
    if(k==='mark'&&display){
      if(!background)styles.push('background-color: '+highlightColors[0][1])
      k='span'
    }
    let attrs=styles.length?' style="'+styles.join('; ')+';"':''
    if(k==='ol'){
      const start=node.getAttribute('start')
      if(/^\d{1,9}$/.test(start||''))attrs+=' start="'+Number(start)+'"'
    }
    if(k==='td'||k==='th')for(const name of ['rowspan','colspan']){
      const size=node.getAttribute(name)
      if(/^\d{1,3}$/.test(size||'')&&Number(size)>1)attrs+=' '+name+'="'+Number(size)+'"'
    }
    if(k==='a'){
      const link=urlOf(node.getAttribute('href'))
      return link?'<a target="_blank" rel="noopener noreferrer" href="'+esc(link)+'"'+attrs+'>'+text+'</a>':attrs?'<span'+attrs+'>'+text+'</span>':text
    }
    if(k==='span'||k==='font')return attrs?'<span'+attrs+'>'+text+'</span>':text
    if(!/^(div|p|h2|h3|blockquote|b|strong|i|em|s|strike|u|mark|ol|ul|li|code|pre|table|caption|thead|tbody|tfoot|tr|td|th|summary)$/.test(k))return text
    return '<'+k+attrs+'>'+text+'</'+k+'>'
  }
  return Array.from(t.content.childNodes,render).join('')
}
const summaries = new WeakMap()
function summary(doc){
  if (summaries.has(doc)) return summaries.get(doc)
  const t=document.createElement('template')
  t.innerHTML=doc.html.replace(/<\/?(?:p|div|br|h2|h3|blockquote|li|td|th|tr|table|details|summary)\b[^>]*>/gi,' ')
  const src=t.content.querySelector('img')?.getAttribute('src')||''
  const result={text:t.content.textContent.trim().replace(/\s+/g,' '),image:t.content.querySelector('img[data-cover]')?cover:dataPic(src)?src:''}
  summaries.set(doc,result);return result
}
function shortTime(ts,full=false){
  if(!ts)return ui('示例',"Example")
  const d=new Date(ts),now=new Date(),t=n=>String(n).padStart(2,'0')
  if(!Number.isFinite(d.getTime()))return ui('时间未知',"Unknown time")
  const time=t(d.getHours())+':'+t(d.getMinutes())
  if(!full&&d.toDateString()===now.toDateString())return time
  if(language==='en')return d.toLocaleDateString('en',{month:'short',day:'numeric',...(full||d.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})})+(full?'  '+time:'')
  return (full||d.getFullYear()!==now.getFullYear()?d.getFullYear()+'年':'')+(d.getMonth()+1)+'月'+d.getDate()+'日'+(full?'  '+time:'')
}
function rowTime(n,mode){
  if(n.demo)return ui('<time title="示例笔记">示例</time>',"<time title=\"Example Note\">Example</time>")
  const ts=n[mode==='created'?'created':'updated'],d=new Date(ts),now=new Date()
  if(!Number.isFinite(d.getTime()))return ui('<time title="时间未知">—</time>',"<time title=\"Unknown time\">—</time>")
  const date=language==='en'?d.toLocaleDateString('en',{month:'short',day:'numeric',year:'numeric'}):d.getFullYear()+'/'+(d.getMonth()+1)+'/'+d.getDate()
  const time=[d.getHours(),d.getMinutes(),d.getSeconds()].map(v=>String(v).padStart(2,'0')).join(':')
  const short=d.toDateString()===now.toDateString()?time.slice(0,5):d.getFullYear()===now.getFullYear()?shortTime(ts):date
  return '<time datetime="'+d.toISOString()+'" title="'+date+' '+time+'">'+short+'</time>'
}
const showsNote=n=>showExamples||!n.demo
function collect(){
  const keys=[...lib.keys()]
  notes=ids(Object.keys(examples),keys).filter(id=>get(id)?.kind==='note').map(id=>({id,n:get(id)}))
  const savedBooks=keys.filter(id=>id!=='inbox'&&lib.get(id)?.kind==='book')
  // Old default folders existed without stored book documents. Keep their
  // names only where real notes or saved child folders still refer to them.
  const usedBooks=new Set([...notes.filter(({n})=>!n.demo).map(({n})=>n.book),...savedBooks.map(id=>lib.get(id).parent)])
  const implicitBooks=Object.keys(legacyBooks).filter(id=>usedBooks.has(id)&&lib.get(id)===undefined)
  books=Object.fromEntries(ids('inbox',savedBooks,implicitBooks).map(id=>[id,get(id).title]))
  tree=folderIndex(books,Object.fromEntries(Object.keys(books).map(id=>[id,get(id).parent])),
    Object.fromEntries(Object.keys(books).map(id=>[id,get(id).sortOrder])))
  pageGraph.index(notes)
  tags=ids(notes.filter(x=>!x.n.trash&&showsNote(x.n)).flatMap(x=>x.n.tags))
}
function matches(n,f){
  if(!showsNote(n))return false
  if(f==='trash')return n.trash
  if(n.trash)return false
  if(f==='all')return true
  if(f==='web')return !!n.link
  if(f==='star')return n.star
  return f.startsWith('tag:')?n.tags.includes(f.slice(4)):keyFor(n)===f
}
function visible(){
  const rows=notes.filter(({id,n})=>{
    if(!matches(n,filter))return false
    if(!query)return true
    const text=[n.title,n.link,pageGraph.context(id,n),n.tags.join(' '),...(n.files||[]).map(f=>f.name),summary(n).text].join(' ').toLowerCase()
    return query.split(/\s+/).every(word=>text.includes(word))
  })
  const scope=listScope(),order=listOrder(scope),mode=listSort(scope,order)
  const ranks=mode==='manual'?new Map(order.map((id,i)=>[id,i])):null
  const compare=(a,b)=>Number(b.groupPinned??b.n.pin)-Number(a.groupPinned??a.n.pin)||Number(!!a.n.demo)-Number(!!b.n.demo)||
    (ranks?((ranks.get(a.id)??ranks.size)-(ranks.get(b.id)??ranks.size))||compareNotes(a,b,'updated'):compareNotes(a,b,mode))
  return scope?pageGraph.projectList(rows,compare):rows.sort(compare)
}
function navRow(id,k,label,col,count=notes.filter(({n})=>matches(n,id)).length,draggable=false) {
  return '<button class="'+(filter===id?'selected':'')+'" data-filter="'+esc(id)+'"'+(draggable?' draggable="true"':'')+'><span style="color:'+(col||'inherit')+'">'+icon(k)+'</span><span class="ellipsis">'+esc(label)+'</span><small>'+(count||'')+'</small></button>'
}
function drawNav(){
  const active=document.activeElement
  const nav=active?.closest('#nav')
  const key=nav&&(active.dataset.do?'do':active.dataset.filter?'filter':'')
  const tagLabel=ui('标签',"Tags")
  const visibleTag=!tagsOpen&&filter.startsWith('tag:')&&tags.includes(filter.slice(4))?filter.slice(4):''
  $('#nav').innerHTML=folderRows()+
    (tags.length?'<button class="group tag-heading" data-do="toggleTags" aria-expanded="'+tagsOpen+'" aria-controls="sidebarTags">'+
      '<span>'+tagLabel+'</span>'+icon('down')+'</button>'+
      '<div class="taglist" id="sidebarTags"'+(tagsOpen?'':' hidden')+'>'+tags.filter(t=>t!==visibleTag).map(t=>navRow('tag:'+t,'tag',t)).join('')+'</div>'+
      (visibleTag?'<div class="taglist">'+navRow(filter,'tag',visibleTag)+'</div>':''):'')
  window.notePages?.drawNav()
  if(key)nav.querySelector('[data-'+key+'="'+CSS.escape(active.dataset[key])+'"]')?.focus({preventScroll:true})
}
function drawView(){
  const compact=view==='compact',button=$('#listPane header [data-do="view"]')
  $('#listPane').classList.toggle('is-compact',compact)
  const label=compact?ui('切换到摘要视图',"Switch to summary view"):ui('切换到紧凑视图',"Switch to compact view")
  button.innerHTML=icon(compact?'summaryView':'compactView')
  button.setAttribute('aria-label',label);button.title=label
}
function folderListChildren(){
  return !query&&Object.hasOwn(books,filter)?tree.children.get(filter)||[]:[]
}
function drawList(rows=visible()){
  const active=document.activeElement
  const focused=active?.closest('#list .noterow')&&(active.dataset.id||active.dataset.noteMenu)
  const caption=query?ui('搜索结果',"Search Results"):filters[filter]?.[0]||bookLabel(filter)||filter.slice(4)
  $('#layout h1').textContent=caption;$('#total').textContent=rows.length
  const compact=view==='compact',mode=listSort()
  pageGraph.captureList(rows)
  drawView()
  let group='',html=''
  const childFolders=folderListChildren(),parentFolder=!query?tree.parent.get(filter):'',directCounts=new Map()
  if(childFolders.length||parentFolder){
    for(const {n} of notes)if(!n.trash&&showsNote(n)){
      const key=keyFor(n);directCounts.set(key,(directCounts.get(key)||0)+1)
    }
    if(parentFolder)html+='<button class="folder-back" data-filter="'+esc(parentFolder)+'" aria-label="'+ui('返回上一级文件夹','Back to parent folder')+'">'+icon('back')+'<span class="ellipsis">'+esc(books[parentFolder])+'</span></button>'
    for(const folderId of childFolders){
      const count=directCounts.get(folderId)||0
      html+='<button class="subfolder-entry" data-subfolder="'+esc(folderId)+'" data-filter="'+esc(folderId)+'"><span class="subfolder-icon">'+icon('folder')+'</span><span class="ellipsis">'+esc(books[folderId])+'</span><small>'+count+'</small><span class="subfolder-arrow" aria-hidden="true">›</span></button>'
    }
  }
  for (const {id,n,pageDepth,hasChildren,lastChild,groupPinned,branchDepths} of rows) {
    const grouped=pageDepth!==undefined,pinned=groupPinned??n.pin
    if(!compact&&!pageDepth){
      const next=pinned?ui('置顶',"Pinned"):n.demo?ui('示例笔记',"Example Note"):mode==='manual'?ui('手动排序','Manual order'):mode==='name'?ui('按名称',"By Name"):new Date(n[mode]).toDateString()===new Date().toDateString()?ui('今天',"Today"):ui('更早',"Earlier")
      if(group!==next) { group=next;html+='<div class="divider">'+(pinned?icon('pin'):'')+next+'</div>' }
    }
    const heading='<span class="heading">'+esc(nameOf(n))+'</span>'
    const nest=grouped?(hasChildren?' has-children':'')+(pageDepth?' is-subpage':'')+(lastChild?' is-last-child':''):''
    const depth=grouped?' data-page-depth="'+pageDepth+'" style="--page-depth:'+pageDepth+'"':''
    const simplePath=grouped&&(pageDepth>0||filter!=='all')
    const context=compact&&simplePath?esc(pageGraph.context(id,n)):''
    const pathTitle=context?' title="'+context+'" aria-description="'+context+'"':''
    html+='<div class="noterow'+nest+'"'+depth+'><button data-id="'+esc(id)+'" aria-haspopup="menu" class="row '+(id===current?'current':'')+'"'+pathTitle+'>'
    if(compact){
      const path=simplePath?'':pageGraph.label(id,n)
      const y=simplePath?pageGraph.year(id):null
      const showYear=y&&(!pageDepth||y!==pageGraph.year(pageGraph.parent(id)))
      html+=(path?'<span class="page-caption">'+heading+path+'</span>':heading)+(showYear?'<span class="page-list-year">'+y+'</span>':'')+rowTime(n,mode)
    }
    else{
      const info=summary(n)
      html+='<div class="rowtop">'+heading+
        (n.star?'<span class="star">'+icon('star')+'</span>':'')+(n.link?icon('link'):'')+'</div>'+
        '<div class="snippet"><span>'+esc(info.text.slice(0,128)||n.link||n.files?.[0]?.name||(info.image?ui('图片',"Photo"):ui('暂无内容',"No content")))+'</span>'+(info.image?'<img alt="" src="'+info.image+'">':'')+'</div>'+
        '<div class="rowend">'+icon(keyFor(n)==='inbox'?'folder':'book')+'<span class="ellipsis">'+esc(pageGraph.context(id,n))+'</span>'+rowTime(n,mode)+'</div>'
    }
    html+='</button>'
    if(pageDepth)html+='<span class="page-branch" aria-hidden="true">'+branchDepths.map(d=>'<i style="--ancestor-depth:'+d+'"></i>').join('')+'</span>'
    html+='<button class="icon extra" data-note-menu="'+esc(id)+ui('" title="更多操作" aria-label="更多操作" aria-haspopup="menu">',"\" title=\"More actions\" aria-label=\"More actions\" aria-haspopup=\"menu\">")+icon('more')+'</button></div>'
  }
  if(!rows.length&&!childFolders.length)html+='<div class="empty">'+icon(query?'search':'note')+(query?ui('没有找到匹配的笔记',"No matching notes found"):ui('这里还没有笔记',"No notes yet"))+'</div>'
  if(!compact&&filter==='inbox'&&!query)html=ui('<p class="inbox-hint">没有指定文件夹的笔记会保存在这里。</p>',"<p class=\"inbox-hint\">Notes without an assigned folder are kept here.</p>")+html
  $('#list').innerHTML=html
  window.notePages?.drawList()
  if(focused){
    const key=active.dataset.noteMenu?'note-menu':'id'
    const next=$('#list [data-'+key+'="'+CSS.escape(focused)+'"]')||$('#list .row.current')
    next?.focus({preventScroll:true})
  }
}
function toggleView(){
  const list=$('#list'),bounds=list.getBoundingClientRect()
  const visibleRow=row=>{
    const rect=row.getBoundingClientRect()
    return rect.bottom>bounds.top&&rect.top<bounds.bottom
  }
  const selected=list.querySelector('.row.current')
  const anchor=selected&&visibleRow(selected)?selected:[...list.querySelectorAll('.row')].find(visibleRow)
  const offset=anchor&&anchor.getBoundingClientRect().top-bounds.top
  view=view==='compact'?'summary':'compact'
  localStorage.setItem('note-view',view)
  drawList()
  if(anchor){
    const row=list.querySelector('[data-id="'+CSS.escape(anchor.dataset.id)+'"]')
    if(row)list.scrollTop+=row.getBoundingClientRect().top-list.getBoundingClientRect().top-offset
  }
}
function toggleExamples(){
  showExamples=!showExamples
  localStorage.setItem('show-examples',showExamples?'yes':'no')
  collect()
  if(!showExamples&&filter.startsWith('tag:')&&!tags.includes(filter.slice(4)))filter='all'
  const rows=visible()
  drawNav()
  if(cur()&&showsNote(cur())){drawList(rows);return}
  current=rows[0]?.id||''
  drawList(rows);drawEditor(true)
}
function paletteButton(command,label,color){
  return '<button class="icon format-palette" data-do="'+command+'" title="'+label+'" aria-label="'+label+
    '" aria-expanded="false" aria-haspopup="menu" aria-controls="menu">'+icon(command)+'<span class="format-swatch" data-swatch="'+color+'" aria-hidden="true"></span></button>'
}
const toolbarGroup=items=>items.map(a=>a?ib(...a):'<span class="sep"></span>').join('')
$('#toolbar').innerHTML = ui('<button data-do="type" title="段落样式"><span id="style">正文</span>',"<button data-do=\"type\" title=\"Paragraph style\"><span id=\"style\">Body</span>")+icon('down')+'</button>'+
  toolbarGroup([['bold',ui('粗体 ⌘B',"Bold ⌘B")],['italic',ui('斜体 ⌘I',"Italic ⌘I")],['strikeThrough',ui('删除线',"Strikethrough")]])+
  paletteButton('textColor',ui('文字颜色',"Text Color"),defaultInk)+paletteButton('highlight',ui('高亮／背景色',"Highlight / Background"),'none')+
  ui('<button class="icon" data-do="formatMore" title="更多格式" aria-label="更多格式" aria-expanded="false" aria-haspopup="menu" aria-controls="menu">',"<button class=\"icon\" data-do=\"formatMore\" title=\"More formatting\" aria-label=\"More formatting\" aria-expanded=\"false\" aria-haspopup=\"menu\" aria-controls=\"menu\">")+icon('more')+'</button>'+
  toolbarGroup([null,['task',ui('待办清单',"Checklist")],['insertUnorderedList',ui('项目列表',"Bulleted list")],['insertOrderedList',ui('编号列表',"Numbered list")],['link',ui('插入链接',"Insert link")],null,
    ['undo',ui('撤销 ⌘Z',"Undo ⌘Z")],['redo',ui('重做 ⇧⌘Z',"Redo ⇧⌘Z")]])
const selectionToolbar=$('#selectionToolbar')
selectionToolbar.innerHTML=toolbarGroup([['bold',ui('粗体 ⌘B',"Bold ⌘B")],['italic',ui('斜体 ⌘I',"Italic ⌘I")],['underline',ui('下划线 ⌘U',"Underline ⌘U")],['strikeThrough',ui('删除线',"Strikethrough")],null])+
  paletteButton('textColor',ui('文字颜色',"Text Color"),defaultInk)+paletteButton('highlight',ui('高亮／背景色',"Highlight / Background"),'none')+
  toolbarGroup([null,['removeFormat',ui('清除格式',"Clear formatting")]])
function refreshToolbarLanguage(){
  const labels={type:ui('段落样式','Paragraph style'),bold:ui('粗体 ⌘B','Bold ⌘B'),italic:ui('斜体 ⌘I','Italic ⌘I'),underline:ui('下划线 ⌘U','Underline ⌘U'),strikeThrough:ui('删除线','Strikethrough'),textColor:ui('文字颜色','Text Color'),highlight:ui('高亮／背景色','Highlight / Background'),formatMore:ui('更多格式','More formatting'),insertMenu:ui('插入内容','Insert content'),task:ui('待办清单','Checklist'),insertUnorderedList:ui('项目列表','Bulleted list'),insertOrderedList:ui('编号列表','Numbered list'),link:ui('插入链接','Insert link'),undo:ui('撤销 ⌘Z','Undo ⌘Z'),redo:ui('重做 ⇧⌘Z','Redo ⇧⌘Z'),removeFormat:ui('清除格式','Clear formatting')}
  for(const button of document.querySelectorAll(':is(#toolbar,#selectionToolbar) button[data-do]')){
    const label=labels[button.dataset.do]
    if(label){button.title=label;button.setAttribute('aria-label',label)}
  }
  renderFormatStyle($('#style').dataset.style)
}
// Localize the library status at presentation time.
const statusEnglish={
  '连接中':'Connecting','已保存':'Saved','等待保存':'Pending save','正在保存':'Saving',
  '请重新解锁':'Unlock again','笔记过大':'Note too large','附件未就绪':'Attachment not ready',
  '本机空间不足':'Local storage full','保存失败':'Save failed','本机服务不可用':'Local service unavailable',
  '其他窗口已更新，未永久删除':'Updated in another window. Permanent deletion was cancelled.',
  '多个窗口都有修改，已保留冲突副本':'Edited in multiple windows. A conflict copy was kept.',
  '附件校验失败':'Attachment verification failed','存储不可用':'Storage unavailable',
  '单个文件上限为 256 MiB':'The limit per file is 256 MiB',
  '文件已变化，请重新选择':'File changed. Select it again.'
}
function localStatus(value){
  if(language!=='en')return value
  const upload=String(value).match(/^正在保存附件 (\d+)%$/)
  return upload?'Saving attachment '+upload[1]+'%':Object.hasOwn(statusEnglish,value)?statusEnglish[value]:value
}
function signal(){
  const s=$('.sync'),status=unsaved?'笔记过大':lib.status
  const good=status==='已保存'
  const label=localStatus(status)
  s.innerHTML=icon(good?'check':'refresh')+'<span>'+esc(label)+'</span>'
  s.setAttribute('aria-label',label)
  const warn=unsaved||!lib.online&&lib.status!=='连接中'
  s.classList.toggle('warn',warn)
  s.title=label+' · '+(lib.last?ui('上次保存检查 ',"Last save check ")+shortTime(lib.last,true):ui('查看本机状态',"View local status"))
  document.querySelectorAll('#listPane [data-do=sync],#actions [data-do=sync]').forEach(el=>{
    el.title=s.title;el.setAttribute('aria-label',label);el.classList.toggle('warn',warn)
    el.innerHTML=icon(good?'check':'refresh')
    if(el.classList.contains('actions-sync'))el.hidden=!warn&&good
  })
}
function actionMenuButton(k,label,act){
  const open=menuOrigin?.dataset.do===act&&!$('#menu').hidden
  return '<button class="icon" data-do="'+act+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" aria-expanded="'+open+'" aria-haspopup="menu" aria-controls="menu">'+icon(k)+'</button>'
}
function updateFormatToolbar(){
  const n=cur(),visible=!!n&&!n.trash&&formatToolbarOpen
  $('#toolbar').hidden=!visible
  const button=$('#actions [data-do=formatToolbar]')
  if(button)button.setAttribute('aria-expanded',String(visible))
}
function updateFocusAction(){
  const button=$('#actions [data-do=focus]')
  if(!button)return
  const focus=layout.classList.contains('focus'),label=focus?ui('退出专注模式',"Exit focus mode"):ui('专注模式',"Focus mode")
  button.innerHTML=icon(focus?'shrink':'expand')
  button.setAttribute('aria-label',label);button.title=label
  button.setAttribute('aria-pressed',String(focus))
}
function actions(){
  const n=cur(),bar=$('#actions')
  const active=bar.contains(document.activeElement)?document.activeElement.dataset.do:''
  const path=n?esc(bookPath(keyFor(n))):''
  const folderLabel=ui('移动笔记 · ',"Move note · ")+path
  const formatLabel=ui('文本格式',"Text formatting")
  bar.innerHTML=ib('back',ui('返回列表',"Back to list"),'back','paper-back')+
    (n?'<button class="crumb" data-do="move" title="'+folderLabel+'" aria-label="'+folderLabel+'" '+(n.trash?'disabled':'')+'>'+icon(keyFor(n)==='inbox'?'folder':'book')+'<span>'+path+'</span>'+icon('down')+'</button>':'')+
    '<span class="spacer"></span>'+ib('mac',ui('本机状态',"Local status"),'sync','actions-sync')+
    (n?n.trash?ui('<button class="secondary" data-do="untrash">恢复</button>',"<button class=\"secondary\" data-do=\"untrash\">Restore</button>"):
      '<button class="icon format-toggle" data-do="formatToolbar" title="'+formatLabel+'" aria-label="'+formatLabel+'" aria-controls="toolbar" aria-expanded="false">Aa</button>'+
      actionMenuButton('plus',ui('插入内容',"Insert content"),'insertMenu'):'')+
    (n||layout.classList.contains('focus')?ib('expand',ui('专注模式',"Focus mode"),'focus','expand'):'')+
    (n?actionMenuButton('more',ui('更多操作',"More actions"),'more'):'')
  updateFormatToolbar()
  updateFocusAction()
  signal()
  window.noteReader?.sync(n)
  if(active)bar.querySelector('[data-do="'+CSS.escape(active)+'"]')?.focus({preventScroll:true})
}
function meta(){
  const n=cur()
  if(!n)return
  $('#meta').innerHTML='<span>'+(n.updated?shortTime(n.updated,true):ui('示例笔记',"Example Note"))+'</span>'+
    (n.star?'<span class="note-state star" role="img" aria-label="'+ui('已加星标',"Starred")+'" title="'+ui('已加星标',"Starred")+'">'+icon('star')+'</span>':'')+
    (n.pin?'<span class="note-state" role="img" aria-label="'+ui('已置顶',"Pinned")+'" title="'+ui('已置顶',"Pinned")+'">'+icon('pin')+'</span>':'')+
    n.tags.map(t=>'<button class="label" data-filter="tag:'+esc(t)+'"># '+esc(t)+'</button>').join('')+
    (!n.trash&&n.tags.length?ui('<button data-do="tags" title="编辑标签" aria-label="编辑标签">',"<button data-do=\"tags\" title=\"Edit tags\" aria-label=\"Edit tags\">")+icon('edit')+'</button>':'')
}
function resizeTitle(){ titleField.style.height='auto';titleField.style.height=titleField.scrollHeight+'px' }
function drawEditor(force=false){
  if(composing||unsaved)return
  refreshEditor(force)
  window.notePages?.renderEditor(current,cur())
  pageGraph.follow()
}
function refreshEditor(force){
  const n=cur()
  $('#paper').classList.toggle('blank',!n)
  $('#paper').classList.toggle('trash',!!n?.trash)
  actions()
  if(!n){
    releaseFiles();drawFiles(null);loaded=null;editor.replaceChildren();titleField.value='';selection=null
    resetFormatTools()
    const childFolders=folderListChildren()
    $('#none').innerHTML=icon(query?'search':filter==='inbox'?'folder':filters[filter]?.[1]||'book')+'<h2>'+(query?ui('没有匹配的笔记',"No matching notes"):childFolders.length?ui('选择一个子文件夹，或在此新建笔记','Choose a subfolder or create a note here'):ui('这里还没有笔记',"No notes yet"))+'</h2>'+
      (query?ui('<button class="secondary" data-do="clear">清除搜索</button>',"<button class=\"secondary\" data-do=\"clear\">Clear search</button>"):filter!=='trash'?ui('<button class="primary" data-do="new">新建笔记</button>',"<button class=\"primary\" data-do=\"new\">New Note</button>"):'')
    window.noteReader?.sync(null)
    return
  }
  meta()
  if(loaded===n&&!force&&mediaTarget===current){window.noteReader?.sync(n);return}
  editor.contentEditable=n.trash?'false':'true';titleField.readOnly=!!n.trash
  $('#source').innerHTML=urlOf(n.link)?'<a rel="noopener noreferrer" target="_blank" href="'+esc(urlOf(n.link))+'">'+icon('link')+'<span class="ellipsis">'+esc(n.link)+'</span><span class="spacer"></span>'+icon('external')+'</a>':''
  if(force || mediaTarget!==current || loaded?.html!==n.html || !!loaded?.trash!==!!n.trash){
    releaseFiles()
    mediaTarget=current
    editor.innerHTML=clean(n.html,true)
    prepareToggles()
    editor.querySelectorAll('input').forEach(el=>el.disabled=n.trash)
    $('#scroll').scrollTop=0;selection=null
    resetFormatTools()
  }
  drawFiles(n)
  showPhotos()
  if(titleField.value!==n.title)titleField.value=n.title
  loaded=n
  resizeTitle()
  requestAnimationFrame(resizeTitle)
  window.noteReader?.sync(n)
}
function draw(force=false){
  if(composing||unsaved)return
  collect()
  if(!filters[filter]&&!books[filter]&&!filter.startsWith('tag:'))filter='all'
  drawNav()
  const rows=visible()
  if(!rows.some(x=>x.id===current)&&!(query&&current===localStorage.getItem('last-note')&&document.activeElement===editor&&cur()))current=rows[0]?.id||''
  drawList(rows);drawEditor(force)
}
function openNote(id,focus=false) {
  if(composing||unsaved||updateLocked)return
  flushEdits();current=id;localStorage.setItem('last-note',id)
  layout.classList.add('detail');layout.classList.remove('drawer')
  draw(true)
  if(focus)titleField.focus()
}
function navigate(f) {
  if(composing||unsaved||updateLocked)return
  window.notePages?.cancelSelection()
  if(tree?.parent.has(f))reveal(f)
  flushEdits();filter=f;query='';$('#search').value=''
  layout.classList.remove('drawer','detail','focus');current=''
  draw(true);$('#list').scrollTop=0
}
function create(extra={}) {
  if(composing||unsaved||updateLocked)return
  const id=crypto.randomUUID()
  const n={...blank(books[filter]?filter:'inbox'),star:filter==='star',tags:filter.startsWith('tag:')?[filter.slice(4)]:[],...extra}
  n.book=keyFor(n)
  if(filter==='trash'||!matches(n,filter))filter='all'
  $('#search').value=query=''
  if(!fits(n))return
  lib.save(id,n);openNote(id,!n.title)
  if(listSort()==='manual')$('#list .row.current')?.scrollIntoView({block:'nearest'})
  else $('#list').scrollTop=0
  if(n.title) editor.focus()
}
function fits(doc){
  if(new Blob([doc.html]).size>HTML_MAX){toast(ui('正文超过 16 MiB，请将大文件作为附件加入',"Note body exceeds 16 MiB. Add large files as attachments."));return false}
  return true
}
let unsaved=false
function change(patch,typing=false){
  return changeNote(current,patch,typing)
}
function changeNote(target,patch,typing=false){
  const original=typing&&target===current&&mediaTarget===target&&loaded?.kind==='note'?loaded:get(target)
  if(original?.kind!=='note'||updateLocked||composing&&typing||(unsaved&&!typing))return false
  const now=Date.now()
  const edited=original.demo||['title','html','link','files'].some(k=>Object.hasOwn(patch,k))
  const n={...original,book:original.demo?keyFor(original):original.book,...patch,created:original.demo?now:original.created,updated:edited?now:original.updated,demo:false}
  if(Object.hasOwn(patch,'readingStyle')&&!noteImports.validStyle(n.readingStyle))delete n.readingStyle
  if(!fits(n)){if(target===current){unsaved=true;lib.setStatus('笔记过大')}return false}
  unsaved=false;lib.save(target,n,original)
  if(typing){
    loaded=n;collect();drawList();meta()
  } else draw()
  return true
}
function capture(){
  const n=mediaTarget===current?loaded:cur()
  if(updateLocked||composing||!n||n.trash)return
  if(editor.innerHTML==='<br>')editor.innerHTML=''
  prepareToggles()
  change({title:titleField.value,html:clean(editor.innerHTML)},true)
  showPhotos()
}
function flushEdits(){if(lib.drafts.size)void lib.sync()}
function restoreEditorSelection(){
  const range=selection&&editor.contains(selection.commonAncestorContainer)?selection.cloneRange():null
  editor.focus({preventScroll:true})
  if (range){
    const s=window.getSelection()
    s.removeAllRanges();s.addRange(range)
  }
}
let pendingInk=null
function format(cmd,value){
  if(updateLocked||composing||!cur()||cur().trash)return
  restoreEditorSelection()
  // CSS mode normalizes browser colour output to editable inline spans.
  // Other commands retain their native semantic elements.
  const isColor=cmd==='foreColor'||cmd==='hiliteColor'
  if(isColor)document.execCommand('styleWithCSS',false,true)
  const ok=document.execCommand(cmd,false,value)
  if(!ok&&cmd==='hiliteColor')document.execCommand('backColor',false,value)
  if(isColor)document.execCommand('styleWithCSS',false,false)
  if(cmd==='foreColor'){
    const active=window.getSelection()
    pendingInk=ok&&active.isCollapsed&&active.rangeCount?{range:active.getRangeAt(0).cloneRange(),color:inkColor(value)}:null
  }else if(['undo','redo','removeFormat'].includes(cmd))pendingInk=null
  capture();remember()
}
function currentInk(){
  const active=window.getSelection()
  if(!active.rangeCount)return defaultInk
  const range=active.getRangeAt(0)
  if(pendingInk){
    if(range.collapsed&&range.startContainer===pendingInk.range.startContainer&&range.startOffset===pendingInk.range.startOffset)return pendingInk.color||defaultInk
    pendingInk=null
  }
  // Read the stored color from the selection before consulting the browser's
  // rendered value: an automatic run can report black or white in some engines.
  let node=range.startContainer
  if(!range.collapsed&&node.nodeType===1&&node.childNodes[range.startOffset]){
    node=node.childNodes[range.startOffset]
    while(node.firstChild)node=node.firstChild
  }
  let element=node.nodeType===1?node:node.parentElement
  while(element&&element!==editor&&editor.contains(element)){
    const declared=inkColor(element.style.color||(element.localName==='font'?element.getAttribute('color'):''))
    if(declared)return declared
    element=element.parentElement
  }
  const reported=inkColor(document.queryCommandValue('foreColor'))
  return reported==='#000000'||reported==='#ffffff'?defaultInk:reported||defaultInk
}
const currentHighlight=()=>backgroundColor(document.queryCommandValue('hiliteColor')||document.queryCommandValue('backColor'))
function updateSwatch(command,value){
  document.querySelectorAll(`:is(#toolbar,#selectionToolbar) [data-do="${command}"] .format-swatch`).forEach(chip=>chip.dataset.swatch=value)
}
let selectingText=false,selectionToolbarDismissed=false,selectionToolbarFrame=0
function dismissSelectionToolbar(){
  selectionToolbarDismissed=true
  selectionToolbar.hidden=true
  if(menuOrigin&&selectionToolbar.contains(menuOrigin))closeMenu()
}
function validSelection(range){
  return range&&!range.collapsed&&range.toString().trim()&&editor.contains(range.commonAncestorContainer)&&
    editor.isContentEditable&&cur()&&!cur().trash&&!$('#paper').classList.contains('blank')&&
    !modal.open&&!textSizeDialog.open&&!photoDialog.open
}
function selectionBounds(range){
  const clip=$('#scroll').getBoundingClientRect()
  const rects=Array.from(range.getClientRects()).filter(r=>r.height>0&&r.width>0&&r.bottom>clip.top&&r.top<clip.bottom&&r.right>clip.left&&r.left<clip.right)
  if(!rects.length)return null
  const bounds={top:clip.bottom,bottom:clip.top,left:clip.right,right:clip.left}
  for(const r of rects){
    bounds.top=Math.min(bounds.top,Math.max(r.top,clip.top))
    bounds.bottom=Math.max(bounds.bottom,Math.min(r.bottom,clip.bottom))
    bounds.left=Math.min(bounds.left,Math.max(r.left,clip.left))
    bounds.right=Math.max(bounds.right,Math.min(r.right,clip.right))
  }
  return bounds
}
function placeSelectionToolbar(){
  if(menuOrigin&&selectionToolbar.contains(menuOrigin)&&!$('#menu').hidden)return
  if(selectingText||selectionToolbarDismissed||!validSelection(selection)||
    document.activeElement!==editor&&!selectionToolbar.contains(document.activeElement)){
    selectionToolbar.hidden=true
    return
  }
  const bounds=selectionBounds(selection)
  if(!bounds){selectionToolbar.hidden=true;return}
  selectionToolbar.hidden=false
  const {offsetWidth:w,offsetHeight:h}=selectionToolbar,clip=$('#scroll').getBoundingClientRect()
  const pad=8,gap=8,left=clip.left+pad,right=clip.right-pad,top=clip.top+pad,bottom=clip.bottom-pad
  const wideEnough=right-left>=w
  let x=(bounds.left+bounds.right-w)/2,y=bounds.top-h-gap
  if(y<top){
    y=bounds.bottom+gap
    if(y+h>bottom){
      y=(bounds.top+bounds.bottom-h)/2
      if(bounds.right+w+gap<=right)x=bounds.right+gap
      else if(bounds.left-w-gap>=left)x=bounds.left-w-gap
      else y=bounds.top-h-gap>=pad?bounds.top-h-gap:bounds.bottom+gap
    }
  }
  selectionToolbar.style.left=wideEnough?Math.max(left,Math.min(x,right-w))+'px':Math.max(pad,Math.min(x,innerWidth-w-pad))+'px'
  selectionToolbar.style.top=Math.max(pad,Math.min(y,innerHeight-h-pad))+'px'
}
function scheduleSelectionToolbar(){
  cancelAnimationFrame(selectionToolbarFrame)
  selectionToolbarFrame=requestAnimationFrame(placeSelectionToolbar)
}
function resetFormatTools(){
  dismissSelectionToolbar()
  pendingInk=null
  document.querySelectorAll(':is(#toolbar,#selectionToolbar) button.active').forEach(button=>button.classList.remove('active'))
  renderFormatStyle('')
  updateSwatch('textColor',defaultInk)
  updateSwatch('highlight','none')
}
function renderFormatStyle(kind){
  const style=$('#style')
  style.dataset.style=kind||''
  style.textContent=({h2:ui('标题','Heading'),h3:ui('小标题','Subheading'),blockquote:ui('引用','Quote'),pre:ui('代码块','Code block')})[kind]||ui('正文','Body')
}
function remember(){
  const s=window.getSelection()
  if(document.activeElement!==editor||!s.rangeCount||!editor.contains(s.getRangeAt(0).commonAncestorContainer)){
    scheduleSelectionToolbar();return
  }
  const range=s.getRangeAt(0)
  if(!selection||!range.collapsed&&(range.startContainer!==selection.startContainer||range.startOffset!==selection.startOffset||
    range.endContainer!==selection.endContainer||range.endOffset!==selection.endOffset))selectionToolbarDismissed=false
  selection=range.cloneRange()
  for(const cmd of ['bold','italic','underline','strikeThrough','insertOrderedList','insertUnorderedList'])
    document.querySelectorAll(':is(#toolbar,#selectionToolbar) [data-do='+cmd+']').forEach(button=>button.classList.toggle('active',document.queryCommandState(cmd)))
  updateSwatch('textColor',currentInk())
  const highlight=currentHighlight()
  updateSwatch('highlight',highlight||'none')
  document.querySelectorAll(':is(#toolbar,#selectionToolbar) [data-do=highlight]').forEach(button=>button.classList.toggle('active',!!highlight))
  renderFormatStyle(String(document.queryCommandValue('formatBlock')).toLowerCase())
  scheduleSelectionToolbar()
}
let menuOrigin=null
function closeMenu(restoreFocus=false){
  const el=$('#menu')
  if(el.hidden)return
  el.hidden=true
  const origin=menuOrigin;menuOrigin=null
  const anchor=menuAnchor(origin)
  if(anchor?.hasAttribute('aria-expanded'))anchor.setAttribute('aria-expanded','false')
  if(restoreFocus&&!(el.classList.contains('color-palette')&&document.activeElement===editor)&&anchor?.getClientRects().length)anchor.focus({preventScroll:true})
}
function menuAnchor(anchor){
  if(anchor?.isConnected)return anchor
  // A background refresh may have recreated the original button.
  for(const attr of ['data-id','data-note-menu','data-filter','data-do']){
    if(anchor?.hasAttribute(attr))return $('['+attr+'="'+CSS.escape(anchor.getAttribute(attr))+'"]')
  }
}
function menu(anchor,items,point){
  const markup=items.map((a,i)=>!a?'<hr role="separator">':'<button data-option="'+i+'" role="menuitem" tabindex="-1" title="'+esc(a[1])+'" class="'+(a[3]||'')+'">'+icon(a[0])+'<span class="ellipsis">'+esc(a[1])+'</span>'+(a[4]?'<kbd>'+a[4]+'</kbd>':'')+'</button>').join('')
  presentMenu(anchor,markup,opt=>items[+opt.dataset.option][2](),point)
}
function presentMenu(anchor,markup,activate,point,label=ui('操作菜单',"Action menu"),origin,initial='button',above=false,colorPalette=false){
  const el=$('#menu')
  closeMenu()
  anchor=menuAnchor(anchor)||$('#actions')
  menuOrigin=origin||(anchor?.matches('button')?anchor:document.activeElement)
  el.setAttribute('role','menu')
  el.setAttribute('aria-label',label)
  el.classList.toggle('color-palette',!!colorPalette)
  el.classList.toggle('text-palette',colorPalette===6)
  el.innerHTML=markup
  el.hidden=false
  if(menuOrigin?.hasAttribute('aria-expanded'))menuOrigin.setAttribute('aria-expanded','true')
  const pos=anchor.getBoundingClientRect()
  let x=point?.x??(above?pos.right-el.offsetWidth:pos.x)
  let y=point?.y??(above?pos.top-el.offsetHeight-5:pos.bottom+5)
  if(colorPalette&&selectionToolbar.contains(anchor)&&validSelection(selection)){
    const toolbarBounds=selectionToolbar.getBoundingClientRect(),bounds=selectionBounds(selection),clip=$('#scroll').getBoundingClientRect()
    if(bounds){
      const w=el.offsetWidth,h=el.offsetHeight,pad=8,gap=6
      const aboveY=Math.min(toolbarBounds.top,bounds.top)-h-gap
      const belowY=Math.max(toolbarBounds.bottom,bounds.bottom)+gap
      const nearTop=toolbarBounds.bottom<=bounds.top
      if(nearTop&&aboveY>=clip.top+pad)y=aboveY
      else if(belowY+h<=clip.bottom-pad)y=belowY
      else if(aboveY>=clip.top+pad)y=aboveY
      else if(Math.max(bounds.right,toolbarBounds.right)+w+gap<=clip.right-pad){x=Math.max(bounds.right,toolbarBounds.right)+gap;y=toolbarBounds.top}
      else if(Math.min(bounds.left,toolbarBounds.left)-w-gap>=clip.left+pad){x=Math.min(bounds.left,toolbarBounds.left)-w-gap;y=toolbarBounds.top}
      else if(aboveY>=pad)y=aboveY
      else if(belowY+h<=innerHeight-pad)y=belowY
      if(clip.width>=w+2*pad)x=Math.max(clip.left+pad,Math.min(x,clip.right-w-pad))
    }
  }
  el.style.left=Math.max(7,Math.min(x,innerWidth-el.offsetWidth-9))+'px'
  el.style.top=Math.max(7,Math.min(y,innerHeight-el.offsetHeight-8))+'px'
  el.scrollTop=0
  const first=el.querySelector(initial)
  if(!colorPalette||document.activeElement!==editor)first?.focus({preventScroll:true})
  if(first&&first.offsetTop+first.offsetHeight>el.clientHeight)el.scrollTop=first.offsetTop
  el.onmousedown=e=>e.preventDefault()
  el.onclick=e=>{
    const opt=e.target.closest('button')
    if(!opt)return
    e.stopPropagation();closeMenu(true);activate(opt)
  }
}
function colorName(name){
  const translations={'红色':'Red','橙色':'Orange','粉色':'Pink','棕色':'Brown','绿色':'Green','青色':'Teal','蓝色':'Blue','紫色':'Purple','灰色':'Gray','黄色':'Yellow','黑色':'Black','白色':'White'}
  return ui(name,translations[name]||name)
}
function colorMenu(anchor,highlight=false){
  remember()
  const command=highlight?'hiliteColor':'foreColor'
  const colors=highlight?highlightColors:textColors
  const attr=highlight?'data-highlight':'data-color'
  const label=highlight?ui('高亮／背景色',"Highlight / Background"):ui('文字颜色',"Text Color")
  const selected=anchor.querySelector('.format-swatch')?.dataset.swatch||(highlight?currentHighlight():currentInk())
  const reset=highlight?'none':'default'
  const tile=(name,color,value,checked,description=name)=>'<button class="format-color-option" '+attr+'="'+value+'" role="menuitemradio" aria-checked="'+checked+
    '" aria-label="'+description+'" title="'+description+'" tabindex="-1"><span class="format-color-chip'+(value==='none'?' no-color':value==='default'?' auto-color':'')+'"'+(color?' data-swatch="'+color+'"':'')+
    ' aria-hidden="true">'+(value==='default'?'A':'')+'</span><span class="format-color-label">'+name+'</span></button>'
  const markup=tile(highlight?ui('无底色',"None"):ui('自动',"Auto"),highlight?'':defaultInk,reset,highlight?selected==='none'||!selected:selected===defaultInk,highlight?ui('清除底色',"Clear background color"):ui('自动文字颜色',"Automatic text color"))+
    colors.map(([name,color])=>tile(colorName(name),color,color,selected===color)).join('')
  presentMenu(anchor,markup,opt=>{
    const value=opt.getAttribute(attr)
    format(command,value===reset?(highlight?'transparent':defaultInk):value)
  },undefined,label,anchor,'button[aria-checked="true"]',false,highlight?5:6)
}
function formatMoreMenu(anchor){
  remember()
  const commands=[
    ['underline',ui('下划线',"Underline"),'⌘ U'],['removeFormat',ui('清除格式',"Clear formatting")],
    ['markdown',ui('按 Markdown 排版',"Format as Markdown")],null,
    ['justifyLeft',ui('左对齐',"Align left")],['justifyCenter',ui('居中',"Center")],['justifyRight',ui('右对齐',"Align right")]
  ]
  const markup=commands.map(item=>item?'<button data-format-command="'+item[0]+'" role="menuitem" tabindex="-1">'+icon(item[0])+
    '<span class="ellipsis">'+item[1]+'</span>'+(item[2]?'<kbd>'+item[2]+'</kbd>':'')+'</button>':'<hr role="separator">').join('')
  presentMenu(anchor,markup,opt=>opt.dataset.formatCommand==='markdown'?formatSelectionMarkdown():format(opt.dataset.formatCommand),undefined,ui('更多格式',"More formatting"),anchor)
}
// The controls are rebuilt for editing and never serialized.
function blockRange(){
  if(selection&&editor.contains(selection.commonAncestorContainer))return selection.cloneRange()
  const range=document.createRange();range.selectNodeContents(editor);range.collapse(false)
  return range
}
function elementAt(node){return node.nodeType===1?node:node.parentElement}
function selectEditorRange(range){
  editor.focus()
  const active=window.getSelection();active.removeAllRanges();active.addRange(range)
  remember()
}
function plainSelectionText(range){
  const plain=el=>/^(div|p|br|span)$/.test(el.localName)&&(!el.attributes.length||
    el.localName==='span'&&el.attributes.length===1&&el.className==='Apple-converted-space'&&/^[ \u00a0]+$/.test(el.textContent))
  for(const boundary of [range.startContainer,range.endContainer]){
    for(let el=elementAt(boundary);el&&el!==editor;el=el.parentElement){
      if(!plain(el)||Array.from(el.querySelectorAll('*')).some(child=>!plain(child)))return null
    }
  }
  const fragment=range.cloneContents()
  if(Array.from(fragment.querySelectorAll('*')).some(el=>!plain(el)))return null
  function read(parent){
    // A placeholder BR in an empty browser-generated line adds no text.
    if(parent.nodeType===1&&parent.matches('div,p')&&parent.childNodes.length===1&&parent.firstChild.localName==='br')return ''
    let text='',seen=false,afterBlock=false
    for(const child of parent.childNodes){
      const block=child.nodeType===1&&child.matches('div,p')
      const part=child.nodeType===3?child.nodeValue:child.localName==='br'?'\n':read(child)
      if(!block&&!part)continue
      if(seen&&(afterBlock||block&&!text.endsWith('\n')))text+='\n'
      text+=part;seen=true;afterBlock=block
    }
    return text
  }
  return read(fragment).replace(/\u00a0/g,' ')
}
function canInsertNoteText(){return !updateLocked&&!locking&&!pendingImports&&!composing&&!unsaved&&lib.ready&&cur()&&!cur().trash&&editor.isContentEditable}
function activeEditorRange(){
  const active=window.getSelection()
  if(!active.rangeCount)return null
  const range=active.getRangeAt(0)
  return editor.contains(range.commonAncestorContainer)?range.cloneRange():null
}
function insideCode(range){
  return [range.startContainer,range.endContainer].some(node=>elementAt(node)?.closest('pre,code'))
}
function insertNoteText(text,markup,range){
  if(!canInsertNoteText()||!range||!editor.contains(range.commonAncestorContainer))return false
  const body=cur().html
  if(markup===null&&new Blob([body,text]).size>HTML_MAX){
    toast(ui('粘贴内容太长，请分篇保存',"Pasted text is too long. Split it into multiple notes."));return false
  }
  const estimate=markup??esc(text).replace(/[ \t]/g,'&nbsp;').replace(/\r\n?|\n/g,'<div><br></div>')
  if(new Blob([body,estimate]).size>HTML_MAX){
    toast(ui('粘贴内容太长，请分篇保存',"Pasted text is too long. Split it into multiple notes."));return false
  }
  selectEditorRange(range)
  const ok=document.execCommand(markup===null?'insertText':'insertHTML',false,markup??text)
  if(ok){capture();remember()}
  return ok
}
function formatSelectionMarkdown(){
  if(!canInsertNoteText())return
  const range=selection?.cloneRange()
  if(!validSelection(range)){
    toast(ui('请先选中 Markdown 原文',"Select the Markdown source text first."));return
  }
  const text=plainSelectionText(range)
  if(text===null){
    toast(ui('请选择未排版的纯文字',"Select unformatted plain text."));return
  }
  const markup=renderNoteMarkdown(text,true)
  if(!markup){toast(ui('选中文字无法排版为 Markdown，请缩短选区后重试',"Unable to format the selected text as Markdown. Try a shorter selection."));return}
  insertNoteText(text,markup,range)
}
function blockCaret(el,end=false,select=false){
  const range=document.createRange();range.selectNodeContents(el)
  const control=el.querySelector(':scope > [data-toggle-control]')
  if(control)range.setStartAfter(control)
  if(!select)range.collapse(!end)
  selectEditorRange(range)
}
function rememberBlockClick(el){
  if(cur()?.trash)return
  const active=window.getSelection()
  if(active.isCollapsed&&!el.contains(active.anchorNode))blockCaret(el,true)
  else remember()
}
function blockSnapshot(){
  return {id:current,html:cur().html}
}
function saveBlockEdit(before,message){
  capture()
  const after=cur()
  if(unsaved||!after||current!==before.id||after.html===before.html)return
  const first=editor.firstChild,html=after.html
  const signature=JSON.stringify({...after,html:''})
  toast(message,()=>{
    const note=cur()
    if(unsaved||current!==before.id||!note||note.trash||editor.firstChild!==first||note.html!==html||
        JSON.stringify({...note,html:''})!==signature||titleField.value!==note.title||clean(editor.innerHTML)!==html){
      toast(ui('笔记已发生其他变化，无法撤销',"Other changes were made to this note. Unable to undo."));return
    }
    if(change({html:before.html}))toast(ui('已撤销',"Undone"))
  })
}
function emptyBlock(node){
  const t=document.createElement('template');t.innerHTML=clean(node.innerHTML)
  return !t.content.textContent.replace(/[\s\u200b]/g,'')&&!t.content.querySelector('img,input,table,details')
}
function prepareToggles(){
  for(const detail of editor.querySelectorAll('details[data-toggle]')){
    const label=detail.querySelector(':scope > summary')
    if(!label)continue
    let control=label.querySelector(':scope > [data-toggle-control]')
    if(!control){
      control=document.createElement('button');control.type='button';control.dataset.toggleControl='1'
      control.contentEditable='false';control.innerHTML=icon('down');label.prepend(control)
    }
    control.setAttribute('aria-expanded',String(detail.open))
    const action=detail.open?ui('折叠内容',"Collapse content"):ui('展开内容',"Expand content")
    control.title=action;control.setAttribute('aria-label',action)
  }
}
function handleToggleClick(e){
  const control=e.target.closest('[data-toggle-control]')
  const label=e.target.closest('details[data-toggle] > summary')
  if(!label)return false
  e.preventDefault()
  if(!control){rememberBlockClick(label);return false}
  const detail=label.parentElement
  detail.open=!detail.open;prepareToggles()
  if(!cur()?.trash){blockCaret(label,true);capture()}
  return true
}
function insertBlock(kind){
  if(!cur()||cur().trash)return
  const range=blockRange(),start=elementAt(range.startContainer),end=elementAt(range.endContainer)
  if(start?.closest('table,summary')||end?.closest('table,summary')){
    toast(ui('请先移到表格或折叠标题之外',"Move outside the table or disclosure heading first."));return
  }
  const bodyOf=el=>el?.closest('[data-toggle-body]')
  if(bodyOf(start)!==bodyOf(end)){toast(ui('请选择同一段落区域',"Select within the same paragraph area."));return}
  const before=blockSnapshot()
  let markup,labelSelected=false
  if(kind==='table'){
    range.collapse(false)
    markup='<table><tbody>'+('<tr>'+('<td><br></td>').repeat(2)+'</tr>').repeat(2)+'</tbody></table>'
  }else{
    const t=document.createElement('template');t.content.append(range.cloneContents())
    const chosen=clean(t.innerHTML)
    // Keep rich selections intact, including multi-line text and inline images.
    labelSelected=!!chosen&&!t.content.querySelector('div,p,h2,h3,br,blockquote,ol,ul,li,pre,table,details,img,input')
    const label=labelSelected?chosen:ui('折叠列表',"Collapsible list"),body=labelSelected||!chosen?'<br>':chosen
    markup='<details data-toggle="1" open><summary>'+label+'</summary><div data-toggle-body="1">'+body+'</div></details>'
  }
  // Native insertHTML may pull summary text into the preceding paragraph and
  // discard the summary element. Split the authored block at the real range
  // boundary, then insert the complete structure as a sibling.
  const container=bodyOf(start)||editor
  const t=document.createElement('template');t.innerHTML=markup
  const block=t.content.firstElementChild,line=document.createElement('div');line.append(document.createElement('br'))
  if(kind==='toggle'&&!range.collapsed)range.deleteContents()
  if(range.startContainer===container){
    container.insertBefore(block,container.childNodes[range.startOffset]||null)
    block.after(line)
  }else{
    let previous=range.startContainer
    while(previous.parentNode!==container)previous=previous.parentNode
    const suffix=range.cloneRange();suffix.setEndAfter(previous)
    const remainder=suffix.extractContents()
    previous.after(block,line,remainder)
    if(!previous.textContent&&!previous.hasChildNodes())previous.remove()
  }
  prepareToggles()
  if(kind==='table')blockCaret(block.rows[0].cells[0])
  else if(labelSelected)blockCaret(block.querySelector('[data-toggle-body]'))
  else blockCaret(block.querySelector('summary'),false,true)
  saveBlockEdit(before,kind==='table'?ui('已插入表格',"Table inserted"):ui('已插入折叠列表',"Collapsible list inserted"))
}
function tableCell(range){
  const cell=elementAt(range.startContainer)?.closest('td,th')
  return cell&&editor.contains(cell)&&elementAt(range.endContainer)?.closest('td,th')===cell?cell:null
}
function leaveBlock(block){
  let next=block.nextSibling
  if(!next||next.nodeType!==1||next.matches('table,details')){
    next=document.createElement('div');next.append(document.createElement('br'));block.after(next)
    capture()
  }
  blockCaret(next)
}
function newCell(row,tag='td',index=-1){
  const cell=document.createElement(tag);cell.append(document.createElement('br'))
  row.insertBefore(cell,row.cells[index]||null)
  return cell
}
function addRow(row){
  const next=document.createElement('tr');row.after(next)
  for(const cell of row.cells)newCell(next)
  return next
}
function regularTable(table){
  const rows=Array.from(table.rows),width=rows[0]?.cells.length
  return !!width&&rows.every(row=>row.cells.length===width&&Array.from(row.cells).every(cell=>cell.rowSpan===1&&cell.colSpan===1))
}
function removeTable(table){
  const before=blockSnapshot()
  const remove=()=>{
    if(current!==before.id||cur()?.html!==before.html||cur()?.trash||!table.isConnected)return
    const line=document.createElement('div');line.append(document.createElement('br'))
    table.replaceWith(line)
    if(modal.open)modal.close()
    blockCaret(line);saveBlockEdit(before,ui('已删除表格',"Table deleted"))
  }
  if(emptyBlock(table)&&Array.from(table.querySelectorAll('td,th,caption')).every(emptyBlock))remove()
  else ask(ui('删除整个表格？',"Delete the entire table?"),ui('<p>表格中的文字与内容将被删除。</p>',"<p>All text and content in the table will be deleted.</p>"),ui('删除',"Delete"),remove,true)
}
function editTable(cell,action){
  if(!cur()||cur().trash||!cell?.isConnected)return
  const table=cell.closest('table'),row=cell.parentElement,index=cell.cellIndex,rows=Array.from(table.rows)
  if(action==='exit'){leaveBlock(table);return}
  if(action==='remove-table'){removeTable(table);return}
  if(!regularTable(table)){toast(ui('合并单元格的表格暂不能调整行列',"Rows and columns cannot be adjusted in tables with merged cells."));return}
  const before=blockSnapshot()
  if(action==='add-row'){blockCaret(addRow(row).cells[index]);saveBlockEdit(before,ui('已添加行',"Row added"));return}
  if(action==='add-column'){
    let next
    for(const other of rows){const added=newCell(other,other.cells[index].localName,index+1);if(other===row)next=added}
    blockCaret(next);saveBlockEdit(before,ui('已添加列',"Column added"));return
  }
  const rowAction=action==='remove-row'
  if(rowAction?rows.length===1:row.cells.length===1){toast(ui('表格至少保留一行一列',"Keep at least one row and one column."));return}
  const removed=rowAction?Array.from(row.cells):rows.map(r=>r.cells[index])
  const remove=()=>{
    if(current!==before.id||cur()?.html!==before.html||!cell.isConnected||cur()?.trash)return
    const next=rowAction?(rows[row.rowIndex+1]||rows[row.rowIndex-1]).cells[index]:(row.cells[index+1]||row.cells[index-1])
    if(rowAction)row.remove();else removed.forEach(el=>el.remove())
    if(modal.open)modal.close()
    blockCaret(next);saveBlockEdit(before,rowAction?ui('已删除行',"Row deleted"):ui('已删除列',"Column deleted"))
  }
  if(removed.some(el=>!emptyBlock(el)))ask(rowAction?ui('删除这一行？',"Delete this row?"):ui('删除这一列？',"Delete this column?"),ui('<p>其中的文字和内容将被删除。</p>',"<p>The text and content in it will be deleted.</p>"),ui('删除',"Delete"),remove,true)
  else remove()
}
function unwrapToggle(detail){
  if(!cur()||cur().trash||!editor.contains(detail))return
  const before=blockSnapshot(),label=detail.querySelector(':scope > summary')
  const line=document.createElement('div')
  if(label){
    line.style.cssText=label.style.cssText
    for(const child of Array.from(label.childNodes)){
      if(child.nodeType!==1||!child.hasAttribute('data-toggle-control'))line.append(child)
    }
    label.remove()
  }
  if(!line.hasChildNodes())line.append(document.createElement('br'))
  const contents=document.createDocumentFragment()
  contents.append(line)
  for(const child of Array.from(detail.childNodes)){
    if(child.nodeType===1)child.removeAttribute('data-toggle-body')
    contents.append(child)
  }
  detail.replaceWith(contents)
  blockCaret(line,true);saveBlockEdit(before,ui('已转为正文',"Converted to body text"))
}
function showOutline(anchor){
  if(!cur())return
  const headings=[...editor.querySelectorAll('h2,h3')].filter(heading=>heading.textContent.trim())
  const entries=[titleField,...headings]
  const markup=entries.map((el,i)=>{
    const label=i?el.textContent.trim():titleField.value.trim()||ui('无标题笔记',"Untitled Note")
    return '<button data-toc="'+i+'" role="menuitem" tabindex="-1" class="toc-'+(i?el.localName:'title')+'" title="'+esc(label)+'"><span class="ellipsis">'+esc(label)+'</span></button>'
  }).join('')+(headings.length?'':ui('<div class="toc-hint">使用标题或小标题生成目录</div>',"<div class=\"toc-hint\">Add headings or subheadings to generate an outline</div>"))
  presentMenu(anchor,markup,opt=>{
    const el=entries[Number(opt.dataset.toc)]
    if(!el?.isConnected)return
    // Reveal a heading in a collapsed section without writing the note.
    for(let parent=el.parentElement;parent&&parent!==editor;parent=parent.parentElement){
      if(parent.matches('details[data-toggle]'))parent.open=true
    }
    prepareToggles();el.scrollIntoView({block:'start',behavior:'auto'})
    if(el===titleField)$('#scroll').scrollTop=0
  },undefined,ui('笔记目录',"Note outline"),anchor)
}
function insertContentMenu(anchor){
  remember()
  const range=blockRange(),cell=tableCell(range),detail=elementAt(range.startContainer)?.closest('details[data-toggle]')
  const items=[['table',ui('表格',"Table"),'table',()=>insertBlock('table')],['toggle',ui('折叠列表',"Collapsible list"),'toggle',()=>insertBlock('toggle')],
    ['toc',ui('目录',"Outline"),'toc',()=>showOutline(anchor)],null,['photo',ui('插入图片',"Insert photo"),'photo',()=>act('photo')],['attachment',ui('添加附件',"Add attachment"),'attachment',()=>act('attachment')]]
  if(cell)items.push(null,
    ['plus',ui('在下方添加行',"Add row below"),'add-row',()=>editTable(cell,'add-row'),true],['plus',ui('在右侧添加列',"Add column to the right"),'add-column',()=>editTable(cell,'add-column'),true],
    ['trash',ui('删除当前行',"Delete current row"),'remove-row',()=>editTable(cell,'remove-row'),true],['trash',ui('删除当前列',"Delete current column"),'remove-column',()=>editTable(cell,'remove-column'),true],
    ['trash',ui('删除整个表格',"Delete entire table"),'remove-table',()=>editTable(cell,'remove-table'),true],
    ['down',ui('退出表格',"Exit table"),'exit',()=>editTable(cell,'exit'),true])
  if(detail)items.push(null,['note',ui('转为正文',"Convert to body text"),'unwrap-toggle',()=>unwrapToggle(detail)],['down',ui('退出折叠列表',"Exit collapsible list"),'exit-toggle',()=>leaveBlock(detail)])
  const markup=items.map((item,i)=>item?'<button data-option="'+i+'" '+(item[4]?'data-table-action':'data-insert')+'="'+item[2]+'" role="menuitem" tabindex="-1">'+
    icon(item[0])+'<span class="ellipsis">'+item[1]+'</span></button>':'<hr role="separator">').join('')
  presentMenu(anchor,markup,opt=>items[Number(opt.dataset.option)][3](),undefined,ui('插入内容',"Insert content"),anchor)
}
function handleBlockKey(e){
  if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||!cur()||cur().trash||document.activeElement!==editor)return false
  const active=window.getSelection()
  if(!active.rangeCount||!editor.contains(active.getRangeAt(0).commonAncestorContainer))return false
  const range=active.getRangeAt(0),start=elementAt(range.startContainer)
  if(e.key==='Tab'){
    const cell=tableCell(range)
    if(!cell)return false
    e.preventDefault()
    const table=cell.closest('table'),cells=Array.from(table.rows).flatMap(row=>Array.from(row.cells)),index=cells.indexOf(cell)
    const next=cells[index+(e.shiftKey?-1:1)]
    if(next)blockCaret(next)
    else if(!e.shiftKey&&regularTable(table)){
      const before=blockSnapshot();blockCaret(addRow(cell.parentElement).cells[0]);saveBlockEdit(before,ui('已添加行',"Row added"))
    }
    else if(!e.shiftKey)leaveBlock(table)
    else if(table.previousElementSibling)blockCaret(table.previousElementSibling,true)
    return true
  }
  if(e.key!=='Enter'||e.shiftKey||!range.collapsed)return false
  const label=start?.closest('details[data-toggle] > summary')
  if(label){
    e.preventDefault();const detail=label.parentElement
    detail.open=true;prepareToggles();blockCaret(detail.querySelector('[data-toggle-body]'));capture();return true
  }
  const body=start?.closest('[data-toggle-body]')
  if(body&&!start?.closest('table')){
    let line=start
    while(line!==body&&line.parentElement!==body)line=line.parentElement
    if(emptyBlock(line)&&(line===body||!line.nextSibling)){
      e.preventDefault();leaveBlock(body.parentElement);return true
    }
  }
  return false
}
function filterMenu(anchor){
  const markup=Object.entries(filters).map(([id,[label,k]])=>{
    const selected=filter===id,count=notes.filter(({n})=>matches(n,id)).length
    return '<button data-filter="'+id+'" role="menuitemradio" aria-checked="'+selected+'" tabindex="-1">'+icon(k)+'<span class="ellipsis">'+label+'</span><small>'+count+'</small><span class="filter-check" aria-hidden="true">'+icon('check')+'</span></button>'
  }).join('')
  presentMenu(anchor,markup,opt=>navigate(opt.dataset.filter),undefined,ui('更多视图',"More views"),anchor,filters[filter]?'button[aria-checked="true"]':'button',true)
}
function themeMenu(anchor){
  const origin=anchor||menuOrigin||document.activeElement
  anchor=[anchor,$('[data-do="settings"]'),$('#actions'),$('#listPane header')]
    .find(el=>el?.getClientRects().length)||layout
  const markup=Object.entries(themes).map(([choice,name])=>{
    const selected=themeChoice===choice
    return '<button data-theme-choice="'+choice+'" role="menuitemradio" aria-checked="'+selected+'" tabindex="-1" title="'+name+'"><span class="theme-swatch" aria-hidden="true"></span><span class="ellipsis">'+name+'</span>'+(selected?icon('check'):'')+'</button>'
  }).join('')
  presentMenu(anchor,markup,opt=>{
    themeChoice=opt.dataset.themeChoice
    localStorage.setItem('note-theme',themeChoice)
    applyTheme()
  },undefined,ui('外观主题',"Appearance"),origin,'button[aria-checked="true"]')
}
let pendingLanguage=null
function setLanguage(code){
  if(code!=='zh-CN'&&code!=='en')return
  // A form or IME composition owns unsaved input. Finish that interaction before switching.
  if(modal.open||composing){pendingLanguage=code;return}
  pendingLanguage=null
  closeMenu(true)
  if(code===language){notifyLanguage();return}
  const previousExample=cur()?.demo?cur():null
  const previousExamples=examples
  language=code
  try{localStorage.setItem('note-language',language)}catch{}
  applyStaticLanguage()
  examples=makeExamples()
  if(filter.startsWith('tag:')&&tree){
    const oldTag=filter.slice(4)
    const isUserTag=notes.some(({n})=>!n.demo&&n.tags.includes(oldTag))
    const exampleId=Object.keys(previousExamples).find(id=>previousExamples[id].tags.includes(oldTag))
    if(!isUserTag&&exampleId)filter='tag:'+examples[exampleId].tags[0]
  }
  refreshToolbarLanguage()
  refreshSizeControls()
  const undo=$('#toast button');if(undo)undo.textContent=ui('撤销','Undo')
  if(tree){
    const scrollers=[$('#nav'),$('#list'),$('#scroll')],positions=scrollers.map(el=>el.scrollTop)
    collect();drawNav();drawList()
    if(!cur()||previousExample&&!unsaved)drawEditor(true)
    else{
      actions();meta();drawFiles(cur());prepareToggles()
      for(const view of photoViews.values())updatePhotoControls(view,{file:view.file,index:view.index},view.trash,true)
    }
    scrollers.forEach((el,i)=>el.scrollTop=positions[i])
    resizeTitle()
    scheduleSelectionToolbar()
  }
  if(photoDialog.open){
    const zoom=photoDialog.querySelector('[data-photo-zoom]')
    zoom.textContent=photoDialog.dataset.zoom==='original'?ui('适应窗口','Fit to window'):ui('原始大小','Actual size')
    if(markSession){$('#photoPreviewTitle').textContent=ui('标注 · ','Annotate · ')+markSession.file.name;updateMarkControls();markStatus(markSession)}
  }
  notifyLanguage()
  window.dispatchEvent(new Event('tipo-language'))
}
function languageMenu(anchor){
  const origin=anchor||menuOrigin||document.activeElement
  anchor=[anchor,$('[data-do="settings"]'),$('#actions')].find(el=>el?.getClientRects().length)||layout
  const markup=[['zh-CN','简体中文'],['en','English']].map(([code,name])=>'<button data-language="'+code+'" role="menuitemradio" aria-checked="'+(language===code)+'" tabindex="-1"><span class="ellipsis">'+name+'</span>'+(language===code?icon('check'):'')+'</button>').join('')
  presentMenu(anchor,markup,opt=>setLanguage(opt.dataset.language),undefined,ui('语言 · Language','Language'),origin,'button[aria-checked="true"]')
}
function applyPendingLanguage(){if(pendingLanguage!==null&&!modal.open&&!composing)setLanguage(pendingLanguage)}
modal.addEventListener('close',applyPendingLanguage)
let textSizeSelection=null
function openTextSizeDialog(){
  if(modal.open||textSizeDialog.open)return
  closeMenu(true)
  const active=window.getSelection()
  const range=active.rangeCount&&active.getRangeAt(0)
  textSizeSelection=(range&&editor.contains(range.commonAncestorContainer)?range:selection)?.cloneRange()||null
  refreshSizeControls()
  textSizeDialog.showModal()
}
textSizeDialog.addEventListener('close',()=>{
  if(textSizeSelection&&editor.contains(textSizeSelection.commonAncestorContainer)){
    selection=textSizeSelection
    if(!modal.open&&document.activeElement===editor){
      const active=window.getSelection()
      active.removeAllRanges();active.addRange(selection)
    }
  }
  textSizeSelection=null
})
function ask(label,fields,ok,fn,danger=false) {
  if(textSizeDialog.open)textSizeDialog.close()
  const form=$('#form')
  form.onchange=null
  form.innerHTML='<h2>'+esc(label)+ui('<button type="button" class="icon" aria-label="关闭">',"<button type=\"button\" class=\"icon\" aria-label=\"Close\">")+icon('x')+'</button></h2>'+fields+
    ui('<div class="buttons"><button class="secondary" type="button">取消</button><button type="submit" class="primary ',"<div class=\"buttons\"><button class=\"secondary\" type=\"button\">Cancel</button><button type=\"submit\" class=\"primary ")+(danger?'red':'')+'">'+esc(ok)+'</button></div>'
  form.querySelectorAll('button[type=button]').forEach(b=>b.onclick=()=>modal.close())
  form.onsubmit=e=>{
    e.preventDefault()
    const data=Object.fromEntries(new FormData(form))
    if(fn(data)!==false)modal.close()
  }
  modal.showModal()
  form.querySelector('input,textarea')?.focus()
}
function field(label,name,value='',max=300,extra=''){
  return '<label>'+label+'<input autocomplete="off" name="'+name+'" maxlength="'+max+'" value="'+esc(value)+'" '+extra+'></label>'
}
// Parent IDs stay stable on move/rename. Iterative traversal handles arbitrarily
// deep imports. Missing parents fall back to root, malformed loops are detached.
function validBookOrder(value){return Number.isFinite(value)&&Math.abs(value)<=Number.MAX_SAFE_INTEGER}
function folderIndex(names, raw, rawOrders={}) {
  const parent=new Map(), children=new Map([['',[]]])
  const order=[], depth=new Map(), end=new Map(), start=new Map()
  const keys=Object.keys(names).filter(id=>id!=='inbox')
  const orders=new Map(keys.filter(id=>rawOrders&&typeof rawOrders==='object'&&!Array.isArray(rawOrders)&&
    Object.hasOwn(rawOrders,id)&&validBookOrder(rawOrders[id])).map(id=>[id,rawOrders[id]]))
  for(const id of keys) children.set(id,[])
  for(const id of keys){
    const p=raw[id]
    parent.set(id,p && p!==id && children.has(p)?p:'')
  }
  const done=new Set()
  for(const id of keys){
    const path=new Set()
    let k=id
    while(k&&!done.has(k)){
      if(path.has(k)){parent.set(k,'');break}
      path.add(k);k=parent.get(k)
    }
    for(const member of path)done.add(member)
  }
  for(const id of keys) children.get(parent.get(id)).push(id)
  const codePoints=new Map(keys.map(id=>[id,Array.from(String(names[id]??'').normalize('NFC'),ch=>ch.codePointAt(0))]))
  for(const group of children.values())group.sort((a,b)=>{
    if(orders.has(a)!==orders.has(b))return orders.has(a)?-1:1
    if(orders.has(a)&&orders.get(a)!==orders.get(b))return orders.get(a)-orders.get(b)
    const left=codePoints.get(a),right=codePoints.get(b)
    for(let i=0;i<Math.min(left.length,right.length);i++){
      if(left[i]!==right[i])return left[i]-right[i]
    }
    return left.length-right.length||(a<b?-1:a>b?1:0)
  })
  const stack=children.get('').slice().reverse().map(id=>[id,0])
  while(stack.length){
    const [id,d]=stack.pop()
    if(d<0){end.set(id,order.length);continue}
    start.set(id,order.length);order.push(id);depth.set(id,d)
    stack.push([id,-1])
    const group=children.get(id)
    for(let i=group.length-1;i>=0;i--)stack.push([group[i],d+1])
  }
  const contains=(root,id)=>start.get(root)<=start.get(id)&&start.get(id)<end.get(root)
  const path=id=>{
    const namesInPath=[]
    for(let k=id;k;k=parent.get(k))namesInPath.push(names[k])
    return namesInPath.reverse().join(' / ')
  }
  return {parent,children,order,depth,end,contains,path,orders}
}
let tree
const folded=new Set((localStorage.getItem('folded-folders')||'').split(',').filter(Boolean))
function saveFold(){localStorage.setItem('folded-folders',[...folded].join(','))}
function reveal(id){
  for(let k=tree.parent.get(id);k;k=tree.parent.get(k))folded.delete(k)
  saveFold()
}
function folderRows(){
  const counts=new Map()
  for(const {n} of notes)if(!n.trash&&showsNote(n)){
    const k=keyFor(n);counts.set(k,(counts.get(k)||0)+1)
  }
  let html=''
  for(let i=0;i<tree.order.length;i++){
    const id=tree.order[i], title=books[id], depth=tree.depth.get(id)
    const branch=tree.children.get(id).length>0, closed=folded.has(id)
    const more=ib('more',ui('管理「',"Manage “")+title+ui('」',"”"),'manage:'+id,'extra')
    const toggle=branch?'<button class="branch" data-do="fold:'+id+'" aria-expanded="'+!closed+'" aria-label="'+(closed?ui('展开',"Expand "):ui('收起',"Collapse "))+esc(title)+'">'+icon('down')+'</button>':''
    html+='<div class="bookrow folder" style="--indent:'+Math.min(depth*15,72)+'px" title="'+esc(tree.path(id))+'" data-level="'+(depth+1)+'">'+
      navRow(id,branch&&!closed?'opened':'folder',title,depth? 'var(--green)':palette[(i+1)%palette.length],counts.get(id)||0,true)+
      toggle+more+'</div>'
    if(closed)i=tree.end.get(id)-1
  }
  return html+'<div class="bookrow">'+navRow('inbox','folder',bookLabel('inbox'),palette[0],counts.get('inbox')||0)+'</div>'
}
let draggedFolder='', folderDropMarks=[], folderDragFrame=0, folderDragPoint=null, folderDragClick=false
function clearFolderDrop(){
  for(const row of folderDropMarks){
    row.removeAttribute('data-folder-drop-position')
    row.removeAttribute('data-folder-drop-tail')
    row.style.removeProperty('--drop-indent')
  }
  folderDropMarks=[]
}
function folderDropAction(target,y){
  if(!tree?.parent.has(draggedFolder)||!noteImportReady())return
  const row=target?.closest('#nav .bookrow.folder,#foldersHeading')
  if(!row)return
  let parent='',before='',position='inside'
  if(row.id!=='foldersHeading'){
    const id=row.querySelector('[data-filter]')?.dataset.filter
    if(!tree.parent.has(id)||tree.contains(draggedFolder,id))return
    const rect=row.getBoundingClientRect(),fraction=(y-rect.top)/Math.max(1,rect.height)
    position=fraction<.25?'before':fraction>.75?'after':'inside'
    parent=position==='inside'?id:tree.parent.get(id)
    if(position==='before')before=id
    else if(position==='after'){
      const siblings=tree.children.get(parent).filter(k=>k!==draggedFolder)
      before=siblings[siblings.indexOf(id)+1]||''
    }
  }
  const siblings=tree.children.get(parent)
  if((!parent&&books[draggedFolder]===books.inbox)||
    siblings.some(k=>k!==draggedFolder&&books[k]===books[draggedFolder]))return
  if(tree.parent.get(draggedFolder)===parent&&
    (siblings[siblings.indexOf(draggedFolder)+1]||'')===before)return
  return {row,parent,before,position}
}
function markFolderDrop(action){
  clearFolderDrop()
  if(!action)return
  const {row,position}=action
  row.dataset.folderDropPosition=position
  folderDropMarks.push(row)
  if(position==='after'){
    const id=row.querySelector('[data-filter]').dataset.filter
    let tail=row
    while(tail.nextElementSibling?.matches('.bookrow.folder')){
      const next=tail.nextElementSibling
      if(!tree.contains(id,next.querySelector('[data-filter]').dataset.filter))break
      tail=next
    }
    if(tail!==row){
      row.dataset.folderDropTail=''
      tail.dataset.folderDropPosition=position
      tail.style.setProperty('--drop-indent',row.style.getPropertyValue('--indent'))
      folderDropMarks.push(tail)
    }
  }
}
function scrollFolderDrag(){
  folderDragFrame=0
  if(!draggedFolder||!folderDragPoint)return
  const nav=$('#nav'),rect=nav.getBoundingClientRect(),{x,y}=folderDragPoint
  if(x<rect.left||x>rect.right||y<rect.top||y>rect.bottom)return
  const edge=Math.min(36,rect.height/3)
  const amount=y<rect.top+edge?-Math.ceil((rect.top+edge-y)/4):
    y>rect.bottom-edge?Math.ceil((y-rect.bottom+edge)/4):0
  if(!amount)return
  const previous=nav.scrollTop
  nav.scrollTop+=amount
  if(nav.scrollTop===previous)return
  markFolderDrop(folderDropAction(document.elementFromPoint(x,y),y))
  folderDragFrame=requestAnimationFrame(scrollFolderDrag)
}
function endFolderDrag(){
  draggedFolder=''
  folderDragPoint=null
  cancelAnimationFrame(folderDragFrame)
  folderDragFrame=0
  clearFolderDrop()
}
document.addEventListener('dragstart',e=>{
  const button=e.target.closest?.('#nav .bookrow.folder > [data-filter]')
  if(!button)return
  if(!tree?.parent.has(button.dataset.filter)||!noteImportReady()||!e.dataTransfer){e.preventDefault();return}
  draggedFolder=button.dataset.filter
  folderDragClick=true
  closeMenu()
  e.dataTransfer.setData('application/x-tipo-folder',draggedFolder)
  e.dataTransfer.effectAllowed='move'
})
document.addEventListener('dragover',e=>{
  if(!draggedFolder)return
  // Folder drags must never become text or attachment drops in the editor.
  e.preventDefault();e.stopPropagation()
  const action=folderDropAction(e.target,e.clientY)
  if(e.dataTransfer)e.dataTransfer.dropEffect=action?'move':'none'
  markFolderDrop(action)
  folderDragPoint={x:e.clientX,y:e.clientY}
  if(!folderDragFrame)folderDragFrame=requestAnimationFrame(scrollFolderDrag)
},true)
document.addEventListener('dragleave',e=>{
  if(draggedFolder&&!e.relatedTarget){
    clearFolderDrop()
    folderDragPoint=null
  }
})
document.addEventListener('drop',e=>{
  if(!draggedFolder)return
  e.preventDefault();e.stopPropagation()
  const id=draggedFolder,action=folderDropAction(e.target,e.clientY)
  endFolderDrag()
  if(action)positionFolder(id,action.parent,action.before)
},true)
document.addEventListener('dragend',endFolderDrag)
document.addEventListener('pointerdown',()=>{
  if(draggedFolder)endFolderDrag()
  folderDragClick=false
},true)
document.addEventListener('click',e=>{
  if(folderDragClick&&e.detail&&e.target.closest('#sidebar')){
    e.preventDefault();e.stopImmediatePropagation()
  }
  folderDragClick=false
},true)
function shiftFolder(id,offset){
  const parent=tree.parent.get(id),siblings=tree.children.get(parent),index=siblings.indexOf(id)
  if(index+offset<0||index+offset>=siblings.length)return
  positionFolder(id,parent,offset<0?siblings[index-1]:siblings[index+2]||'')
}
function folderOptions(selected,omitted='',forParent=false){
  const root=forParent?'':'inbox'
  const options=(forParent?[root,...tree.order]:[...tree.order,root]).filter(k=>!omitted||!tree.contains(omitted,k))
  if(!options.includes(selected))selected=root
  return options.map(k=>
    '<option value="'+esc(k)+'" '+(k===selected?'selected':'')+'>'+esc(k?bookPath(k):ui('顶层',"Top level"))+'</option>').join('')
}
function folderError(msg){
  const input=modal.open&&($('#form input')||$('#form select'))
  if(input){
    input.setCustomValidity(msg);input.reportValidity()
    input.oninput=()=>input.setCustomValidity('')
    $('#form').onchange=()=>input.setCustomValidity('')
  }else toast(msg)
  return false
}
function checkFolder(parent,title,id=''){
  let msg=''
  if(!tree||(id&&!tree.parent.has(id))||!tree.children.has(parent))msg=ui('文件夹已更新，请重新选择',"Folder changed. Select again.")
  else if(!title)msg=ui('请输入名称',"Enter a name.")
  else if(id&&tree.contains(id,parent))msg=ui('不能将文件夹移到自身或它的子文件夹中',"A folder cannot be moved into itself or its descendants.")
  else if((!parent&&title===books.inbox)||tree.children.get(parent).some(k=>k!==id&&books[k]===title))msg=ui('同级已有这个名称，请换一个',"A folder with this name already exists at this level. Choose another name.")
  return msg?folderError(msg):true
}
function saveBookRank(id,value){
  const book=get(id)
  if(book?.kind==='book'&&book.sortOrder!==value)lib.save(id,{...book,sortOrder:value})
}
// Keep existing positions when appending to a group that has manual order.
// Old, unordered folders retain their displayed order if they are promoted.
function appendFolderOrder(group,force=false){
  const ranked=group.filter(k=>validBookOrder(get(k)?.sortOrder))
  if(!ranked.length&&!force)return undefined
  const unordered=group.filter(k=>!validBookOrder(get(k)?.sortOrder))
  let order=ranked.length?get(ranked.at(-1)).sortOrder:0
  if(validBookOrder(order+(unordered.length+1)*1024)){
    for(const id of unordered){order+=1024;saveBookRank(id,order)}
    return order+1024
  }
  group.forEach((id,i)=>saveBookRank(id,(i+1)*1024))
  return (group.length+1)*1024
}
function positionFolder(id,parent,before=''){
  if(modal.open?(!tree||composing||unsaved||pendingImports||pendingAdds||pendingExports||pendingPicker||updateLocked||locking||!lib.ready):!noteImportReady())
    return folderError(ui('请先完成当前操作',"Finish the current operation first"))
  collect()
  if(!id)return folderError(ui('文件夹已更新，请重新选择',"Folder changed. Select again."))
  if(!checkFolder(parent,books[id],id))return false
  const previous=tree.parent.get(id), siblings=tree.children.get(parent)
  if(before===id&&previous===parent)return true
  const list=siblings.filter(k=>k!==id), pos=before?list.indexOf(before):list.length
  if(pos<0)return folderError(ui('文件夹已更新，请重新选择',"Folder changed. Select again."))
  if(previous===parent&&siblings.indexOf(id)===pos)return true
  // Check stored ancestry as well as the projected tree, which can detach
  // malformed parent cycles for display.
  const ancestors=new Set([id])
  for(let k=parent;k&&get(k)?.kind==='book';k=get(k).parent){
    if(ancestors.has(k))return folderError(ui('不能将文件夹移到自身或它的子文件夹中',"A folder cannot be moved into itself or its descendants."))
    ancestors.add(k)
  }
  const book={...get(id),parent}
  if(!list.length)delete book.sortOrder
  else {
    const left=pos?get(list[pos-1]).sortOrder:null
    const right=pos<list.length?get(list[pos]).sortOrder:null
    let order=left===null?right-1024:right===null?left+1024:left+(right-left)/2
    if(!list.every(k=>validBookOrder(get(k).sortOrder))||!validBookOrder(order)||
      (left!==null&&order<=left)||(right!==null&&order>=right)){
      list.splice(pos,0,id)
      list.forEach((k,i)=>{if(k!==id)saveBookRank(k,(i+1)*1024)})
      order=(pos+1)*1024
    }
    book.sortOrder=order
  }
  lib.save(id,book)
  collect()
  reveal(id)
  drawNav();drawList();drawEditor()
  $('#nav [data-filter="'+CSS.escape(id)+'"]')?.scrollIntoView({block:'nearest'})
  return true
}
function askBook(id='',noteToMove='',parent=''){
  const original=books[id], before=tree.parent.get(id)||''
  if(id)parent=before
  const fields=field(ui('名称',"Name"),'title',original||'',50,ui('required placeholder="文件夹名称"',"required placeholder=\"Folder name\""))+
    (id?'':ui('<label>放在<select name="parent">',"<label>Location<select name=\"parent\">")+folderOptions(parent,'',true)+'</select></label>')
  ask(id?ui('重命名文件夹',"Rename folder"):parent?ui('新建子文件夹',"New subfolder"):ui('新建文件夹',"New folder"),fields,id?ui('保存',"Save"):ui('创建',"Create"),data=>{
    const title=data.title.trim(),p=id?before:data.parent
    if(id&&(books[id]!==original||tree.parent.get(id)!==before)){toast(ui('文件夹已更新，请重试',"Folder changed. Try again."));return}
    if(noteToMove&&!availableNote(noteToMove))return
    if(!checkFolder(p,title,id))return false
    const book=id||'b-'+crypto.randomUUID()
    const doc={...get(book),kind:'book',title,parent:p}
    if(!id){
      const order=appendFolderOrder(tree.children.get(p))
      if(order!==undefined)doc.sortOrder=order
    }
    lib.save(book,doc)
    collect();reveal(book)
    if(noteToMove){if(noteToMove===current&&books[filter])filter=book;pageGraph.moveFolder(noteToMove,book)}
    else if(!id)navigate(book)
    else draw()
    $('#nav .selected')?.scrollIntoView({block:'nearest'})
  })
}
function moveFolder(id){
  const original=tree.parent.get(id),title=books[id]
  ask(ui('移动「',"Move “")+books[id]+ui('」',"”"),ui('<label>移到<select name="parent">',"<label>Move to<select name=\"parent\">")+folderOptions(tree.parent.get(id),id,true)+ui('</select></label><p>其中的笔记和子文件夹将一起移动。</p>',"</select></label><p>Its notes and subfolders will move with it.</p>"),ui('移动',"Move"),({parent})=>{
    collect()
    if(tree.parent.get(id)!==original||books[id]!==title)return folderError(ui('文件夹已更新，请重新选择',"Folder changed. Select again."))
    if(!checkFolder(parent,books[id],id))return false
    if(parent===original)return true
    return positionFolder(id,parent)
  })
}
function deleteFolder(id){
  if(tree.children.get(id).length){
    ask(ui('请先移动子文件夹',"Move subfolders first"),ui('<p>「','<p>“')+esc(books[id])+ui('」中还有子文件夹。请先把它们移到其他位置，再删除这个文件夹。</p>',"” has subfolders. Move them to another location before deleting this folder.</p>"),ui('知道了',"OK"),()=>{})
    return
  }
  ask(ui('删除「',"Delete “")+books[id]+ui('」',"”"),ui('<p>其中的笔记将归入未分类，内容会保留。</p>',"<p>Its notes will be moved to Unfiled, with their contents preserved.</p>"),ui('删除文件夹',"Delete folder"),()=>{
    if(!tree.children.has(id)||tree.children.get(id).length){toast(ui('文件夹已更新，请重试',"Folder changed. Try again."));return}
    lib.save(id,null);if(filter===id)filter='inbox';draw()
  },true)
}
function clip(text='') {
  const link=urlOf(text.trim())
  ask(ui('收录网页',"Clip web page"),field(ui('网页链接',"Web link"),'url',link,4096,'type="url" required placeholder="https://…"')+field(ui('标题（选填）',"Title (optional)"),'title')+
    ui('<label>摘录或想法<textarea name="body" rows="5" placeholder="粘贴选中的文字，或写下收录的理由">',"<label>Excerpt or thoughts<textarea name=\"body\" rows=\"5\" placeholder=\"Paste selected text or explain why you are saving it\">")+esc(link?'':text)+'</textarea></label>'+
    ui('<label>存入文件夹<select name="book">',"<label>Save to folder<select name=\"book\">")+folderOptions(filter)+'</select></label>',
    ui('收录',"Clip"),data=>{
      const href=urlOf(data.url)
      if(!href||href.length>4096){toast(ui('请填写有效的 HTTP 或 HTTPS 链接',"Enter a valid HTTP or HTTPS link."));return false}
      create({title:data.title.trim()||new URL(href).hostname,link:href,html:esc(data.body).replace(/\n/g,'<br>'),book:data.book})
    })
}
function download(filename,content,type) {
  const blob=new Blob([content],{type})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=filename;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function backupBookStyles(){
  return Object.fromEntries(tree.order.map(id=>[id,get(id)?.readingStyle]).filter(([,style])=>noteImports.validStyle(style)))
}
function backupBookOrders(){
  return Object.fromEntries(tree.orders)
}
function backupListOrders(rows){
  const selected=new Set(rows.map(n=>n.id)),result={}
  for(const scope of ['all',...Object.keys(books)]){
    const order=listOrder(scope)
    if(!order)continue
    const filtered=order.filter(id=>selected.has(id))
    if(filtered.length)result[scope]=filtered
  }
  return result
}
function restoredBookStyle(styles,id){
  const value=styles&&typeof styles==='object'&&Object.hasOwn(styles,id)?styles[id]:null
  return noteImports.validStyle(value)?{readingStyle:value}:{}
}
function restoreFolders(imported,names,styles){
  // Keep the current library's relative positions and append only missing
  // folders in the imported sibling order. A legacy alphabetical group
  // remains alphabetical when neither side has manual positions.
  const byPath=new Map(tree.order.map(k=>[JSON.stringify([tree.parent.get(k),books[k]]),k]))
  const children=new Map([...tree.children].map(([p,ids])=>[p,ids.slice()]))
  const orderedParents=new Set([...imported.orders.keys()].map(k=>imported.parent.get(k)))
  const mapped=new Map(),nextOrders=new Map()
  for(const k of imported.order){
    const sourceParent=imported.parent.get(k),parent=mapped.get(sourceParent)||'',title=names[k],key=JSON.stringify([parent,title])
    const style=restoredBookStyle(styles,k)
    if(!byPath.has(key)){
      const id='b-'+crypto.randomUUID(),group=children.get(parent)||[]
      const doc={kind:'book',title,parent,...style}
      const force=orderedParents.has(sourceParent)
      let order=nextOrders.get(parent)
      if(!nextOrders.has(parent)||(force&&order===undefined)||
        (order!==undefined&&!validBookOrder(order)))order=appendFolderOrder(group,force)
      if(order!==undefined)doc.sortOrder=order
      nextOrders.set(parent,order===undefined?undefined:order+1024)
      lib.save(id,doc)
      group.push(id);children.set(parent,group);byPath.set(key,id)
    }else{
      const id=byPath.get(key),existing=get(id)
      if(style.readingStyle&&!noteImports.validStyle(existing?.readingStyle))lib.save(id,{...existing,...style})
    }
    mapped.set(k,byPath.get(key))
  }
  return mapped
}
function backup(){
  if(!lib.ready||unsaved||composing||updateLocked||locking||pendingPicker||pendingImports||pendingAdds||pendingExports){
    toast(ui('请先完成当前编辑或文件操作，再导出备份。','Finish the edit or file operation before exporting.'));return
  }
  const rows=notes.filter(x=>!x.n.demo).map(({id,n})=>pageGraph.snapshot(id,n))
  const data={format:'tipo/notes/2',books,parents:Object.fromEntries(tree.parent),bookStyles:backupBookStyles(),bookOrders:backupBookOrders(),noteOrders:backupListOrders(rows),notes:rows}
  return exportBundle(data,ui('拾页本地版','Tipo Notes Local')+'-'+new Date().toISOString().slice(0,10))
}
let pendingImports=0, pendingExports=0
async function restore(file) {
  if(file&&!/\.(json|tiponotes)$/i.test(file.name))return noteImports.importFiles([file])
  if(!file||pendingImports||locking||updateLocked||!lib.ready||unsaved||composing)return
  const bundle=/\.tiponotes$/i.test(file.name)
  if(!bundle&&file.size>256*CHUNK){toast(ui('导入文件过大',"Import file too large"));return}
  pendingImports++
  layout.inert=true
  let handoff=false
  try {
    let data, assets=[]
    if(bundle)({data,assets}=await unpack(file))
    else{
      const value=await file.text()
      if(!/\.json$/i.test(file.name))throw Error()
      data=JSON.parse(value)
      if(data.notes?.some(n=>n.files?.length))throw Error()
    }
    if(!['tipo/notes/1','tipo/notes/2'].includes(data.format)||!Array.isArray(data.notes)||!data.books||typeof data.books!=='object'||Array.isArray(data.books))throw Error()
    const names=Object.fromEntries(Object.entries(data.books).filter(([k])=>/^b-[\w-]{1,78}$/.test(k)).map(([k,v])=>[k,String(v).slice(0,50).trim()||'未命名文件夹']))
    const imported=folderIndex(names,data.format==='tipo/notes/2'?data.parents||{}:{},data.format==='tipo/notes/2'?data.bookOrders:{})
    const batch=data.notes.map(n=>{
      const copy={...blank(),title:String(n.title??'').slice(0,300),link:urlOf(n.link).slice(0,4096),html:clean(String(n.html??'')),
        tags:(Array.isArray(n.tags)?n.tags:[]).slice(0,24).map(t=>String(t).slice(0,40)),star:!!n.star,pin:!!n.pin,trash:!!n.trash}
      if(noteImports.validStyle(n.readingStyle))copy.readingStyle=n.readingStyle
      if(Number.isSafeInteger(n.created)&&n.created>=0)copy.created=n.created
      if(bundle&&n.files)copy.files=n.files.map(({name,type,size,id})=>({name:filename(name),type,size,id}))
      if(!fits(copy))throw Error()
      if(Number.isSafeInteger(n.updated)&&n.updated>=0)copy.updated=n.updated
      return {copy,source:n.book}
    })
    pageGraph.prepareRestore(batch,data.notes)
    let confirmed=false
    ask(ui('导入备份',"Import backup"),ui('<p>恢复 ',"<p>Restore ")+imported.order.length+ui(' 个文件夹和 '," folders and ")+batch.length+ui(' 篇笔记、'," notes, with ")+assets.length+ui(' 个原件。相同路径的文件夹将合并，笔记始终新增。</p>'," originals. Folders at the same path will be merged. Notes will be added as new items.</p>"),ui('导入',"Import"),()=>{
      confirmed=true
      void commitImport(imported,names,batch,assets,data.bookStyles,data.noteOrders)
    })
    modal.addEventListener('close',()=>{if(!confirmed){pendingImports--;layout.inert=false}},{once:true})
    handoff=true
  } catch {toast(ui('无法导入，请检查备份文件的格式和大小',"Import failed. Check the backup format and size."))}
  finally {if(!handoff){pendingImports--;layout.inert=false}}
}
async function commitImport(imported,names,batch,assets,bookStyles,noteOrders) {
  try{
    for(const [i,asset] of assets.entries()){
      toast(ui('正在保存原件 ',"Saving originals ")+(i+1)+' / '+assets.length)
      await lib.files.upload(asset)
    }
    // Refresh folder paths before merging the imported tree.
    if(!await lib.sync())throw Error(lib.status)
    collect()
    const mapped=restoreFolders(imported,names,bookStyles)
    pageGraph.restore(batch,mapped,noteOrders)
    navigate('all')
    if(await lib.flush())toast(ui('已导入 ',"Imported ")+batch.length+ui(' 篇笔记'," notes"))
    else toast(ui('导入仍有未保存内容，请保留窗口并重试保存。',"Some imported items are pending. Keep this window open and retry saving."))
  }catch(err){
    toast(ui('导入未完成 · ',"Import incomplete · ")+localStatus(err.message))
  }finally{pendingImports--;layout.inert=false}
}
const fileURLs=new Map(),photoViews=new Map(),photoQueue=new Set()
const photosArea=$('#photos'),photoDialog=$('#photoDialog'),previewImage=$('#photoPreview')
const markPanel=$('#photoMarkPanel'),markCanvas=$('#photoMarkCanvas'),markStage=markPanel.querySelector('.photo-mark-stage')
const markText=$('#photoMarkText'),markWidth=$('#photoMarkWidth'),markSave=$('[data-mark-save]'),markUndo=$('[data-mark-undo]')
const markColors={red:'#ed303e',yellow:'#ffd529',green:'#1fd46b',blue:'#287aff',white:'#ffffff',black:'#141414'}
let mediaTarget=null,mediaGeneration=0,photoObserver,activePreviews=0,previewView=null
let markSession=null
const inlineMarkup=f=>'<img data-file="'+f.id+'" alt="'+esc(f.name)+'">'
function releaseFiles(){
  mediaTarget=null;mediaGeneration++;activePreviews=0
  photoObserver?.disconnect();photoObserver=null;photoQueue.clear()
  for(const view of photoViews.values())discardPhoto(view)
  photosArea.replaceChildren();photosArea.hidden=true
  if(photoDialog.open)photoDialog.close()
  clearPhotoDialog()
  for(const url of fileURLs.values())URL.revokeObjectURL(url)
  fileURLs.clear()
}
function livePhoto(view){
  return current===mediaTarget&&photoViews.get(view.img)===view&&
    (editor.contains(view.img)||photosArea.contains(view.img))&&cur()?.files?.[view.index]?.id===view.file.id
}
function setPhotoState(view,state){
  view.state=state;view.img.dataset.photoState=state
  const small=state==='ready'&&view.img.naturalWidth>0&&view.img.naturalHeight>0&&
    view.img.naturalWidth<=48&&view.img.naturalHeight<=48
  view.small=small
  view.img.toggleAttribute('data-photo-small',small)
  const label=(state==='error'?ui('重试加载图片',"Retry loading photo"):state==='ready'?ui('查看图片',"View photo"):ui('加载图片',"Load photo"))+' · '+view.file.name
  view.preview.title=label;view.preview.setAttribute('aria-label',label)
  view.preview.innerHTML=icon(state==='error'?'refresh':state==='ready'?'expand':'photo')
  view.status.textContent=state==='error'?ui('图片暂不可预览',"Photo preview unavailable"):state==='loading'?ui('加载图片…',"Loading photo…"):state==='waiting'?ui('等待加载图片',"Waiting to load photo"):''
  view.status.hidden=!view.status.textContent
  const compact=small||!view.figure&&['waiting','loading'].includes(state)
  view.controls.hidden=compact
  if(compact){
    view.controls.remove()
    view.img.tabIndex=0;view.img.setAttribute('role','button');view.img.setAttribute('aria-label',label)
    view.img.title=label
  }else{
    if(view.img.nextSibling!==view.controls)view.img.after(view.controls)
    view.img.removeAttribute('tabindex');view.img.removeAttribute('role');view.img.removeAttribute('aria-label');view.img.removeAttribute('title')
  }
}
function updatePhotoControls(view,entry,trash,force=false){
  const previous=view.file,unchanged=previous?.id===entry.file.id&&previous.name===entry.file.name&&
    view.index===entry.index&&view.trash===!!trash
  view.index=entry.index;view.file=entry.file;view.trash=!!trash
  if(unchanged&&!force)return
  const download=ui('下载原件 · ',"Download original · ")+entry.file.name,remove=ui('移除附件「',"Remove attachment “")+entry.file.name+ui('」',"”")
  view.download.dataset.do='getFile:'+entry.index
  view.download.title=download;view.download.setAttribute('aria-label',download)
  view.remove.dataset.do='removeFile:'+entry.index
  view.remove.title=remove;view.remove.setAttribute('aria-label',remove);view.remove.hidden=!!trash
  setPhotoState(view,view.state)
}
function createPhotoView(img,entry,trash,figure=null){
  const controls=document.createElement('span')
  controls.className='photo-controls';controls.dataset.photoControls='';controls.contentEditable='false'
  controls.innerHTML='<span class="photo-status" role="status"></span><button type="button" class="icon" data-photo-preview></button>'+
    ib('download',ui('下载原件',"Download original"),'getFile:'+entry.index)+ib('x',ui('移除附件',"Remove attachment"),'removeFile:'+entry.index)
  const [preview,download,remove]=controls.querySelectorAll('button')
  const view={img,figure,controls,preview,download,remove,status:controls.querySelector('.photo-status'),state:'waiting'}
  photoViews.set(img,view)
  img.removeAttribute('src');img.decoding='async'
  updatePhotoControls(view,entry,trash)
  preview.onclick=e=>{e.preventDefault();e.stopPropagation();selectPhoto(view)}
  img.onkeydown=e=>{
    if(e.key!=='Enter'&&e.key!==' ')return
    e.preventDefault();e.stopPropagation();selectPhoto(view)
  }
  watchPhoto(view)
  return view
}
function discardPhoto(view){
  photoObserver?.unobserve(view.img);photoQueue.delete(view);photoViews.delete(view.img)
  view.img.onload=view.img.onerror=view.img.onkeydown=null
  for(const attr of ['data-photo-state','data-photo-small','tabindex','role','aria-label','title'])view.img.removeAttribute(attr)
  view.img.removeAttribute('src');view.controls.remove();view.figure?.remove()
  if(previewView===view){if(photoDialog.open)photoDialog.close();clearPhotoDialog()}
}
function watchPhoto(view){
  if(!('IntersectionObserver' in window)){queuePhoto(view);return}
  if(!photoObserver)photoObserver=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const view=photoViews.get(entry.target)
      if(!view)continue
      if(entry.isIntersecting)queuePhoto(view)
      else if(!view.requested&&photoQueue.delete(view))setPhotoState(view,'waiting')
    }
  },{root:$('#scroll'),rootMargin:'300px 0px'})
  photoObserver.observe(view.img)
}
function queuePhoto(view,requested=false){
  if(!livePhoto(view)||view.state==='ready')return
  if(requested)view.requested=true
  if(view.state==='loading')return
  setPhotoState(view,'loading');photoQueue.add(view);loadPhotos()
}
function loadPhotos(){
  while(activePreviews<2&&photoQueue.size){
    const view=photoQueue.values().next().value
    photoQueue.delete(view)
    if(!livePhoto(view))continue
    photoObserver?.unobserve(view.img)
    activePreviews++
    const generation=mediaGeneration
    paintPhoto(view).finally(()=>{
      if(generation!==mediaGeneration)return
      view.requested=false
      activePreviews--;loadPhotos()
    })
  }
}
async function paintPhoto(view){
  const {img,file}=view
  try{
    if(!fileURLs.has(file.id)){
      const blob=await lib.files.read(file),type=await rasterMime(blob)
      if(!livePhoto(view))return
      if(!type)throw Error(ui('图片格式不可预览',"Photo format cannot be previewed"))
      if(!fileURLs.has(file.id))fileURLs.set(file.id,URL.createObjectURL(blob.slice(0,blob.size,type)))
    }
    img.onload=()=>{if(livePhoto(view))setPhotoState(view,'ready')}
    img.onerror=()=>{
      if(!livePhoto(view))return
      img.onload=img.onerror=null;img.removeAttribute('src');setPhotoState(view,'error')
    }
    img.src=fileURLs.get(file.id)
  }catch{if(livePhoto(view))setPhotoState(view,'error')}
}
function showPhotos(){
  const n=cur()
  if(!n)return
  if(mediaTarget!==current){releaseFiles();mediaTarget=current}
  const photos=(n.files||[]).map((file,index)=>({file,index})).filter(({file})=>isPhoto(file))
  const byId=new Map(),used=new Set(),kept=new Set()
  for(const entry of photos){
    if(!byId.has(entry.file.id))byId.set(entry.file.id,[])
    byId.get(entry.file.id).push(entry)
  }
  for(const img of editor.querySelectorAll('img[data-file]')){
    const candidates=byId.get(img.dataset.file)
    if(!candidates)continue
    const entry=candidates.find(e=>!used.has(e.index)&&e.file.name===img.alt)||candidates.find(e=>!used.has(e.index))||candidates.find(e=>e.file.name===img.alt)||candidates[0]
    used.add(entry.index)
    let view=photoViews.get(img)
    const source=img.getAttribute('src'),url=fileURLs.get(entry.file.id)
    // Undo or rich-text operations may restore a previous img element state.
    if(view&&(view.file.id!==entry.file.id||(source&&source!==url)||(view.state==='ready'&&!source))){
      discardPhoto(view);view=null
    }
    if(view)updatePhotoControls(view,entry,n.trash)
    else view=createPhotoView(img,entry,n.trash)
    if(img.dataset.photoState!==view.state||img.hasAttribute('data-photo-small')!==view.small)setPhotoState(view,view.state)
    if(!view.controls.hidden&&img.nextSibling!==view.controls)img.after(view.controls)
    kept.add(view)
  }
  // Older exports sometimes recorded a photo only as an attachment. Show it
  // after the body while leaving the authored markup and attachment metadata intact.
  const existing=new Map(Array.from(photoViews.values()).filter(view=>view.figure).map(view=>[view.index,view]))
  let next=photosArea.firstElementChild
  for(const entry of photos){
    if(used.has(entry.index))continue
    let view=existing.get(entry.index)
    if(!view||view.file.id!==entry.file.id){
      const figure=document.createElement('figure'),img=document.createElement('img')
      figure.className='photo-figure';img.dataset.file=entry.file.id;img.alt=entry.file.name
      figure.append(img);photosArea.insertBefore(figure,next)
      view=createPhotoView(img,entry,n.trash,figure)
    }else updatePhotoControls(view,entry,n.trash)
    if(view.figure!==next)photosArea.insertBefore(view.figure,next)
    next=view.figure.nextElementSibling
    kept.add(view)
  }
  for(const view of photoViews.values())if(!kept.has(view))discardPhoto(view)
  const controls=new Set(Array.from(kept,view=>view.controls))
  for(const el of editor.querySelectorAll('[data-photo-controls]'))if(!controls.has(el))el.remove()
  const retained=new Set(Array.from(kept,view=>view.file.id))
  for(const [id,url] of fileURLs)if(!retained.has(id)){URL.revokeObjectURL(url);fileURLs.delete(id)}
  photosArea.hidden=!photosArea.childElementCount
}
function selectPhoto(view){
  if(!livePhoto(view))return
  if(view.state!=='ready'){queuePhoto(view,true);return}
  if(modal.open||textSizeDialog.open||photoDialog.open)return
  previewView=view
  photoDialog.querySelector('[data-photo-remove]').hidden=!!cur().trash
  photoDialog.querySelector('[data-photo-mark]').hidden=!!cur().trash
  $('#photoPreviewStatus').hidden=true
  $('#photoPreviewTitle').textContent=view.file.name
  previewImage.alt=view.file.name;previewImage.src=view.img.src
  setPhotoZoom(false);photoDialog.showModal()
}
function setPhotoZoom(original){
  photoDialog.dataset.zoom=original?'original':'fit'
  const toggle=photoDialog.querySelector('[data-photo-zoom]')
  toggle.textContent=original?ui('适应窗口',"Fit to window"):ui('原始大小',"Actual size");toggle.setAttribute('aria-pressed',String(original))
  const viewport=photoDialog.querySelector('.photo-viewport');viewport.scrollTop=viewport.scrollLeft=0
}
function clearPhotoDialog(){clearPhotoMark();previewView=null;previewImage.removeAttribute('src')}
function showPreviewStatus(message){
  const status=$('#photoPreviewStatus');status.textContent=message;status.hidden=!message
}
function markIsLive(session){
  const n=cur(),view=session.view,file=n?.files?.[session.index]
  return markSession===session&&photoDialog.open&&previewView===view&&current===session.target&&
    n?.kind==='note'&&!n.trash&&!unsaved&&n.html===session.html&&livePhoto(view)&&view.index===session.index&&
    file?.id===session.file.id&&file.name===session.file.name&&file.size===session.file.size&&file.type===session.file.type
}
function markStatus(session,message=''){
  if(markSession!==session)return
  const detail=session.tool==='text'?ui('输入文字，然后点选图片位置',"Enter text, then click a place on the photo"):ui('在图片上拖动即可标注',"Drag on the photo to annotate")
  const size=session.resized?ui(' · 大图副本已缩放至 '," · Large image resized to ")+session.base.width+' × '+session.base.height:''
  $('#photoMarkStatus').textContent=message||detail+ui(' · 保存为 PNG 副本'," · Save as a PNG copy")+size
}
function updateMarkControls(){
  const s=markSession
  if(!s)return
  markUndo.disabled=s.saving||!!s.draft||!s.ops.length||s.failed
  markSave.disabled=s.saving||!!s.draft||!s.ops.length||s.failed
  markSave.textContent=s.saving?ui('保存中…',"Saving…"):ui('保存副本',"Save copy")
  markPanel.querySelector('[data-mark-cancel]').disabled=s.saving
  for(const el of markPanel.querySelectorAll('[data-mark-tool],[data-mark-color],input,select'))el.disabled=s.saving||s.failed
  for(const el of markPanel.querySelectorAll('[data-mark-tool]'))el.setAttribute('aria-pressed',String(el.dataset.markTool===s.tool))
  for(const el of markPanel.querySelectorAll('[data-mark-color]'))el.setAttribute('aria-pressed',String(el.dataset.markColor===s.color))
  markText.hidden=s.tool!=='text'
}
function fitMarkCanvas(){
  const s=markSession
  if(!s||!markStage.clientWidth||!markStage.clientHeight)return
  const scale=Math.min(markStage.clientWidth/markCanvas.width,markStage.clientHeight/markCanvas.height,6)
  markCanvas.style.width=markCanvas.width*scale+'px'
  markCanvas.style.height=markCanvas.height*scale+'px'
}
function clearPhotoMark(){
  const s=markSession
  markSession=null
  if(s){
    if(s.frame)cancelAnimationFrame(s.frame)
    if(s.pointer!=null&&markCanvas.hasPointerCapture(s.pointer))markCanvas.releasePointerCapture(s.pointer)
    s.base.width=s.base.height=1
    markCanvas.width=markCanvas.height=1
  }
  markPanel.hidden=true;delete photoDialog.dataset.marking
}
function startPhotoMark(){
  const view=previewView,n=cur()
  if(!view||!livePhoto(view)||n?.trash||view.state!=='ready'||unsaved){showPreviewStatus(ui('当前图片不可标注，请重新打开图片',"This photo cannot be annotated. Reopen it."));return}
  if(n.files.length>=500){showPreviewStatus(ui('每篇可添加 500 个附件，已达到上限',"The 500-attachment limit per note has been reached."));return}
  const width=view.img.naturalWidth,height=view.img.naturalHeight
  if(!width||!height){showPreviewStatus(ui('图片尚未加载完成',"Photo has not finished loading."));return}
  const ordinal=view.figure?-1:Array.from(editor.querySelectorAll('img[data-file]')).indexOf(view.img)
  if(!view.figure&&ordinal<0)return
  const base=document.createElement('canvas')
  // Keep common camera resolutions intact and stay within WebKit's canvas limit.
  const scale=Math.min(1,8192/Math.max(width,height),Math.sqrt(16000000/(width*height)))
  base.width=Math.max(1,Math.floor(width*scale));base.height=Math.max(1,Math.floor(height*scale))
  try{
    const g=base.getContext('2d')
    if(!g)throw Error()
    g.drawImage(view.img,0,0,base.width,base.height)
    markCanvas.width=base.width;markCanvas.height=base.height
    const context=markCanvas.getContext('2d')
    if(!context)throw Error()
    context.drawImage(base,0,0)
    markSession={view,target:current,file:{...view.file},index:view.index,html:n.html,ordinal,base,context,
      tool:'pen',color:'red',ops:[],resized:scale<1}
    markText.value='';markWidth.value='4';showPreviewStatus('')
    markPanel.hidden=false;photoDialog.dataset.marking='';$('#photoPreviewTitle').textContent=ui('标注 · ',"Annotate · ")+view.file.name
    updateMarkControls();markStatus(markSession);fitMarkCanvas()
    markPanel.querySelector('[data-mark-tool=pen]').focus()
  }catch{
    clearPhotoMark();$('#photoPreviewTitle').textContent=view.file.name
    base.width=base.height=1;markCanvas.width=markCanvas.height=1
    showPreviewStatus(ui('无法启用图片标注，请关闭图片后重试',"Cannot start photo annotation. Close the photo and try again."))
  }
}
function cancelPhotoMark(){
  if(!markSession||markSession.saving)return
  clearPhotoMark()
  if(previewView){
    $('#photoPreviewTitle').textContent=previewView.file.name
    photoDialog.querySelector('[data-photo-mark]').focus()
  }
}
function markPoint(event){
  const box=markCanvas.getBoundingClientRect()
  return {x:Math.max(0,Math.min(markCanvas.width,(event.clientX-box.left)*markCanvas.width/box.width)),
    y:Math.max(0,Math.min(markCanvas.height,(event.clientY-box.top)*markCanvas.height/box.height))}
}
function paintMark(g,op){
  const a=op.points[0],b=op.points[op.points.length-1],dx=b.x-a.x,dy=b.y-a.y
  g.lineWidth=op.width;g.lineCap='round';g.lineJoin='round';g.strokeStyle=g.fillStyle=op.color
  g.beginPath()
  if(op.tool==='pen'){
    if(op.points.length===1){g.arc(a.x,a.y,op.width/2,0,2*Math.PI);g.fill();return}
    g.moveTo(a.x,a.y)
    for(const point of op.points.slice(1))g.lineTo(point.x,point.y)
  }else if(op.tool!=='text'&&dx===0&&dy===0)return
  else if(op.tool==='arrow'){
    const angle=Math.atan2(dy,dx),head=Math.min(Math.hypot(dx,dy)*.5,op.width*5)
    g.moveTo(a.x,a.y);g.lineTo(b.x,b.y)
    g.moveTo(b.x-head*Math.cos(angle-.55),b.y-head*Math.sin(angle-.55))
    g.lineTo(b.x,b.y);g.lineTo(b.x-head*Math.cos(angle+.55),b.y-head*Math.sin(angle+.55))
  }else if(op.tool==='rect')g.rect(a.x,a.y,dx,dy)
  else if(op.tool==='ellipse')g.ellipse((a.x+b.x)/2,(a.y+b.y)/2,Math.abs(dx)/2,Math.abs(dy)/2,0,0,Math.PI*2)
  else if(op.tool==='text'){
    const size=Math.min(markCanvas.height,Math.max(1,op.width*5))
    g.font='600 '+size+'px sans-serif';g.textBaseline='top';g.textAlign='left'
    const padding=Math.min(op.width,markCanvas.width/8),available=Math.max(1,markCanvas.width-2*padding)
    const textWidth=Math.min(available,g.measureText(op.text).width)
    const x=Math.max(padding,Math.min(a.x,markCanvas.width-textWidth-padding)),y=Math.max(0,Math.min(a.y,markCanvas.height-size))
    g.strokeStyle=op.color===markColors.white||op.color===markColors.yellow?'#141414':'#ffffff'
    g.lineWidth=Math.max(1,size*.11);g.strokeText(op.text,x,y,available);g.fillText(op.text,x,y,available);return
  }
  g.stroke()
}
function paintPhotoMark(s){
  const g=s.context
  g.clearRect(0,0,markCanvas.width,markCanvas.height);g.drawImage(s.base,0,0)
  for(const op of s.ops)paintMark(g,op)
  if(s.draft)paintMark(g,s.draft)
}
function queuePhotoMark(s){
  if(s.frame)return
  s.frame=requestAnimationFrame(()=>{
    s.frame=0
    if(markSession===s)try{paintPhotoMark(s)}catch{
      s.failed=true;updateMarkControls();markStatus(s,ui('无法绘制标注，请取消后重试',"Cannot draw annotation. Cancel and try again."))
    }
  })
}
function moveMark(s,event){
  const points=s.draft.points,point=markPoint(event)
  if(s.draft.tool==='pen'){
    const last=points[points.length-1]
    if(Math.hypot(point.x-last.x,point.y-last.y)<.25)return
    if(points.length>=4096)s.draft.points=points.filter((_,i)=>i%2===0)
    s.draft.points.push(point)
  }else points[1]=point
}
markCanvas.onpointerdown=e=>{
  const s=markSession
  if(!s||s.saving||s.failed||s.draft||e.button!==0)return
  if(s.ops.length>=200){markStatus(s,ui('已达到 200 次标注上限，请先撤销',"The limit of 200 annotations has been reached. Undo some annotations first."));return}
  e.preventDefault()
  const point=markPoint(e),scale=markCanvas.width/markCanvas.getBoundingClientRect().width
  const width=Math.max(.5,scale*Number(markWidth.value)),op={tool:s.tool,color:markColors[s.color],width,points:[point]}
  if(s.tool==='text'){
    op.text=markText.value.trim()
    if(!op.text){markText.focus();markStatus(s,ui('请先输入标注文字',"Enter annotation text first."));return}
    s.ops.push(op);queuePhotoMark(s);updateMarkControls();markStatus(s);return
  }
  s.pointer=e.pointerId;s.draft=op;markCanvas.setPointerCapture(e.pointerId)
  queuePhotoMark(s);updateMarkControls()
}
markCanvas.onpointermove=e=>{
  const s=markSession
  if(!s?.draft||s.pointer!==e.pointerId)return
  moveMark(s,e);queuePhotoMark(s)
}
function finishMark(event,keep){
  const s=markSession
  if(!s?.draft||s.pointer!==event.pointerId)return
  if(keep){
    moveMark(s,event)
    const op=s.draft,a=op.points[0],b=op.points[op.points.length-1]
    if(op.tool==='pen'||Math.hypot(b.x-a.x,b.y-a.y)>=op.width)s.ops.push(op)
  }
  s.draft=null;s.pointer=null
  if(markCanvas.hasPointerCapture(event.pointerId))markCanvas.releasePointerCapture(event.pointerId)
  queuePhotoMark(s);updateMarkControls();markStatus(s)
}
markCanvas.onpointerup=e=>finishMark(e,true)
markCanvas.onpointercancel=markCanvas.onlostpointercapture=e=>finishMark(e,false)
for(const el of markPanel.querySelectorAll('[data-mark-tool]'))el.onclick=()=>{
  if(!markSession||markSession.saving)return
  markSession.tool=el.dataset.markTool;updateMarkControls();markStatus(markSession);fitMarkCanvas()
  if(markSession.tool==='text')markText.focus()
}
for(const el of markPanel.querySelectorAll('[data-mark-color]'))el.onclick=()=>{
  if(!markSession||markSession.saving)return
  markSession.color=el.dataset.markColor;updateMarkControls()
}
markUndo.onclick=()=>{
  const s=markSession
  if(!s||s.draft||s.saving||s.failed||!s.ops.length)return
  s.ops.pop();queuePhotoMark(s);updateMarkControls();markStatus(s)
}
markPanel.querySelector('[data-mark-cancel]').onclick=cancelPhotoMark
if('ResizeObserver' in window)new ResizeObserver(fitMarkCanvas).observe(markStage)
window.addEventListener('resize',fitMarkCanvas)
function markCopyName(session,n){
  const stem=filename(session.file.name.replace(/\.[^.]+$/,'')).slice(0,490)
  const names=new Set(n.files.map(f=>f.name))
  let name=stem+'-标注.png',number=2
  while(names.has(name)){name=stem+'-标注-'+number+'.png';number++}
  return name
}
async function savePhotoMark(){
  const s=markSession
  if(!s||s.saving||s.draft||s.failed||!s.ops.length)return
  if(!markIsLive(s)){markStatus(s,ui('笔记已更新，请取消后重新标注',"Note changed. Cancel and start annotating again."));return}
  if(cur().files.length>=500){markStatus(s,ui('每篇可添加 500 个附件，已达到上限',"The 500-attachment limit per note has been reached."));return}
  s.saving=true;pendingAdds++;updateMarkControls();markStatus(s,ui('正在保存标注副本…',"Saving annotated copy…"))
  try{
    paintPhotoMark(s)
    const blob=await new Promise((resolve,reject)=>markCanvas.toBlob(b=>b?resolve(b):reject(Error(ui('无法生成 PNG 图片',"Unable to create PNG image"))),'image/png'))
    if(!markIsLive(s))throw Error(ui('笔记已更新，请取消后重新标注',"Note changed. Cancel and start annotating again."))
    const copy=await lib.files.add(new File([blob],markCopyName(s,cur()),{type:'image/png'}))
    if(!markIsLive(s))throw Error(ui('笔记已更新，请取消后重新标注',"Note changed. Cancel and start annotating again."))
    const n=cur(),files=[...n.files]
    if(files.length>=500)throw Error(ui('每篇可添加 500 个附件，已达到上限',"The 500-attachment limit per note has been reached."))
    copy.name=markCopyName(s,n);files.splice(s.index+1,0,copy)
    let html=n.html
    if(s.ordinal>=0){
      const t=document.createElement('template');t.innerHTML=clean(n.html)
      const image=t.content.querySelectorAll('img[data-file]')[s.ordinal]
      if(image?.dataset.file!==s.file.id)throw Error(ui('图片位置已变化，请取消后重新标注',"Photo position changed. Cancel and start annotating again."))
      const annotated=document.createElement('img');annotated.dataset.file=copy.id;annotated.alt=copy.name
      image.after(annotated);html=clean(t.innerHTML)
    }
    if(!fits({html}))throw Error(ui('正文超过 16 MiB，请减少内容后再标注',"Note body exceeds 16 MiB. Reduce content before annotating."))
    if(!change({html,files}))throw Error(ui('笔记已更新，请取消后重试',"Note changed. Cancel and try again."))
    if(photoDialog.open)photoDialog.close()
    clearPhotoDialog();toast(ui('标注副本已添加，原件已保留',"Annotated copy added. Original preserved."))
  }catch(err){
    if(markSession===s)markStatus(s,ui('标注未保存 · ',"Annotation could not be saved · ")+localStatus(err.message))
    else toast(ui('标注未保存 · ',"Annotation could not be saved · ")+localStatus(err.message))
  }
  finally{pendingAdds--;if(markSession===s){s.saving=false;updateMarkControls()}}
}
markSave.onclick=savePhotoMark
photoDialog.querySelector('[data-photo-mark]').onclick=startPhotoMark
photoDialog.addEventListener('cancel',e=>{
  if(markSession){e.preventDefault();cancelPhotoMark()}
})
photoDialog.addEventListener('keydown',e=>{
  if(markSession&&!e.isComposing&&(e.metaKey||e.ctrlKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&!/^(INPUT|SELECT)$/.test(e.target.tagName)){
    e.preventDefault();markUndo.click()
  }
})
photoDialog.querySelector('[data-photo-close]').onclick=()=>photoDialog.close()
photoDialog.querySelector('[data-photo-zoom]').onclick=()=>setPhotoZoom(photoDialog.dataset.zoom!=='original')
photoDialog.querySelector('[data-photo-download]').onclick=()=>{if(previewView&&livePhoto(previewView))getFile(previewView.file)}
photoDialog.querySelector('[data-photo-remove]').onclick=()=>{
  if(!previewView||!livePhoto(previewView)||cur().trash)return
  if(unsaved){toast(ui('笔记过大，请先减少内容',"Note too large. Reduce its content first."));return}
  const index=previewView.index
  photoDialog.close();clearPhotoDialog();removeFile(index)
}
photoDialog.addEventListener('close',()=>{if(!photoDialog.open)clearPhotoDialog()})
photosArea.onclick=e=>{const view=photoViews.get(e.target);if(view)selectPhoto(view)}
window.addEventListener('online',()=>{
  for(const view of photoViews.values())if(view.state==='error'){setPhotoState(view,'waiting');watchPhoto(view)}
})
function drawFiles(n){
  const area=$('#files'),files=(n?.files||[]).map((f,i)=>({f,i})).filter(({f})=>!isPhoto(f))
  area.hidden=!files.length
  if(!files.length){area.replaceChildren();return}
  area.innerHTML='<div class="files-title">'+icon('attachment')+ui('附件 · ',"Attachments · ")+files.length+'<span>'+fileLabel(files.reduce((sum,{f})=>sum+f.size,0))+'</span></div><div class="file-grid">'+files.map(({f,i})=>{
    const kind=noteImports.isPdf(f)?'pdf':'other',pdf=kind==='pdf'
    const ext=(f.name.includes('.')?f.name.split('.').pop():ui('文件',"FILE")).slice(0,5).toUpperCase()
    return '<div class="file-card"><button data-do="'+(pdf?'openOriginal:':'getFile:')+i+'" title="'+esc((pdf?ui('查看 PDF 原件 · ','Read original PDF · '):ui('下载原件 · ','Download original · '))+f.name)+'" class="get-file">'+
      '<span class="file-type '+kind+'">'+esc(ext)+'</span>'+
      '<span class="file-title"><span class="ellipsis">'+esc(f.name)+'</span><small>'+fileLabel(f.size)+'</small></span>'+icon(pdf?'external':'download')+'</button>'+
      (pdf?ib('download',ui('下载 PDF 原件 · ','Download original PDF · ')+f.name,'getFile:'+i,'file-download'):'')+
      (n.trash?'':ib('x',ui('移除附件「',"Remove attachment “")+f.name+ui('」',"”"),'removeFile:'+i))+'</div>'
  }).join('')+'</div>'
}
async function getFile(file){
  if(!file)return
  pendingExports++
  try{
    const loading=setTimeout(()=>toast(ui('正在获取原件…',"Getting original…")),450)
    let blob
    try{blob=await lib.files.read(file)}finally{clearTimeout(loading)}
    download(filename(file.name),blob,'application/octet-stream')
    toast(ui('已准备原件 · ',"Original ready · ")+fileLabel(file.size))
  }catch(err){toast(ui('下载未完成 · ',"Download incomplete · ")+localStatus(err.message))}
  finally{pendingExports--}
}
function removeFile(index){
  const file=cur()?.files?.[index],target=current
  if(!file||cur().trash)return
  ask(ui('从笔记中移除附件？',"Remove attachment from note?"),'<p>'+esc(file.name)+ui(' 将从这篇笔记中移除，其他笔记中的原件会保留。</p>'," will be removed from this note. Originals in other notes will be kept.</p>"),ui('移除',"Remove"),()=>{
    if(current!==target||cur()?.files?.[index]?.id!==file.id||cur()?.trash)return
    const files=cur().files.filter((_,i)=>i!==index)
    const t=document.createElement('template')
    t.innerHTML=cur().html
    if(!files.some(f=>f.id===file.id))for(const img of t.content.querySelectorAll('img[data-file]')){
      if(img.dataset.file===file.id)img.remove()
    }
    change({files,html:clean(t.innerHTML)})
  },true)
}
let pendingAdds=0
async function addFiles(list){
  const batch=Array.from(list||[]),target=current
  if(!batch.length||!cur()||cur().trash||unsaved||locking||updateLocked||composing)return
  if((cur().files?.length||0)+batch.length>500){toast(ui('每篇可添加 500 个附件',"Up to 500 attachments per note are allowed."));return}
  if(batch.some(f=>f.size>FILE_MAX)){toast(ui('有文件超过 256 MiB，本次未添加',"Some files exceed 256 MiB. No files were added."));return}
  pendingAdds++
  try{
    const additions=[]
    for(const file of batch){
      if(file.size>CHUNK||batch.length>1)toast(ui('正在保存原件 ',"Saving originals ")+(additions.length+1)+' / '+batch.length)
      additions.push(await lib.files.add(file))
    }
    if(current!==target||!cur()||cur().trash||unsaved||composing){toast(ui('笔记或编辑状态已变化，请重新添加附件',"The note or editing state changed. Add the attachments again."));return}
    const files=[...(cur().files||[]),...additions]
    if(files.length>500){toast(ui('每篇可添加 500 个附件',"Up to 500 attachments per note are allowed."));return}
    if(!change({files}))return
    const pics=additions.filter(isPhoto)
    if(pics.length){
      format('insertHTML',pics.map(f=>inlineMarkup(f)+'<div><br></div>').join(''))
      showPhotos()
    }
    toast(ui('已添加 ',"Added ")+additions.length+ui(' 个原件'," originals"))
  }catch(err){toast(ui('附件未添加 · ',"Attachments were not added · ")+localStatus(err.message))}
  finally{pendingAdds--}
}
// Backups store each original once. Blobs remain binary so large PDFs and
// images never have to pass through a single base64 string.
const magic='TIPONOTES/3\n'
const originals=docs=>[...new Map(docs.flatMap(n=>(n.files||[]).map(f=>[f.id,f]))).values()]
async function exportBundle(data,name,forceBundle=false){
  const all=originals(data.notes)
  if(!all.length&&!forceBundle)return download(name+'.json',JSON.stringify(data),'application/json')
  pendingExports++
  try{
    const meta=new Blob([JSON.stringify(data)]),parts=[magic+String(meta.size).padStart(12,'0')+'\n',meta]
    for(const [i,f] of all.entries()){
      toast(ui('正在备份原件 ',"Backing up originals ")+(i+1)+' / '+all.length)
      parts.push(await lib.files.read(f))
    }
    download(name+'.tiponotes',new Blob(parts),'application/octet-stream')
    toast(ui('已打包 ',"Packed ")+all.length+ui(' 个原件'," originals"))
  }catch(err){toast(ui('备份未完成 · ',"Backup incomplete · ")+localStatus(err.message))}
  finally{pendingExports--}
}
async function unpack(file){
  const head=await file.slice(0,25).text()
  if(!head.startsWith(magic)||!/^\d{12}\n$/.test(head.slice(magic.length)))throw Error()
  const length=Number(head.slice(magic.length))
  if(length>256*CHUNK||length>file.size-25)throw Error()
  let offset=25+length
  const data=JSON.parse(await file.slice(25,offset).text())
  if(data.format!=='tipo/notes/2'||!Array.isArray(data.notes))throw Error()
  const seen=new Map()
  for(const n of data.notes)if(n.files){
    if(!Array.isArray(n.files)||n.files.length>500||!n.files.every(validFile))throw Error()
    for(const f of n.files){
      if(seen.has(f.id)&&seen.get(f.id)!==f.size)throw Error()
      seen.set(f.id,f.size)
    }
  }
  const all=originals(data.notes),assets=[]
  if(all.reduce((sum,f)=>sum+f.size,offset)!==file.size)throw Error()
  for(const [i,f] of all.entries()){
    toast(ui('校验原件 ',"Verifying originals ")+(i+1)+' / '+all.length)
    const asset=await describeFile(file.slice(offset,offset+f.size))
    offset+=f.size
    if(asset.id!==f.id)throw Error()
    assets.push(asset)
  }
  return {data,assets}
}
function availableNote(id,trash=false){
  if(unsaved){toast(ui('笔记过大，请先减少内容',"Note too large. Reduce its content first."));return}
  const n=get(id)
  if(n?.kind==='note'&&!!n.trash===trash)return n
  toast(ui('笔记已更新，请重试',"Note changed. Try again."))
}
function moveNoteMenu(anchor,target,point){
  const n=availableNote(target)
  if(!n)return
  menu(anchor,[...[...tree.order,'inbox'].map(k=>[keyFor(n)===k?'check':'folder',bookPath(k),()=>{
    const latest=availableNote(target)
    if(!latest)return
    if(!Object.hasOwn(books,k)){toast(ui('文件夹已更新，请重新选择',"Folder changed. Select again."));return}
    if(keyFor(latest)===k)return
    if(target===current&&books[filter])filter=k
    reveal(k);pageGraph.moveFolder(target,k)
  }]),null,['plus',ui('新建文件夹',"New folder"),()=>askBook('',target,tree.parent.has(filter)?filter:'')]],point)
}
function editNoteTags(target){
  const n=availableNote(target)
  if(!n)return
  ask(ui('编辑标签',"Edit tags"),field(ui('用逗号或空格分隔',"Separate with commas or spaces"),'tags',n.tags.join('，'),980,ui('placeholder="灵感，待读"',"placeholder=\"Ideas, To Read\"")),ui('保存',"Save"),({tags})=>{
    const values=ids(tags.split(/[，,、\s]+/).map(t=>t.replace(/^#+/,'')).filter(Boolean))
    if(values.length>24||values.some(t=>t.length>40)){toast(ui('最多 24 个标签，每个不超过 40 字',"Up to 24 tags, 40 characters each."));return false}
    const latest=availableNote(target)
    if(!latest)return
    if(JSON.stringify(latest.tags)!==JSON.stringify(n.tags)){toast(ui('标签已更新，请重试',"Tags changed. Try again."));return}
    if(target===current&&filter.startsWith('tag:')&&!values.includes(filter.slice(4)))filter='all'
    changeNote(target,{tags:values})
  })
}
function toggleNote(target,key,value){
  const n=availableNote(target)
  if(n){
    const next=value??!n[key]
    if(!!n[key]!==next)changeNote(target,{[key]:next})
  }
}
function restoreNote(target){
  if(availableNote(target,true)&&changeNote(target,{trash:false}))toast(ui('已恢复笔记',"Note restored"))
}
function trashNote(target){
  if(availableNote(target)&&changeNote(target,{trash:true}))toast(ui('已移到废纸篓，可随时恢复',"Moved to Trash. You can restore it anytime."),()=>restoreNote(target))
}
function purgeNote(target){
  const n=availableNote(target,true)
  if(!n)return
  ask(ui('永久删除这篇笔记？',"Permanently delete this note?"),ui('<p>「','<p>“')+esc(nameOf(n))+ui('」将从本机笔记库移除，此操作无法撤销。</p>',"” will be removed from the local library. This cannot be undone.</p>"),ui('永久删除',"Delete permanently"),()=>{
    if(availableNote(target,true)){lib.save(target,null);draw(target===current)}
  },true)
}
function copyNote(target){
  const n=availableNote(target)
  if(n)create({...pageGraph.copySource(n),demo:false,title:(nameOf(n)+ui(' · 副本'," · Copy")).slice(0,300),pin:false,created:Date.now(),updated:Date.now()})
}
function editNoteSource(target){
  const n=availableNote(target)
  if(!n)return
  ask(ui('来源链接',"Source link"),field(ui('网页地址',"Web address"),'link',n.link,4096,'type="url"'),ui('保存',"Save"),data=>{
    const link=urlOf(data.link)
    if(data.link&&(!link||link.length>4096)){toast(ui('链接无效',"Invalid link"));return false}
    const latest=availableNote(target)
    if(!latest)return
    if(latest.link!==n.link){toast(ui('来源已更新，请重试',"Source changed. Try again."));return}
    changeNote(target,{link})
  })
}
function exportNote(target){
  const n=availableNote(target)
  if(!n)return
  if(n.files?.length)exportBundle({format:'tipo/notes/2',books,parents:Object.fromEntries(tree.parent),bookStyles:backupBookStyles(),bookOrders:backupBookOrders(),noteOrders:backupListOrders([{id:target}]),notes:[pageGraph.snapshot(target,n)]},filename(nameOf(n)).slice(0,75))
  else download(nameOf(n).replace(/[/:]/g,'-').slice(0,80)+'.html','<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>'+esc(nameOf(n))+'</title><style>body{max-width:760px;margin:50px auto;font:17px/1.8 system-ui;padding:0 20px;white-space:pre-wrap}img{max-width:100%}blockquote{border-left:3px solid #75a08a;padding-left:15px}</style><h1>'+esc(nameOf(n))+'</h1>'+(n.link?'<p>'+esc(n.link)+'</p>':'')+clean(n.html,true)+'</html>','text/html')
}
function noteDetails(target){
  const note=get(target)
  if(note?.kind!=='note')return
  const time=value=>value?shortTime(value,true):ui('示例笔记',"Example Note")
  const characters=summary(note).text.replace(/[\s\uDC00-\uDFFF]/g,'').length
  const rows=[[ui('创建时间',"Date created"),time(note.created)],[ui('最近编辑',"Last edited"),time(note.updated)],[ui('字数',"Character count"),characters]]
  ask(ui('笔记详情',"Note details"),'<dl class="note-details">'+rows.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>',ui('完成',"Done"),()=>{})
  $('#form .buttons .secondary').hidden=true
}
function noteMenu(anchor,target,point){
  const n=get(target)
  if(n?.kind!=='note'||!availableNote(target,!!n.trash))return
  if(n.trash){
    menu(anchor,[['undo',ui('恢复',"Restore"),()=>restoreNote(target)],['clock',ui('笔记详情',"Note details"),()=>noteDetails(target)],null,['trash',ui('永久删除',"Delete permanently"),()=>purgeNote(target),'danger']],point)
    return
  }
  const select=window.notePages?.selectMenuItem(anchor,target)
  menu(anchor,[['folder',ui('移到文件夹',"Move to folder"),()=>moveNoteMenu(anchor,target,point)],
    ...(select?[select]:[]),
    ...(window.notePages?.listStepMenu(anchor,target)||[]),
    ['pin',n.pin?ui('取消置顶',"Unpin"):ui('置顶笔记',"Pin note"),()=>toggleNote(target,'pin',!n.pin)],
    ['star',n.star?ui('取消星标',"Unstar"):ui('添加星标',"Star"),()=>toggleNote(target,'star',!n.star)],null,
    ['tag',ui('编辑标签',"Edit tags"),()=>editNoteTags(target)],['copy',ui('创建副本',"Create copy"),()=>copyNote(target)],
    ['link',n.link?ui('编辑来源',"Edit source"):ui('添加来源',"Add source"),()=>editNoteSource(target)],
    ...(!n.demo?[
      ...pageActions(target,anchor),
      null
    ]:[]),
    ['appearance',ui('阅读样式','Reading style'),()=>{if(target!==current)openNote(target);if(current===target)window.noteReader?.style(anchor,null)}],
    ['download',ui('导出 PDF','Export PDF'),()=>{if(target!==current)openNote(target);if(current===target)window.noteReader?.print()}],
    ['download',n.files?.length?ui('导出笔记与附件',"Export note and attachments"):ui('导出这篇笔记',"Export this note"),()=>exportNote(target)],
    ['clock',ui('笔记详情',"Note details"),()=>noteDetails(target)],null,
    ['trash',ui('移到废纸篓',"Move to Trash"),()=>trashNote(target),'danger']],point)
}
function pageActions(target,anchor) {
  const [child,...manage]=notePages.menuItems(target,anchor)
  return [
    child,
    ['book',ui('页面与模板','Page and templates'),()=>menu(anchor,[
      ...manage,
      ['upload',ui('导入为子页面…','Import as subpages…'),()=>noteImports.openPicker(target)]
    ])],
    ['link',ui('复制页面链接','Copy page link'),()=>pageGraph.copyLink(target)],
    ...(pageGraph.isCollection(target)||pageGraph.parent(target)?[
      ['book',ui('文集阅读与导出','Read or export collection'),()=>anthology.menu(anchor,pageGraph.isCollection(target)?target:pageGraph.root(target))]
    ]:[])
  ]
}
function folderMenu(anchor,id,point){
  if(!tree.parent.has(id))return
  const manage=fn=>()=>{if(tree.parent.has(id))fn();else toast(ui('文件夹已更新，请重试',"Folder changed. Try again."))}
  const siblings=tree.children.get(tree.parent.get(id)),index=siblings.indexOf(id)
  menu(anchor,[['plus',ui('新建子文件夹',"New subfolder"),manage(()=>askBook('','',id))],
    ['upload',ui('导入文稿或 PDF','Import documents or PDFs'),manage(()=>noteImports.openPicker(id))],
    ['appearance',ui('默认阅读样式','Default reading style'),manage(()=>window.noteReader?.style(anchor,id))],
    ['edit',ui('重命名',"Rename"),manage(()=>askBook(id))],['folder',ui('移动文件夹',"Move folder"),manage(()=>moveFolder(id))],
    ...(index>0?[['folderUp',ui('上移',"Move up"),manage(()=>shiftFolder(id,-1))]]:[]),
    ...(index<siblings.length-1?[['folderDown',ui('下移',"Move down"),manage(()=>shiftFolder(id,1))]]:[]),null,
    ['trash',ui('删除文件夹',"Delete folder"),manage(()=>deleteFolder(id)),'danger']],point)
}
function act(action,anchor) {
  if(updateLocked||composing||modal.open||textSizeDialog.open||photoDialog.open||locking||pendingImports)return
  if(!lib.ready&&!['sync','settings','lock','browser'].includes(action))return
  const n=cur()
  const [cmd,id]=action.split(':')
  switch(cmd){
    case 'new': create();break
    case 'createMenu':menu(anchor,[['note',ui('空白笔记',"Blank note"),()=>create(),'', '⌘ N'],
      ...(window.notePages?.createItems(anchor)||[]),
      ['link',ui('收录网页',"Clip web page"),()=>clip(),'', clipShortcut],['note',ui('粘贴文稿…','Paste document…'),noteImports.pasteDraft],['upload',ui('导入文稿、PDF 或备份…','Import documents, PDFs or backup…'),()=>noteImports.openPicker()],
      ...(noteImports.hasUndo?.()?[['undo',ui('撤销上次导入','Undo last import'),()=>noteImports.undoLastImport()]]:[])])
      break
    case 'clip':clip();break
    case 'type':menu(anchor,[['note',ui('正文',"Body"),()=>format('formatBlock','<div>')],['bold',ui('标题',"Heading"),()=>format('formatBlock','<h2>')],['bold',ui('小标题',"Subheading"),()=>format('formatBlock','<h3>')],['quote',ui('引用',"Quote"),()=>format('formatBlock','<blockquote>')],['code',ui('代码块',"Code block"),()=>format('formatBlock','<pre>')]])
      break
    case 'sort':{
      const scope=listScope(),mode=listSort()
      const items=[['updated',ui('最近编辑',"Last edited")],['created',ui('创建时间',"Date created")],['name',ui('标题名称',"Title")],...(scope?[['manual',ui('手动排序','Manual order')]]:[])].map(([k,s])=>[mode===k?'check':'sort',s,()=>chooseListSort(k)])
      menu(anchor,[...items,...orderRecoveryItems(scope)]);break
    }
    case 'view':toggleView();break
    case 'search':
      layout.classList.remove('collapsed','focus')
      updateFocusAction()
      if(innerWidth<=930)layout.classList.add('drawer')
      $('#search').focus();$('#search').select();break
    case 'clear':navigate(filter);break
    case 'sidebar':
      if(innerWidth<=930){layout.classList.remove('focus');layout.classList.toggle('drawer')}
      else layout.classList.toggle('collapsed')
      updateFocusAction()
      requestAnimationFrame(resizeTitle);break
    case 'back':layout.classList.remove('detail','focus');updateFocusAction();break
    case 'focus':
      layout.classList.toggle('focus')
      if(layout.classList.contains('focus'))layout.classList.remove('drawer')
      updateFocusAction();requestAnimationFrame(resizeTitle);break
    case 'filters':filterMenu(anchor);break
    case 'settings':menu(anchor,[
      ['language',ui('语言 · Language','Language'),()=>languageMenu(anchor)],
      ['appearance',ui('外观主题 · ',"Appearance · ")+themes[themeChoice],()=>themeMenu(anchor)],
      ['textSize',ui('字体大小',"Font size"),openTextSizeDialog],null,
      ['download',ui('导出全部笔记',"Export all notes"),backup],['upload',ui('导入文稿、PDF 或备份…','Import documents, PDFs or backup…'),()=>noteImports.openPicker()],null,
      ['note',showExamples?ui('隐藏示例笔记',"Hide example notes"):ui('显示示例笔记',"Show example notes"),toggleExamples],null,
      ['refresh',ui('检查更新…',"Check for updates…"),checkUpdate],
      ['lock',ui('修改本机密码…',"Change password…"),()=>changeLocalPassword()],
      ['lock',ui('锁定',"Lock"),()=>window.tipoLock()],
      ...(window.webkit?.messageHandlers?.tipoLogin?[['external',ui('在浏览器中打开',"Open in browser"),openBrowser]]:[]),
      ['note',ui('关于拾页本地版',"About Tipo Notes Local"),()=>ask(ui('拾页本地版',"Tipo Notes Local"),ui('<p>笔记与附件存储在此电脑的加密库中。浏览器和 Mac 应用共享同一本机库。可以随时导出备份。</p><p>⌘ N　新建笔记<br>⌘ K　搜索笔记<br>'+clipShortcut+'　收录网页<br>⌘ S　立即保存</p>',"<p>Notes and attachments are stored in an encrypted library on this computer. The browser and the Mac app share the same local library. You can export a backup at any time.</p><p>⌘ N New Note<br>⌘ K Search notes<br>"+clipShortcut+" Clip web page<br>⌘ S Save now</p>"),ui('知道了',"OK"),()=>{})]
    ]);break
    case 'textSize':openTextSizeDialog();break
    case 'sync':
      menu(anchor,[
        ['mac',ui('本机状态 · ',"Local status · ")+localStatus(lib.status),()=>showLocalStatus()],
        ['refresh',ui('立即保存',"Save now"),()=>lib.sync()],
        ...(window.webkit?.messageHandlers?.tipoLogin?[['external',ui('在浏览器中打开',"Open in browser"),openBrowser]]:[]),
        ['download',ui('导出全部笔记',"Export all notes"),backup],
        ['lock',ui('锁定',"Lock"),()=>window.tipoLock()]
      ]);break
    case 'lock':window.tipoLock();break
    case 'browser':openBrowser();break
    case 'import':noteImports.openPicker();break
    case 'addBook':askBook();break
    case 'fold':
      if(folded.has(id))folded.delete(id);else folded.add(id)
      saveFold();drawNav();break
    case 'toggleTags':
      tagsOpen=!tagsOpen
      localStorage.setItem('note-tags-open',tagsOpen?'yes':'no')
      drawNav();break
    case 'manage':folderMenu(anchor,id);break
    case 'move':moveNoteMenu(anchor,current);break
    case 'tags':editNoteTags(current);break
    case 'star':toggleNote(current,'star');break
    case 'pin':toggleNote(current,'pin');break
    case 'more':noteMenu(anchor,current);break
    case 'untrash':restoreNote(current);break
    case 'purge':purgeNote(current);break
    case 'attachment':chooseFile('attachment');break
    case 'getFile':getFile(n?.files?.[+id]);break
    case 'openOriginal':if(noteImports.isPdf(n?.files?.[+id]))window.noteReader?.open('original',+id);break
    case 'removeFile':removeFile(+id);break
    case 'photo':chooseFile('photo');break
    case 'task':format('insertHTML','<div><input type="checkbox">&#8203;</div>');break
    case 'quote':format('formatBlock',$('#style').dataset.style==='blockquote'?'<div>':'<blockquote>');break
    case 'textColor':colorMenu(anchor);break
    case 'highlight':colorMenu(anchor,true);break
    case 'formatMore':formatMoreMenu(anchor);break
    case 'formatToolbar':
      formatToolbarOpen=!formatToolbarOpen
      localStorage.setItem('note-format-toolbar',formatToolbarOpen?'yes':'no')
      updateFormatToolbar();scheduleSelectionToolbar();break
    case 'insertMenu':insertContentMenu(anchor);break
    case 'link':{
      const text=selection?.toString()||''
      ask(ui('插入链接',"Insert link"),field(ui('网址',"URL"),'url',urlOf(text),4096,'type="url" required placeholder="https://…"')+field(ui('显示文字',"Display text"),'text',text,600),ui('插入',"Insert"),data=>{
        const url=urlOf(data.url)
        if(!url){toast(ui('请输入 HTTP 或 HTTPS 地址',"Enter an HTTP or HTTPS address."));return false}
        modal.close()
        format('insertHTML','<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(data.text||url)+'</a>&nbsp;')
      });break
    }
    case 'bold':case 'italic':case 'underline':case 'strikeThrough':case 'removeFormat':case 'insertOrderedList':case 'insertUnorderedList':case 'undo':case 'redo':format(cmd);break
  }
}
document.addEventListener('click',e=>{
  if(updateLocked||locking||pendingImports||e.target.closest('#menu,dialog'))return
  const b=e.target.closest('[data-do],[data-filter],[data-id],[data-note-menu]')
  if(b?.getAttribute('aria-haspopup')==='menu'&&b.getAttribute('aria-expanded')==='true'){closeMenu(true);return}
  closeMenu()
  if(!b)return
  if(composing)return
  if(b.dataset.do==='view'){act('view',b);return}
  if(!lib.ready&&!['sync','settings'].includes(b.dataset.do))return
  if(unsaved&&b.dataset.do==='settings'){languageMenu(b);return}
  if(unsaved){toast(ui('笔记过大，请先减少内容',"Note too large. Reduce its content first."));return}
  if(b.dataset.noteMenu)noteMenu(b,b.dataset.noteMenu)
  else if(b.dataset.filter)navigate(b.dataset.filter)
  else if(b.dataset.id){if(!window.notePages?.handleListClick(e,b))openNote(b.dataset.id)}
  else act(b.dataset.do,b)
})
function openContext(target,point){
  const row=target.closest('#list .noterow')?.querySelector('.row')
  const folder=target.closest('#nav .bookrow.folder')?.querySelector('[data-filter]')
  const detail=target.closest('#paper')&&cur()&&!target.closest('#editor,#title,input,textarea,select,[contenteditable],a,button,#toolbar')&&window.getSelection().isCollapsed
  if(!row&&!folder&&!detail)return false
  if(composing)return true
  if(unsaved){toast(ui('笔记过大，请先减少内容',"Note too large. Reduce its content first."));return true}
  if(row)noteMenu(row,row.dataset.id,point)
  else if(folder)folderMenu(folder,folder.dataset.filter,point)
  else noteMenu($('#actions [data-do=more]')||$('#actions'),current,point)
  return true
}
let lastTouch=0
document.addEventListener('pointerdown',e=>{
  lastTouch=e.pointerType==='touch'?Date.now():0
  if(e.target.closest('#selectionToolbar,#menu'))return
  dismissSelectionToolbar()
  selectingText=e.isPrimary&&e.button===0&&!!e.target.closest('#editor')&&editor.isContentEditable
})
function endSelectionGesture(){
  if(!selectingText)return
  selectingText=false;selectionToolbarDismissed=false
  requestAnimationFrame(remember)
}
document.addEventListener('pointerup',endSelectionGesture)
document.addEventListener('pointercancel',endSelectionGesture)
document.addEventListener('contextmenu',e=>{
  if(updateLocked||locking||pendingImports||modal.open||textSizeDialog.open||photoDialog.open||e.target.closest('#menu'))return
  closeMenu()
  if(e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents||Date.now()-lastTouch<1500)return
  if(openContext(e.target,{x:e.clientX,y:e.clientY}))e.preventDefault()
})
document.addEventListener('scroll',e=>{if(!e.target.closest?.('#menu')){closeMenu(true);dismissSelectionToolbar()}},true)
document.addEventListener('selectionchange',remember)
document.addEventListener('focusin',e=>{
  if(e.target.closest('#toolbar,#actions [data-do=formatToolbar],#actions [data-do=insertMenu]')){
    const active=window.getSelection()
    if(active.rangeCount&&editor.contains(active.getRangeAt(0).commonAncestorContainer))selection=active.getRangeAt(0).cloneRange()
  }
  if(!e.target.closest('#editor,#selectionToolbar,#menu'))dismissSelectionToolbar()
})
$('#toolbar').onmousedown=e=>e.preventDefault()
$('#actions').onmousedown=e=>{
  if(e.target.closest('[data-do=formatToolbar],[data-do=insertMenu],[data-do=focus]')&&document.activeElement===editor)e.preventDefault()
}
selectionToolbar.onmousedown=e=>e.preventDefault()
$('#listPane header [data-do="view"]').onmousedown=e=>e.preventDefault()
$('#search').oninput=e=>{
  if(!lib.ready||updateLocked||unsaved||composing){if(!composing)e.target.value=query;return}
  window.notePages?.cancelSelection()
  flushEdits();query=e.target.value.toLowerCase().trim()
  if(query&&filter!=='trash')filter='all'
  current='';draw(true);$('#list').scrollTop=0
}
$('#search').onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing){
    if(composing||unsaved){e.preventDefault();return}
    layout.classList.remove('drawer','detail');e.target.blur()
  }
}
for(const field of [titleField,editor]){
  field.addEventListener('compositionstart',()=>{composing=true})
  field.addEventListener('compositionend',()=>{
    composing=false
    capture()
    applyPendingLanguage()
  })
}
titleField.addEventListener('input',e=>{resizeTitle();if(!e.isComposing)capture()})
titleField.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!composing){e.preventDefault();editor.focus()}}
editor.addEventListener('input',e=>{pendingInk=null;if(!e.isComposing)capture()})
editor.onchange=e=>{
  if(e.target.type==='checkbox'){e.target.toggleAttribute('checked',e.target.checked);capture()}
}
editor.onclick=e=>{
  if(handleToggleClick(e))return
  const view=photoViews.get(e.target)
  if(view){e.preventDefault();selectPhoto(view);return}
  if(e.target.closest('[data-photo-controls]')){e.preventDefault();return}
  const a=e.target.closest('a')
  if(a){e.preventDefault();const url=urlOf(a.href);if(url)window.open(url,'_blank','noopener,noreferrer');return}
  const cell=e.target.closest('td,th')
  if(cell)rememberBlockClick(cell)
}
let literalPaste=false
editor.addEventListener('keyup',()=>{literalPaste=false})
editor.addEventListener('blur',()=>{literalPaste=false})
editor.onkeydown=e=>{
  literalPaste=(e.metaKey||e.ctrlKey)&&e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='v'
  if(composing||e.isComposing||e.keyCode===229)return
  if(handleBlockKey(e))return
  if(!e.isComposing&&(e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='u'){
    e.preventDefault();remember();format('underline');return
  }
  if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey) {
    const line=window.getSelection().anchorNode?.parentElement?.closest('div')
    if(line&&line!==editor&&line.querySelector(':scope > input[type=checkbox]')){
      e.preventDefault()
      if(!line.textContent.replace(/\u200b/g,'').trim()){
        line.innerHTML='<br>';window.getSelection().collapse(line,0);capture();return
      }
      const next=document.createElement('div');next.innerHTML='<input type="checkbox">&#8203;'
      line.after(next);window.getSelection().collapse(next.lastChild,1);capture()
    }
  }
}
function dropEditorRange(e){
  let range=document.caretRangeFromPoint?.(e.clientX,e.clientY)
  if(!range){
    const position=document.caretPositionFromPoint?.(e.clientX,e.clientY)
    if(position){range=document.createRange();range.setStart(position.offsetNode,position.offset);range.collapse(true)}
  }
  if(range&&editor.contains(range.commonAncestorContainer)&&!elementAt(range.startContainer)?.closest('[contenteditable="false"]'))return range
  return activeEditorRange()
}
function insertTransferredText(data,range,literal=false){
  if(!canInsertNoteText()||!range)return
  const markdown=data.getData('text/markdown'),plain=data.getData('text/plain')
  const text=literal?plain||markdown:markdown||plain
  if(!text)return
  const markup=literal||insideCode(range)?null:renderNoteMarkdown(text,!!markdown)
  insertNoteText(text,markup,range)
}
async function addTransferredFiles(list,range,literal=false){
  const files=Array.from(list),file=files[0]
  if(literal||files.length!==1||!range||file.size>512*1024||!(/\.(md|markdown)$/i.test(file.name))){
    return addFiles(files)
  }
  if(!canInsertNoteText())return
  selectEditorRange(range)
  const target=current,body=cur().html,title=titleField.value,live=clean(editor.innerHTML)
  const {startContainer,startOffset,endContainer,endOffset}=range
  pendingAdds++
  try{
    let text=null
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}catch{}
    const active=activeEditorRange()
    if(!canInsertNoteText()||current!==target||cur().html!==body||titleField.value!==title||clean(editor.innerHTML)!==live||
        document.activeElement!==editor||!active||active.startContainer!==startContainer||active.startOffset!==startOffset||
        active.endContainer!==endContainer||active.endOffset!==endOffset){
      toast(ui('笔记或选区已变化，请重新加入 Markdown 文件',"The note or selection changed. Add the Markdown file again."));return
    }
    if(text&&!text.includes('\0')){
      const code=insideCode(active),markup=code?null:renderNoteMarkdown(text,true)
      if((code||markup)&&insertNoteText(text,markup,active))return
      if(clean(editor.innerHTML)!==live)return
    }
    await addFiles(files)
  }finally{pendingAdds--}
}
editor.onpaste=e=>{
  e.preventDefault()
  const literal=literalPaste;literalPaste=false
  if(!canInsertNoteText()||!e.clipboardData)return
  const range=activeEditorRange()
  if(e.clipboardData.files.length){addTransferredFiles(e.clipboardData.files,range,literal);return}
  insertTransferredText(e.clipboardData,range,literal)
}
editor.ondrop=e=>{
  e.preventDefault()
  if(!canInsertNoteText()||!e.dataTransfer)return
  const range=dropEditorRange(e)
  if(e.dataTransfer.files.length){
    const files=Array.from(e.dataTransfer.files)
    if(noteImports.isImportBatch?.(files)||files.length>1&&files.every(noteImports.isDocument))noteImports.importFiles(files)
    else addTransferredFiles(files,range)
  }else insertTransferredText(e.dataTransfer,range)
}
editor.ondragover=e=>e.preventDefault()
function noteImportReady(){return !!(lib.ready&&tree&&!pendingImports&&!pendingAdds&&!pendingExports&&!pendingPicker&&!locking&&!updateLocked&&!unsaved&&!composing&&!modal.open&&!textSizeDialog.open&&!photoDialog.open)}
function chooseImportFile(){chooseFile('restore')}
noteImports.installDropHandlers()
let pendingPicker=null
function chooseFile(id){
  if(updateLocked||locking)return
  const input=$('#'+id)
  pendingPicker=input
  if(!('oncancel' in input))window.addEventListener('focus',()=>setTimeout(()=>{
    if(pendingPicker===input){pendingPicker=null;if(id==='restore')noteImports.cancelPicker()}
  },250),{once:true})
  try{input.click()}catch{pendingPicker=null;if(id==='restore')noteImports.cancelPicker()}
}
for(const input of [$('#photo'),$('#attachment'),$('#restore')]){
  input.addEventListener('cancel',()=>{if(pendingPicker===input)pendingPicker=null;if(input.id==='restore')noteImports.cancelPicker()})
  input.addEventListener('change',e=>{
    if(pendingPicker===input)pendingPicker=null
    if(input.id==='restore')noteImports.selectedFiles(e.target.files)
    else addFiles(e.target.files)
    e.target.value=''
  })
}
document.addEventListener('keydown',e=>{
  if(updateLocked){e.preventDefault();return}
  if(document.body.classList.contains('locked')||!lib.ready||locking||pendingImports||e.isComposing||e.keyCode===229||modal.open||textSizeDialog.open||photoDialog.open)return
  if(composing){
    if((e.metaKey||e.ctrlKey)&&['n','k','s','l'].includes(e.key.toLowerCase()))e.preventDefault()
    return
  }
  if(!$('#menu').hidden){
    if(e.key==='Escape'){
      e.preventDefault()
      const floating=menuOrigin&&selectionToolbar.contains(menuOrigin)
      closeMenu(!floating)
      if(floating){restoreEditorSelection();dismissSelectionToolbar()}
      return
    }
    if(e.key==='Tab'){closeMenu(true);return}
    const items=[...$('#menu').querySelectorAll('button')]
    const index=items.indexOf(document.activeElement)
    const cols=$('#menu').classList.contains('text-palette')?6:$('#menu').classList.contains('color-palette')?5:1
    const next=e.key==='ArrowDown'?(index<0?0:(index+cols)%items.length):e.key==='ArrowUp'?(index<0?items.length-1:(index+items.length-cols)%items.length):
      cols>1&&e.key==='ArrowRight'?(index+1)%items.length:cols>1&&e.key==='ArrowLeft'?(index<0?items.length-1:(index+items.length-1)%items.length):e.key==='Home'?0:e.key==='End'?items.length-1:-1
    if(next!==-1){e.preventDefault();items[next]?.focus();return}
  }
  if((e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey)&&openContext(e.target)){
    e.preventDefault();return
  }
  if(e.key==='Escape'){
    if(window.notePages?.cancelSelection(true)){e.preventDefault();return}
    if(!selectionToolbar.hidden){e.preventDefault();restoreEditorSelection();dismissSelectionToolbar();return}
    if(unsaved){e.preventDefault();return}
    layout.classList.remove('drawer','focus')
    updateFocusAction()
    if($('#search')===document.activeElement)navigate(filter)
    return
  }
  if(!e.metaKey&&!e.ctrlKey)return
  const k=e.key.toLowerCase()
  if(k==='s'){e.preventDefault();lib.sync();return}
  const cmd=k==='n'?'new':k==='k'?'search':(isMacApp?e.code==='KeyL'&&e.altKey&&!e.shiftKey:k==='l'&&e.shiftKey)?'clip':''
  if(cmd){e.preventDefault();if(!unsaved)act(cmd)}
})
window.addEventListener('resize',()=>{resizeTitle();closeMenu(true);dismissSelectionToolbar()})
function openBrowser(){window.webkit?.messageHandlers?.tipoLogin?.postMessage('browser')}
function checkUpdate(){
  if(updateLocked)return
  const bridge=window.webkit?.messageHandlers?.tipoLogin
  if(bridge)bridge.postMessage('checkUpdate')
  else window.open('https://github.com/tipo0407/tipo-notes-local/releases/latest','_blank','noopener,noreferrer')
}
function showLocalStatus(){
  const info=lib.last?ui('最近保存检查 ',"Last save check ")+shortTime(lib.last,true):ui('正在连接本机笔记库',"Connecting to the local library")
  ask(ui('本机状态',"Local status"),'<p>'+esc(localStatus(lib.status))+'<br>'+esc(info)+ui('<br>有 ',"<br>There are ")+lib.drafts.size+ui(' 项修改等待保存。</p>'," changes waiting to be saved.</p>"),ui('立即保存',"Save now"),()=>lib.sync())
}
function hasPendingInput(){
  return unsaved||composing||pendingAdds||pendingImports||pendingExports||pendingPicker||window.noteReader?.busy()||lib.files.uploading.size||
    (markSession&&(markSession.ops.length||markSession.draft))||modal.open
}
window.tipoHasUnsaved=()=>Boolean(hasPendingInput()||lib.drafts.size||lib.sending.size)
window.addEventListener('beforeunload',e=>{
  if(window.tipoHasUnsaved()){
    flushEdits();e.preventDefault();e.returnValue=''
  }
})
window.addEventListener('blur',flushEdits)
editor.addEventListener('focusout',flushEdits)
titleField.addEventListener('focusout',flushEdits)
let locking=false,updateLocked=false
window.tipoCanQuit=async()=>{
  if(hasPendingInput()){
    toast(ui('请先完成当前编辑、导入或附件操作。',"Finish the current edit, import or attachment operation first."))
    return false
  }
  const good=await lib.flush()
  if(!good||hasPendingInput()||lib.drafts.size){
    toast(ui('仍有未保存的修改，请保持窗口打开并重试。',"Changes are still pending. Keep the window open and retry."))
    return false
  }
  return true
}
function updateIdle(){
  return Boolean(window.webkit?.messageHandlers?.tipoLogin&&lib.ready&&tree&&
    !document.body.classList.contains('locked')&&!locking&&!hasPendingInput()&&!pendingPicker&&
    !document.querySelector('dialog[open]')&&$('#menu').hidden&&!markSession&&!selectingText&&
    !lib.files.fetching.size&&!activePreviews)
}
function updateSaved(){
  return lib.online&&lib.status==='已保存'&&!!lib.last&&!lib.drafts.size&&!lib.sending.size&&!lib.inFlight
}
window.tipoCanInstallUpdate=async()=>{
  try{return updateIdle()&&await window.tipoCanQuit()&&updateIdle()&&updateSaved()}
  catch{return false}
}
window.tipoSetUpdateLock=value=>{
  if(value===false){
    if(updateLocked){updateLocked=false;document.body.inert=false}
    return true
  }
  if(value!==true||!updateIdle()||!updateSaved())return false
  if(updateLocked)return true
  updateLocked=true
  dismissSelectionToolbar()
  document.body.inert=true
  return true
}
window.tipoLock=async()=>{
  if(updateLocked||locking||pendingImports)return false
  locking=true
  layout.inert=true
  try{
    if(!await window.tipoCanQuit())return false
    return await finishLock()!==false
  }catch{
    toast(ui('锁定未完成，请重试。',"Unable to lock. Try again."))
    return false
  }finally{
    locking=false
    layout.inert=false
  }
}
window.tipoCommand=(cmd,arg)=>{
  if(updateLocked)return
  if(cmd==='language'){setLanguage(arg);return}
  if(cmd==='lock'){return window.tipoLock()}
  if(cmd==='refresh'||cmd==='sync'){return lib.sync()}
  if(composing||modal.open||textSizeDialog.open||photoDialog.open||locking||pendingImports)return
  if(cmd==='checkUpdate'){closeMenu();checkUpdate();return}
  if(cmd==='theme'){themeMenu();return}
  if(cmd==='textSize'){openTextSizeDialog();return}
  if(!lib.ready||unsaved)return
  if(cmd==='clip')clip(arg||'')
  else if(cmd==='backup')backup()
  else act(cmd)
}
lib.ordersReady=reconcileLegacyOrders
lib.orderConflict=retainOrderConflict
lib.changed=(id,replacement)=>{
  if(id&&current===id){
    current=replacement;filter='all';query=$('#search').value='';localStorage.setItem('last-note',current)
  }
  if(!composing&&!unsaved)draw()
}
lib.signal=signal
lib.error=(message,undo)=>toast(localStatus(message),undo)
document.execCommand('defaultParagraphSeparator',false,'div')
notifyLanguage()
signal()
pageGraph.start()
lib.init().catch(()=>{lib.setStatus('存储不可用');toast(ui('无法打开本机笔记库，请检查本机服务。',"Cannot open the local library. Check the local service."))})
