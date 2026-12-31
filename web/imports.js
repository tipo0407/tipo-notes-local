// Document imports create independent notes; paired originals stay in the
// same verified attachment vault as ordinary attachments.
window.noteImports = (() => {
  const extension = file => (file.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase()
  const textTypes = new Set(['md','markdown','txt'])
  const backupTypes = new Set(['json','tiponotes'])
  const stem = file => file.name.replace(/\.[^.]+$/, '').trim() || file.name
  const pairKey = file => stem(file).normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
  const isDocument = file => textTypes.has(extension(file)) || extension(file)==='pdf'
  const isPdf = file => file?.type?.toLowerCase().split(';')[0].trim()==='application/pdf' || /\.pdf$/i.test(file?.name||'')
  const readingStyles = new Set(['default','letter','annual','travel','tech','essay'])
  const validStyle = value => readingStyles.has(value)
  let pickerTarget = null
  let dropTarget = null

  function destination(id = filter) {
    return {
      book:Object.hasOwn(books,id)?id:'inbox',
      view:id,
      star:id==='star',
      tags:id.startsWith('tag:')?[id.slice(4)]:[],
      navigation:{filter,current,query}
    }
  }

  function stillHere(target) {
    return target.navigation.filter===filter &&
      target.navigation.current===current && target.navigation.query===query
  }

  function assertDestination(target) {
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

  function makeNote(target, title, html, files=[]) {
    return {...blank(target.book),title:title.slice(0,300),html,files,star:target.star,tags:target.tags}
  }

  async function persistAndOpen(batch,target) {
    collect()
    assertDestination(target)
    const ids=batch.map(()=>crypto.randomUUID())
    for(let i=0;i<batch.length;i++)lib.save(ids[i],batch[i])
    if(stillHere(target)&&!unsaved&&!composing){
      filter=matches(batch[0],target.view)?target.view:target.book
      query=$('#search').value=''
      collect();reveal(target.book)
      openNote(ids[0]);$('#list').scrollTop=0
      window.noteReader?.open(batch[0].files.length?'original':'reading',0)
    }else if(!unsaved&&!composing)draw()

    // On the standard build ensure the local outbox is durable, even if
    // offline. On the offline encrypted edition wait for its local service.
    try{
      const saved=lib.flushWrites ? (await lib.flushWrites(),true) : await lib.flush()
      if(!saved)throw Error(lib.status)
      toast(ui('已导入 ','Imported ')+batch.length+ui(' 篇笔记',' notes'))
    }catch(error){
      toast(ui('已创建笔记，保存仍待完成 · ','Notes created. Saving is still pending · ')+localStatus(error.message))
    }
  }

  async function importDocuments(files,target) {
    pendingImports++
    try {
      assertDestination(target)
      if(!files.every(isDocument))throw Error(ui('请只选择 Markdown、文本和 PDF 文件','Select Markdown, text and PDF files only'))
      const pairs=pairFiles(files)
      const prepared=[]
      // Validate the entire batch before adding any originals or notes.
      for(const pair of pairs){
        const file=pair.text||pair.pdf
        toast(ui('正在读取文稿 ','Reading documents ')+(prepared.length+1)+' / '+pairs.length)
        try{
          const html=pair.text?await parseText(pair.text):''
          if(pair.pdf)await verifyPDF(pair.pdf)
          prepared.push({title:stem(file),html,pdf:pair.pdf})
        }catch(error){
          throw Error(file.name+' · '+error.message)
        }
      }
      const batch=[]
      for(const item of prepared){
        const files=[]
        if(item.pdf){
          toast(ui('正在保存 PDF 原件 ','Saving original PDF ')+(batch.length+1)+' / '+prepared.length)
          const pdf=item.pdf
          try{
            files.push(await lib.files.add(new File([pdf],pdf.name,{type:'application/pdf',lastModified:pdf.lastModified})))
          }catch(error){
            throw Error(pdf.name+' · '+localStatus(error.message))
          }
        }
        batch.push(makeNote(target,item.title,item.html,files))
      }
      await persistAndOpen(batch,target)
    }catch(error){
      toast(ui('文件未导入 · ','Files were not imported · ')+localStatus(error.message))
    }finally{
      pendingImports--
    }
  }

  function importFiles(list,target=destination()) {
    const files=Array.from(list||[])
    if(!files.length)return
    if(!noteImportReady()){
      toast(ui('请先完成当前操作，再导入文件','Finish the current operation before importing files'))
      return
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
          const n=makeNote(target,draftTitle(html,draft),html)
          pendingImports++
          // Close the confirmation modal before focusing the new reader.
          queueMicrotask(async()=>{
            try{await persistAndOpen([n],target)}
            catch(error){toast(ui('文稿未导入 · ','Document was not imported · ')+localStatus(error.message))}
            finally{pendingImports--}
          })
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
      importFiles(event.dataTransfer.files,destination(target.id))
    })
  }

  return {isPdf,isDocument,validStyle,importFiles,openPicker,selectedFiles,cancelPicker,pasteDraft,installDropHandlers,
    // Expose the deterministic pairing rule for isolated tests.
    pairFiles}
})()
