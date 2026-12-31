// Document imports create independent notes; paired originals stay in the
// same verified attachment vault as ordinary attachments.
window.noteImports = (() => {
  const extension = file => (file.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase()
  const textTypes = new Set(['md','markdown','txt'])
  const backupTypes = new Set(['json','tiponotes'])
  const stem = file => file.name.replace(/\.[^.]+$/, '').trim() || file.name
  const pairKey = file => stem(file).normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
  const isDocument = file => textTypes.has(extension(file)) || extension(file)==='pdf'
  const isManifest = file => file.name.normalize('NFKC').toLowerCase()==='manifest.json'
  const isImportBatch = list => {
    const files=Array.from(list||[])
    return files.some(isManifest) || (files.length>1 && files.some(isDocument) && files.every(file=>isDocument(file)||isPhoto(file)))
  }
  const importedPaths=new WeakMap()
  const undoKey='tipo-note-import-undo-v1'
  let undoRecord=null,undoMemoryOnly=false
  const isPdf = file => file?.type?.toLowerCase().split(';')[0].trim()==='application/pdf' || /\.pdf$/i.test(file?.name||'')
  const readingStyles = new Set(['default','letter','annual','travel','tech','essay'])
  const validStyle = value => readingStyles.has(value)
  let pickerTarget = null
  let dropTarget = null

  function destination(id = filter) {
    const parent=get(id)
    const parentPageId=parent?.kind==='note'&&!parent.trash&&!parent.demo?id:''
    return {
      book:parentPageId?keyFor(parent):Object.hasOwn(books,id)?id:'inbox',
      parentPageId,
      view:id,
      star:id==='star',
      tags:id?.startsWith('tag:')?[id.slice(4)]:[],
      navigation:{filter,current,query}
    }
  }

  function stillHere(target) {
    return target.navigation.filter===filter &&
      target.navigation.current===current && target.navigation.query===query
  }

  function assertDestination(target) {
    if(target.parentPageId){
      const parent=get(target.parentPageId)
      if(!parent||parent.kind!=='note'||parent.trash||parent.demo||keyFor(parent)!==target.book)
        throw Error(ui('目标页面已移动或删除，请重新选择','The destination page was moved or deleted. Select another page.'))
    }
    if(!Object.hasOwn(books,target.book) || (target.book!=='inbox' && get(target.book)?.kind!=='book')){
      throw Error(ui('目标文件夹已删除，请重新选择','The destination folder was deleted. Select another folder.'))
    }
  }

  // Each input occurrence is either paired once or imported independently;
  // picking multiple files with identical names cannot overwrite any of them.
  function pairFiles(files) {
    const groups = new Map()
    for(const [index,file] of files.entries()){
      const key = pairKey(file)
      if(!groups.has(key))groups.set(key,{text:[],pdf:[]})
      const group=groups.get(key)
      group[extension(file)==='pdf'?'pdf':'text'].push({file,index})
    }
    const result=[]
    for(const {text,pdf} of groups.values()){
      // Explicit Markdown takes priority if both .txt and .md share a name.
      text.sort((a,b)=>Number(extension(a.file)==='txt')-Number(extension(b.file)==='txt'))
      for(let i=0;i<Math.max(text.length,pdf.length);i++){
        const a=text[i],b=pdf[i]
        result.push({text:a?.file,pdf:b?.file,index:Math.min(a?.index??Infinity,b?.index??Infinity)})
      }
    }
    return result.sort((a,b)=>a.index-b.index)
  }

  function parseBody(text,mode) {
    if(text.includes('\0') || !text.trim())throw Error(ui('文稿为空或包含无效文本','The document is empty or contains invalid text'))
    if(new Blob([text]).size>HTML_MAX)throw Error(ui('文稿超过 16 MiB','The document exceeds 16 MiB'))
    // Explicit TXT stays literal. Keep the source if Markdown contains only
    // definitions or other content that would render as an empty note.
    const markup=mode==='text'?null:renderNoteMarkdown(text,mode==='markdown',HTML_MAX)
    const html=markup ?? esc(text.replace(/\r\n?/g,'\n')).replace(/\n/g,'<br>')
    if(new Blob([html]).size>HTML_MAX)throw Error(ui('转换后的正文超过 16 MiB','The converted body exceeds 16 MiB'))
    return html
  }

  async function parseText(file) {
    if(file.size>HTML_MAX)throw Error(ui('文稿超过 16 MiB','The document exceeds 16 MiB'))
    let text
    try {
      text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    } catch {
      throw Error(ui('文稿必须为有效的 UTF-8 文本','The document must contain valid UTF-8 text'))
    }
    return parseBody(text,extension(file)==='txt'?'text':'markdown')
  }

  async function verifyPDF(file) {
    if(file.size>FILE_MAX)throw Error(ui('PDF 超过 256 MiB','The PDF exceeds 256 MiB'))
    const header=await file.slice(0,1024).text()
    if(!/%PDF-\d\.\d/.test(header))throw Error(ui('文件不是有效的 PDF','The file is not a valid PDF'))
  }

  // Manifest references are paths inside the selected files, never URLs or
  // filesystem paths. NFC preserves distinct names across supported platforms.
  function normalizedPath(value) {
    if(typeof value!=='string'||!value||value.length>2048||
        /[\\\x00-\x1f]/.test(value)||value.startsWith('/')||value.split('/').some(part=>!part||part==='.'||part==='..')||/^[a-z][a-z0-9+.-]*:/i.test(value))
      throw Error(ui('无效文件路径','Invalid file path')+' · '+String(value).slice(0,100))
    return value.normalize('NFC')
  }

  function filePath(file) {return normalizedPath(importedPaths.get(file)||file.webkitRelativePath||file.name)}
  const normTitle = title => title.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
  const manifestFields = ['sortOrder','year','icon','collection','seriesId','readingStyle','childStyle','template']

  function metadataFor(page) {
    const result={}
    for(const field of manifestFields){
      if(!Object.hasOwn(page,field))continue
      const v=page[field]
      const valid=field==='year'?Number.isInteger(v)&&v>=1&&v<=9999:
        field==='sortOrder'?Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER:
        field==='readingStyle'||field==='childStyle'?validStyle(v):
        field==='collection'||field==='template'?typeof v==='boolean':
        typeof v==='string'&&v.length>0&&v.length<=(field==='icon'?64:128)
      if(!valid)throw Error(ui('无效页面属性','Invalid page property')+' · '+field)
      if(v!==false)result[field]=v
    }
    return result
  }

  async function loadManifest(files,manifestFile) {
    if(manifestFile.size>1024*1024)throw Error(ui('manifest.json 超过 1 MiB','manifest.json exceeds 1 MiB'))
    let manifest
    try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await manifestFile.arrayBuffer()))}
    catch{throw Error(ui('manifest.json 格式错误','Invalid manifest.json'))}
    if(!manifest||manifest.version!==1||!Array.isArray(manifest.pages)||!manifest.pages.length||manifest.pages.length>2000)
      throw Error(ui('manifest.json 需要 version: 1 和 1–2000 个 pages','manifest.json requires version: 1 and 1–2000 pages'))
    const fullPath=filePath(manifestFile)
    const dir=fullPath.slice(0,fullPath.lastIndexOf('/')+1)
    const available=new Map()
    for(const file of files){
      if(file===manifestFile)continue
      const path=filePath(file)
      if(path.split('/').some(part=>part==='.DS_Store'||part==='__MACOSX'))continue
      if(!path.startsWith(dir))throw Error(ui('文件不在文集目录内','File is outside the collection directory')+' · '+path)
      const relative=path.slice(dir.length)
      if(available.has(relative))throw Error(ui('文件路径重名','Duplicate file path')+' · '+relative)
      available.set(relative,file)
    }
    const used=new Set(), index=new Map(), children=new Map()
    function reference(path,check){
      const key=normalizedPath(path),file=available.get(key)
      if(!file)throw Error(ui('缺少文件','Missing file')+' · '+key)
      if(!check(file))throw Error(ui('文件类型不符','Unexpected file type')+' · '+key)
      used.add(key)
      return file
    }
    for(const [position,page] of manifest.pages.entries()){
      if(!page||typeof page!=='object'||Array.isArray(page)||typeof page.id!=='string'||
          !/^[^\s\x00-\x1f]{1,200}$/.test(page.id)||index.has(page.id))
        throw Error(ui('页面 id 无效或重名','Invalid or duplicate page id'))
      const parentKey=page.parentPageId??page.parent??''
      if(typeof parentKey!=='string'||(page.parentPageId!=null&&page.parent!=null&&page.parentPageId!==page.parent))
        throw Error(ui('无效父页','Invalid parent page')+' · '+page.id)
      const markdown=page.markdown??page.md
      if(page.markdown!=null&&page.md!=null&&page.markdown!==page.md)throw Error(ui('重复文稿属性','Conflicting Markdown references')+' · '+page.id)
      const text=markdown==null?null:reference(markdown,file=>textTypes.has(extension(file)))
      const pdf=page.pdf==null?null:reference(page.pdf,file=>extension(file)==='pdf')
      const title=page.title??(text||pdf?stem(text||pdf):'')
      if(typeof title!=='string'||!title.trim()||title.length>300)throw Error(ui('页面标题无效','Invalid page title')+' · '+page.id)
      if(page.attachments!=null&&!Array.isArray(page.attachments))throw Error(ui('附件应为文件名数组','Attachments must be an array of filenames')+' · '+title)
      const attachments=(page.attachments||[]).map(path=>reference(path,isPhoto))
      const cover=page.cover==null?null:reference(page.cover,isPhoto)
      if(new Set(attachments).size!==attachments.length)throw Error(ui('重复附件','Duplicate attachment')+' · '+title)
      if(cover&&!attachments.includes(cover))attachments.push(cover)
      if(attachments.length+Number(!!pdf)>500)throw Error(ui('每篇最多 500 个附件','Up to 500 attachments per page')+' · '+title)
      const metadata=metadataFor(page)
      const item={key:page.id,parentKey,title:title.trim(),text,pdf,attachments,cover,metadata,position}
      index.set(item.key,item)
      if(!children.has(parentKey))children.set(parentKey,[])
      children.get(parentKey).push(item)
    }
    const siblings=new Map()
    for(const item of index.values()){
      if(item.parentKey&&!index.has(item.parentKey))throw Error(ui('缺少父页','Missing parent page')+' · '+item.parentKey)
      const key=JSON.stringify([item.parentKey,normTitle(item.title)])
      siblings.set(key,(siblings.get(key)||0)+1)
    }
    for(const item of index.values())item.sameTitle=siblings.get(JSON.stringify([item.parentKey,normTitle(item.title)]))>1
    const unused=[...available.keys()].filter(key=>!used.has(key))
    if(unused.length)throw Error(ui('未引用的文件','Unreferenced files')+' · '+unused.slice(0,6).join(', ')+(unused.length>6?' …':''))
    const ordered=[]
    function sorted(key){return [...(children.get(key)||[])].sort((a,b)=>
      (a.metadata.sortOrder??a.position)-(b.metadata.sortOrder??b.position)||a.position-b.position)}
    const stack=sorted('').reverse().map(item=>({item,depth:0,rootKey:item.key}))
    while(stack.length){
      const {item,depth,rootKey}=stack.pop()
      if(depth>1000)throw Error(ui('文集层级过深','Collection nesting is too deep'))
      item.depth=depth
      item.sourceId=JSON.stringify([rootKey,item.key])
      const descendants=sorted(item.key)
      if(descendants.length)item.metadata.collection=true
      ordered.push(item)
      for(const child of descendants.reverse())stack.push({item:child,depth:depth+1,rootKey})
    }
    if(ordered.length!==index.size)throw Error(ui('父子页面存在循环','Page hierarchy contains a cycle'))
    for(const item of ordered){
      if(!item.text&&!item.pdf&&!item.attachments.length&&!item.metadata.collection&&!item.metadata.template)
        throw Error(ui('页面缺少文稿或附件','Page has no document or attachments')+' · '+item.title)
    }
    return ordered
  }

  function documentItems(files) {
    if(!files.every(file=>isDocument(file)||isPhoto(file)))
      throw Error(ui('请选择 Markdown、文本、PDF 或图片附件','Select Markdown, text, PDF, or image attachments'))
    const items=pairFiles(files.filter(isDocument)).map((pair,position)=>({
      ...pair,key:String(position),parentKey:'',title:stem(pair.text||pair.pdf).slice(0,300),attachments:[],metadata:{},position,depth:0
    }))
    if(!items.length)throw Error(ui('请同时选择文稿或 manifest.json','Select a document or manifest.json with the images'))
    for(const file of files.filter(isPhoto)){
      const matching=items.filter(item=>normTitle(item.title)===pairKey(file))
      const item=items.length===1?items[0]:matching.length===1?matching[0]:null
      if(!item)throw Error(ui('图片无法确定所属页面，请使用 manifest.json','Cannot assign image to a page. Use manifest.json')+' · '+file.name)
      item.attachments.push(file)
      if(item.attachments.length+Number(!!item.pdf)>500)throw Error(ui('每篇最多 500 个附件','Up to 500 attachments per page'))
    }
    return items
  }

  async function prepareItems(items) {
    const assets=new Map()
    async function prepareAsset(file,pdf) {
      if(!assets.has(file)){
        if(file.name.length>512||file.size>FILE_MAX)throw Error(ui('附件名称或大小超出限制','Attachment name or size exceeds the limit')+' · '+file.name)
        let type
        if(pdf){await verifyPDF(file);type='application/pdf'}
        else {
          type=await rasterMime(file)
          if(!type)throw Error(ui('无效的图片文件','Invalid image file')+' · '+file.name)
        }
        const asset=await describeFile(file)
        const descriptor={id:asset.id,size:asset.size,name:filename(file.name).slice(0,512),type}
        assets.set(file,{asset,descriptor})
      }
      return assets.get(file)
    }
    for(const [i,item] of items.entries()){
      toast(ui('正在读取文稿 ','Reading documents ')+(i+1)+' / '+items.length)
      try{
        item.html=item.text?await parseText(item.text):''
        item.assets=[]
        if(item.pdf)item.assets.push(await prepareAsset(item.pdf,true))
        for(const file of item.attachments)item.assets.push(await prepareAsset(file,false))
        if(item.cover)item.metadata.cover=(await prepareAsset(item.cover,false)).descriptor.id
      }catch(error){throw Error(item.title+' · '+error.message)}
    }
    return items
  }

  function makeNote(target, title, html, files=[]) {
    return {...blank(target.book),title:title.slice(0,300),html,files,star:target.star,tags:target.tags}
  }

  function existingNotes() {
    return [...lib.keys()].map(id=>({id,n:get(id)})).filter(({n})=>n?.kind==='note'&&!n.demo&&!n.trash)
  }

  const fileIdentity=files=>JSON.stringify((files||[]).map(f=>[f.id,f.name,f.size]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))
  function sameBody(item,n) {
    return (item.html||'')===(n.html||'')&&fileIdentity(item.assets.map(a=>a.descriptor))===fileIdentity(n.files)
  }
  function sameContent(item,n) {
    const ids=files=>JSON.stringify((files||[]).map(file=>file.id).sort())
    return (item.html||'')===(n.html||'')&&ids(item.assets.map(a=>a.descriptor))===ids(n.files)
  }
  function sameProperties(item,n) {
    return Object.entries(item.metadata).every(([field,value])=>n[field]===value)
  }

  function conflictFamilyTitle(title,candidate) {
    const suffix=candidate.match(/ · (?:冲突副本|Conflict copy)(?: \d+)?$/i)?.[0]
    return !!suffix&&normTitle(candidate)===normTitle(title.slice(0,300-suffix.length)+suffix)
  }

  function buildPlan(items,target,preferredIds=new Map()) {
    assertDestination(target)
    const existing=existingNotes(), knownIds=new Set(lib.keys())
    const byParent=new Map(), itemMap=new Map(), planned=[], byPlannedTitle=new Map(), claimed=new Set()
    const parentKey=(parent,title)=>JSON.stringify([parent||'',normTitle(title)])
    for(const {id,n} of existing){
      if(n.book!==target.book)continue
      const key=parentKey(n.parentPageId,n.title)
      if(!byParent.has(key))byParent.set(key,[])
      byParent.get(key).push({id,n})
    }
    const reserved=new Set(byParent.keys())
    const nextOrder=new Map()
    for(const item of items){
      const parent=item.parentKey?itemMap.get(item.parentKey).id:target.parentPageId||''
      const key=parentKey(parent,item.title)
      const matches=byParent.get(key)||[]
      const copies=existing.filter(({n})=>n.book===target.book&&(n.parentPageId||'')===parent&&conflictFamilyTitle(item.title,n.title))
      const family=[...matches,...copies]
      const matchingContent=({n})=>sameBody(item,n)&&sameProperties(item,n)
      const available=entry=>!claimed.has(entry.id)
      // Manifest page IDs distinguish identical siblings and their subtrees.
      // Prefer their previously imported copies, even if the order changed.
      const owned=item.sourceId?existing.filter(({n})=>
        n.book===target.book&&(n.parentPageId||'')===parent&&n.importSourceId===item.sourceId):[]
      const fallback=family.filter(({n})=>!item.sourceId||!n.importSourceId&&!item.sameTitle)
      const identical=owned.find(entry=>family.some(member=>member.id===entry.id)&&available(entry)&&matchingContent(entry))||
        (!owned.length?fallback.find(entry=>available(entry)&&matchingContent(entry)):null)
      const conflict=owned[0]||matches[0]
      const contentMatch=!conflict&&(item.html||item.assets.length)?existing.find(({n})=>
        n.book===target.book&&sameContent(item,n)):null
      const prior=byPlannedTitle.get(key)
      const duplicateInBatch=!conflict&&reserved.has(key)
      const preferred=preferredIds.get(item.key)
      const id=identical?.id||(preferred&&!knownIds.has(preferred)&&!claimed.has(preferred)?preferred:crypto.randomUUID())
      const row={...item,title:identical?.n.title||item.title,parent,id,existing:identical||conflict||contentMatch||
        (prior?{id:prior.id,n:{html:prior.html,files:prior.assets.map(entry=>entry.descriptor)}}:null),
        status:identical?'same':conflict||duplicateInBatch?'conflict':contentMatch?'duplicate':'new'}
      if(row.status==='conflict'){
        const suffix=ui(' · 冲突副本',' · Conflict copy')
        for(let i=1;;i++){
          const tail=suffix+(i===1?'':' '+i)
          row.title=item.title.slice(0,300-tail.length)+tail
          if(!reserved.has(parentKey(parent,row.title)))break
        }
      }
      if(row.status!=='same'){
        reserved.add(parentKey(parent,row.title))
        byPlannedTitle.set(key,row)
        if(parent||items.length>1||Object.hasOwn(item.metadata,'sortOrder')){
          if(!nextOrder.has(parent))nextOrder.set(parent,window.pageGraph?.appendOrder(parent)??0)
          const value=item.metadata.sortOrder??nextOrder.get(parent)
          row.sortOrder=value
          nextOrder.set(parent,Math.max(nextOrder.get(parent),value+1024))
        }
      }
      claimed.add(id)
      itemMap.set(item.key,row)
      planned.push(row)
    }
    return planned
  }

  function planSignature(plan,target) {
    // IDs generated for new rows are reused when rebuilding the plan. The
    // snapshot captures both the proposed records and their live comparisons.
    const ancestors=[]
    const visited=new Set()
    let id=target.parentPageId
    while(id&&!visited.has(id)){
      visited.add(id)
      const n=get(id)
      ancestors.push([id,n])
      id=n?.parentPageId
    }
    return JSON.stringify(canonical({
      destination:{book:target.book,path:bookPath(target.book),folder:get(target.book),ancestors,star:target.star,tags:target.tags},
      rows:plan.map(row=>({key:row.key,id:row.id,parent:row.parent,title:row.title,html:row.html,metadata:row.metadata,
        sourceId:row.sourceId,sortOrder:row.sortOrder,files:row.assets.map(entry=>entry.descriptor),status:row.status,
        existing:row.existing&&{id:row.existing.id,n:row.existing.n}}))
    }))
  }

  function rebuildPlan(items,target,plan) {
    collect()
    const preferredIds=new Map(plan.filter(row=>row.status!=='same').map(row=>[row.key,row.id]))
    return buildPlan(items,target,preferredIds)
  }

  async function refreshImportLibrary() {
    // The private-site library schedules a second sync when it is already
    // busy. Wait for the active request before asking it to refresh again.
    if(!lib.sync)return
    const deadline=Date.now()+10000
    while(lib.busy&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50))
    if(lib.busy)throw Error(ui('同步正在进行，请稍后重新导入','Sync is in progress. Import again shortly.'))
    await lib.sync()
  }

  async function importPrepared(items,target,alwaysPreview=false) {
    let plan=buildPlan(items,target)
    let signature=planSignature(plan,target)
    let preview=alwaysPreview||plan.length>1||plan.some(row=>row.status!=='new')
    let changed=false
    for(;;){
      if(preview){
        if(!await previewPlan(plan,target,changed))return
        await refreshImportLibrary()
      }
      const validate=()=>{
        const next=rebuildPlan(items,target,plan)
        return planSignature(next,target)===signature?null:next
      }
      const fresh=validate()||await persistAndOpen(plan,target,validate)
      if(!fresh)return
      plan=fresh
      signature=planSignature(plan,target)
      preview=true
      changed=true
    }
  }

  function bodyText(html) {
    const el=document.createElement('template')
    el.innerHTML=(html||'').replace(/<(?:br\b[^>]*|\/(?:p|div|li|h[1-6]|blockquote|tr|pre))>/gi,'$&\n')
    return el.content.textContent.trim()
  }

  function difference(oldText,newText) {
    let start=0
    while(start<Math.min(oldText.length,newText.length)&&oldText[start]===newText[start])start++
    let end=0
    while(end<Math.min(oldText.length-start,newText.length-start)&&oldText[oldText.length-1-end]===newText[newText.length-1-end])end++
    if(oldText===newText)return esc(oldText.slice(0,600)+(oldText.length>600?'…':''))
    function side(text){
      const before=text.slice(Math.max(0,start-100),start)
      const changed=text.slice(start,Math.min(text.length-end,start+900))
      const after=text.slice(Math.max(start,text.length-end),Math.max(start,text.length-end)+100)
      return (start>100?'…':'')+esc(before)+'<mark>'+esc(changed||'∅')+(text.length-end-start>900?'…':'')+'</mark>'+esc(after)+(end>100?'…':'')
    }
    return '<div class="import-diff"><div><small>'+ui('已有正文','Existing body')+'</small><pre>'+side(oldText)+'</pre></div><div><small>'+
      ui('导入正文','Imported body')+'</small><pre>'+side(newText)+'</pre></div></div>'
  }

  function previewPlan(plan,target,changed=false) {
    const statuses={same:ui('已存在 · 跳过','Identical · skip'),conflict:ui('冲突副本','Conflict copy'),duplicate:ui('正文或原件重复','Matching content or original'),new:ui('新建','New')}
    const createCount=plan.filter(row=>row.status!=='same').length
    const lines=plan.map(row=>{
      const details=row.existing&&row.status!=='same'
      const fileNames=files=>(files||[]).map(f=>f.name).join(' · ')||ui('无','None')
      const fileSummary=row.assets.length?'<small class="import-assets">'+esc(fileNames(row.assets.map(a=>a.descriptor)))+'</small>':''
      const compare=details?'<details><summary>'+ui('查看差异','View differences')+'</summary>'+
        difference(bodyText(row.existing.n.html),bodyText(row.html))+
        '<p>'+esc(ui('已有页面：','Existing page: ')+(row.existing.n.title||row.title))+'<br>'+
        esc(ui('已有附件：','Existing attachments: ')+fileNames(row.existing.n.files))+'<br>'+
        esc(ui('导入附件：','Imported attachments: ')+fileNames(row.assets.map(a=>a.descriptor)))+'</p></details>':''
      const rowMeta=[row.metadata.year,row.metadata.readingStyle,row.metadata.childStyle].filter(Boolean).join(' · ')
      return '<li style="--depth:'+Math.min(row.depth,12)+'"><div class="import-row-title"><span>'+esc(row.metadata.icon||'')+' '+esc(row.title)+'</span><small class="import-status '+row.status+'">'+esc(statuses[row.status])+'</small></div>'+
        (rowMeta?'<small class="import-assets">'+esc(rowMeta)+'</small>':'')+fileSummary+compare+'</li>'
    }).join('')
    const location=target.parentPageId?get(target.parentPageId)?.title:bookPath(target.book)
    return new Promise(resolve=>{
      const onClose=()=>{
        if(modal.open)return
        modal.removeEventListener('close',onClose)
        resolve(false)
      }
      modal.addEventListener('close',onClose)
      ask(ui('导入预览','Import preview'),
        '<div class="import-preview">'+(changed?'<p class="danger">'+esc(ui('笔记库有变化，请检查更新后的预览。','The library changed. Review the updated preview.'))+'</p>':'')+
        '<p>'+esc(ui('存入 ','Save in ')+location)+'<br>'+
        esc(ui('将新建 ','Will create ')+createCount+' / '+plan.length+ui(' 篇页面。已有笔记会保留。',' pages. Existing notes will be preserved.'))+'</p>'+
        '<ol class="import-tree">'+lines+'</ol></div>',
        createCount?ui('导入','Import'):ui('完成','Done'),()=>{
          modal.removeEventListener('close',onClose)
          resolve(true)
        })
    })
  }

  function canonical(value) {
    if(Array.isArray(value))return value.map(canonical)
    if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,canonical(value[k])]))
    return value
  }
  function stableDocument(n) {
    // Canonical ordering tolerates JSON round trips without ignoring edits.
    return JSON.stringify(canonical({...n,files:n.files||[]}))
  }
  async function fingerprint(n) {
    return digestBytes(new TextEncoder().encode(stableDocument(n)))
  }
  function loadUndo() {
    if(undoMemoryOnly)return undoRecord||[]
    try{
      const record=JSON.parse(localStorage.getItem(undoKey)||'[]')
      if(Array.isArray(record)&&record.every(r=>typeof r.id==='string'&&/^[0-9a-f]{64}$/.test(r.digest)))undoRecord=record
    }catch{}
    return undoRecord||[]
  }
  function storeUndo(record) {
    undoRecord=record
    try{localStorage.setItem(undoKey,JSON.stringify(record));undoMemoryOnly=false}catch{undoMemoryOnly=true}
  }
  function hasUndo(){return loadUndo().length>0}
  async function durable() {
    const saved=lib.flushWrites?(await lib.flushWrites(),true):await lib.flush()
    if(!saved)throw Error(lib.status)
  }
  async function undoLastImport(){
    if(!noteImportReady()||!hasUndo())return
    const confirmed=await new Promise(resolve=>{
      const onClose=()=>{
        if(modal.open)return
        modal.removeEventListener('close',onClose)
        resolve(false)
      }
      modal.addEventListener('close',onClose)
      ask(ui('撤销上次导入？','Undo the last import?'),
        '<p>'+ui('将上次导入后未修改的页面移到废纸篓，可随时恢复。已修改的页面以及包含后来新增页面的父页会保留。',
          'Unchanged pages from the last import will move to Trash and can be restored. Edited pages and parents with later additions will be kept.')+'</p>',
        ui('撤销导入','Undo import'),()=>{
          modal.removeEventListener('close',onClose)
          resolve(true)
        })
    })
    if(!confirmed)return
    pendingImports++
    layout.inert=true
    try{
      // Refresh the remote view before checking for newly added descendants.
      if(lib.sync)try{await lib.sync()}catch{}
      const record=loadUndo(), candidates=new Map(), removed=[]
      for(const entry of record){
        const n=get(entry.id)
        if(n?.kind==='note'&&await fingerprint(n)===entry.digest)candidates.set(entry.id,{snapshot:stableDocument(n),n})
      }
      // Work from a fresh list, retaining every ancestor of a page that
      // cannot be removed, including pages added outside the original batch.
      const all=[...lib.keys()].map(id=>({id,n:get(id)})).filter(({n})=>n?.kind==='note')
      for(const {id,n} of all){
        if(candidates.get(id)?.snapshot===stableDocument(n))continue
        const visited=new Set([id])
        let parent=n.parentPageId
        while(parent&&!visited.has(parent)){
          visited.add(parent);candidates.delete(parent);parent=get(parent)?.parentPageId
        }
      }
      // Check again synchronously after digesting and before deleting.
      for(const [id,entry] of [...candidates]){
        const latest=get(id)
        if(latest&&stableDocument(latest)===entry.snapshot)continue
        let parent=id
        while(candidates.has(parent)){
          const previous=candidates.get(parent);candidates.delete(parent);parent=previous.n.parentPageId
        }
      }
      // Child-first order prevents orphaning a page if interrupted.
      for(const entry of [...record].reverse()){
        const candidate=candidates.get(entry.id)
        const n=get(entry.id)
        if(candidate&&n&&stableDocument(n)===candidate.snapshot){
          lib.save(entry.id,{...n,trash:true},n)
          removed.push(entry.id)
        }
      }
      draw(removed.includes(current))
      await durable()
      storeUndo([])
      toast(ui('已移到废纸篓 ','Moved to Trash: ')+removed.length+ui(' 篇页面',' pages')+
        (record.length>removed.length?ui('，保留 ','; kept ')+(record.length-removed.length)+ui(' 篇',' pages'):''))
    }catch(error){toast(ui('撤销未完成 · ','Undo is pending · ')+localStatus(error.message))}
    finally{pendingImports--;layout.inert=false}
  }

  async function persistAndOpen(plan,target,validate) {
    assertDestination(target)
    const batch=plan.filter(row=>row.status!=='same')
    if(!batch.length){toast(ui('所有页面已存在','All pages already exist'));return}
    const uploads=new Set()
    for(const row of batch){
      for(const entry of row.assets){
        if(uploads.has(entry.asset.id))continue
        toast(ui('正在保存原件 · ','Saving original · ')+entry.descriptor.name)
        // Standard edition adds to its durable local vault before attempting
        // network sync; the offline edition writes to its encrypted service.
        const file=new File([entry.asset.blob],entry.descriptor.name,{type:entry.descriptor.type})
        const saved=await lib.files.add(file)
        if(saved.id!==entry.descriptor.id||saved.size!==entry.descriptor.size)throw Error(ui('附件已变化','Attachment changed'))
        uploads.add(entry.asset.id)
      }
    }
    collect()
    assertDestination(target)
    const docs=batch.map(row=>{
      const doc={...makeNote(target,row.title,row.html,row.assets.map(a=>a.descriptor)),...row.metadata}
      if(row.parent)doc.parentPageId=row.parent
      if(row.sourceId)doc.importSourceId=row.sourceId
      if(row.sortOrder!==undefined)doc.sortOrder=row.sortOrder
      return {id:row.id,doc}
    })
    const record=[]
    for(const {id,doc} of docs)record.push({id,digest:await fingerprint(doc)})
    // Rebuild again immediately before the synchronous writes. Originals
    // may have taken time to save, while another window could have synced.
    const fresh=validate()
    if(fresh)return fresh
    for(const {id,doc} of docs)lib.save(id,doc)
    storeUndo(record)
    const first=docs[0]
    if(stillHere(target)&&!unsaved&&!composing){
      filter=matches(first.doc,target.view)?target.view:target.book
      query=$('#search').value=''
      collect();reveal(target.book)
      if(window.pageGraph?.open)window.pageGraph.open(first.id,first.doc.files.some(isPdf)?'original':'read')
      else {openNote(first.id);window.noteReader?.open(first.doc.files.some(isPdf)?'original':'read',0)}
      $('#list').scrollTop=0
    }else if(!unsaved&&!composing)draw()
    try{
      await durable()
      toast(ui('已导入 ','Imported ')+batch.length+ui(' 篇笔记',' notes'),()=>undoLastImport())
    }catch(error){
      toast(ui('已创建笔记，保存仍待完成 · ','Notes created. Saving is still pending · ')+localStatus(error.message))
    }
  }

  async function importDocuments(files,target,manifest=null) {
    pendingImports++
    layout.inert=true
    try {
      collect()
      assertDestination(target)
      const items=await prepareItems(manifest?await loadManifest(files,manifest):documentItems(files))
      await importPrepared(items,target,!!manifest)
    }catch(error){
      toast(ui('文件未导入 · ','Files were not imported · ')+localStatus(error.message))
    }finally{pendingImports--;layout.inert=false}
  }

  async function importManifestOrBackup(file,target) {
    pendingImports++
    layout.inert=true
    let backup=false
    try {
      // The legacy JSON backup permits the format member anywhere in the
      // root object. Inspect the parsed value, never a prefix or text match.
      if(file.size>FILE_MAX)throw Error(ui('导入文件过大','Import file too large'))
      try{
        const parsed=JSON.parse(await file.text())
        backup=['tipo/notes/1','tipo/notes/2'].includes(parsed?.format)
      }catch{}
    }catch(error){
      toast(ui('文件未导入 · ','Files were not imported · ')+localStatus(error.message))
      return
    }finally{pendingImports--;layout.inert=false}
    if(backup)return restore(file)
    return importDocuments([file],target,file)
  }

  function importFiles(list,target=destination()) {
    const files=Array.from(list||[])
    if(!files.length)return
    if(!noteImportReady()){
      toast(ui('请先完成当前操作，再导入文件','Finish the current operation before importing files'))
      return
    }
    const manifests=files.filter(isManifest)
    if(manifests.length>1){toast(ui('一次只导入一个 manifest.json','Import one manifest.json at a time'));return}
    if(manifests.length===1){
      if(files.length===1)return importManifestOrBackup(manifests[0],target)
      if(files.some(file=>file!==manifests[0]&&backupTypes.has(extension(file)))){
        toast(ui('文集不能包含其他备份文件','The collection cannot include another backup'));return
      }
      return importDocuments(files,target,manifests[0])
    }
    if(files.length===1 && backupTypes.has(extension(files[0])))return restore(files[0])
    if(files.some(f=>backupTypes.has(extension(f)))){
      toast(ui('一次只导入一个备份文件','Import one backup file at a time'))
      return
    }
    return importDocuments(files,target)
  }

  function openPicker(id) {
    if(!noteImportReady())return
    pickerTarget=destination(id)
    chooseImportFile()
  }

  function cancelPicker(){pickerTarget=null}

  function selectedFiles(list) {
    const target=pickerTarget||destination()
    pickerTarget=null
    return importFiles(list,target)
  }

  function draftTitle(html,text) {
    const doc=document.createElement('template')
    doc.innerHTML=html
    const heading=doc.content.querySelector('h2,h3')
    return (heading?.textContent.trim() || text.trim().split(/\r?\n/,1)[0].replace(/^\s*#{1,6}\s+/,'').trim()).slice(0,300)
  }

  function pasteDraft() {
    if(!noteImportReady())return
    const target=destination()
    ask(ui('粘贴文稿','Paste document'),
      '<p>'+esc(ui('存入 ','Save in ')+bookPath(target.book))+'</p><label>'+
      ui('文稿（支持 Markdown）','Document (Markdown supported)')+
      '<textarea name="draft" class="import-draft" rows="10" required placeholder="'+
      esc(ui('在此粘贴整篇文稿…','Paste the entire document here…'))+'"></textarea></label>',
      ui('创建笔记','Create note'),({draft})=>{
        try{
          assertDestination(target)
          const html=parseBody(draft,'auto')
          const item={key:'draft',parentKey:'',title:draftTitle(html,draft)||ui('无标题笔记','Untitled Note'),html,assets:[],metadata:{},depth:0}
          pendingImports++
          // Close the confirmation modal before focusing the new reader.
          modal.addEventListener('close',async()=>{
            layout.inert=true
            try{
              await importPrepared([item],target)
            }
            catch(error){toast(ui('文稿未导入 · ','Document was not imported · ')+localStatus(error.message))}
            finally{pendingImports--;layout.inert=false}
          },{once:true})
        }catch(error){
          const input=$('#form textarea')
          input.setCustomValidity(error.message)
          input.reportValidity()
          input.oninput=()=>input.setCustomValidity('')
          return false
        }
      })
  }

  function clearDrop() {
    dropTarget?.classList.remove('import-drop-target')
    dropTarget=null
  }

  function dragDestination(element) {
    const folder=element.closest('#nav .bookrow')
    if(folder)return {element:folder,id:folder.querySelector('[data-filter]').dataset.filter}
    const list=element.closest('#listPane')
    if(list)return {element:list,id:filter}
    return null
  }

  async function readDroppedEntries(entries) {
    const files=[],stack=[...entries].reverse()
    while(stack.length){
      const entry=stack.pop()
      if(entry.isFile){
        const file=await new Promise((resolve,reject)=>entry.file(resolve,reject))
        importedPaths.set(file,entry.fullPath.replace(/^\//,''))
        if(file.name!=='.DS_Store')files.push(file)
      }else if(entry.isDirectory&&entry.name!=='__MACOSX'){
        const reader=entry.createReader(),children=[]
        for(;;){
          const part=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject))
          if(!part.length)break
          children.push(...part)
        }
        stack.push(...children.reverse())
      }
    }
    return files
  }

  function installDropHandlers() {
    document.addEventListener('dragover',event=>{
      if(!Array.from(event.dataTransfer?.types||[]).includes('Files'))return
      const target=dragDestination(event.target)
      if(!target){clearDrop();return}
      event.preventDefault()
      event.dataTransfer.dropEffect='copy'
      if(dropTarget!==target.element){
        clearDrop();dropTarget=target.element;dropTarget.classList.add('import-drop-target')
      }
    })
    document.addEventListener('dragleave',event=>{
      if(dropTarget&&!dropTarget.contains(event.relatedTarget))clearDrop()
    })
    document.addEventListener('dragend',clearDrop)
    document.addEventListener('drop',event=>{
      const target=dragDestination(event.target)
      clearDrop()
      if(!target||!Array.from(event.dataTransfer?.types||[]).includes('Files'))return
      event.preventDefault()
      const destinationTarget=destination(target.id)
      const transfer=event.dataTransfer
      const entries=Array.from(transfer.items||[]).map(item=>item.webkitGetAsEntry?.()).filter(Boolean)
      if(!entries.some(entry=>entry.isDirectory)){importFiles(transfer.files,destinationTarget);return}
      if(!noteImportReady())return
      pendingImports++
      void readDroppedEntries(entries).then(files=>{
        pendingImports--
        return importFiles(files,destinationTarget)
      },error=>{
        pendingImports--
        toast(ui('无法读取文件夹 · ','Could not read folder · ')+localStatus(error.message))
      })
    })
  }

  return {isPdf,isDocument,isImportBatch,validStyle,importFiles,openPicker,selectedFiles,cancelPicker,pasteDraft,installDropHandlers,hasUndo,undoLastImport,
    // Expose deterministic parsing and planning for isolated validation.
    pairFiles,loadManifest,documentItems,prepareItems,buildPlan}
})()
