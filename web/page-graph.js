// A projection over the existing note records. Only a note's own parent and
// position are persisted. No derived contents, paths or copied chapters.
window.pageGraph = (() => {
  const key = id => typeof id === 'string' && /^(?!b-|inbox$)[\w-]{1,80}$/.test(id)
  const validYear = y => Number.isInteger(y) && y >= 1 && y <= 9999
  let docs = new Map(), parents = new Map(), branches = new Map(), pending = ''
  const parent = id => parents.get(id) || ''
  const children = id => (branches.get(id) || []).slice()
  const roots = () => children('')
  const isCollection = id => !!docs.get(id)?.collection || !!branches.get(id)?.length
  const rank = id => Number.isFinite(docs.get(id)?.sortOrder) ? docs.get(id).sortOrder : 0
  function compare(a,b) {
    return rank(a)-rank(b) || docs.get(a).created-docs.get(b).created || (a<b?-1:a>b?1:0)
  }
  function index(rows) {
    docs = new Map()
    parents = new Map()
    branches = new Map()
    for (const {id,n} of rows) if (!n.trash && !n.demo) docs.set(id,n)
    for (const [id,n] of docs) if (docs.has(n.parentPageId) && id!==n.parentPageId) parents.set(id,n.parentPageId)
    // Offline writers may move two pages under each other. Break just one edge
    // deterministically in the view. Never discard a document or write on read.
    const done = new Set()
    for (const id of parents.keys()) {
      if (done.has(id)) continue
      const trail = new Set()
      for (let k=id;k && !done.has(k);k=parent(k)) {
        if (trail.has(k)) {
          let cut=k
          for (let x=parent(k);x!==k;x=parent(x)) if (x<cut) cut=x
          parents.delete(cut)
          break
        }
        trail.add(k)
      }
      for (const k of trail) done.add(k)
    }
    for (const id of docs.keys()) {
      const p=parent(id)
      if (!branches.has(p)) branches.set(p,[])
      branches.get(p).push(id)
    }
    for (const ids of branches.values()) ids.sort(compare)
  }
  // Project only the rows matched by the list filter. A missing parent
  // starts a new group, while visible children follow their graph order.
  function projectList(rows, compareRows) {
    const byId = new Map(rows.map(row => [row.id, row])), groups=[]
    for (const root of rows) {
      if (byId.has(parent(root.id))) continue
      const group=[], stack=[[root.id,0,false,[]]]
      let groupPinned=false
      while (stack.length) {
        const [id,pageDepth,lastChild,branchDepths]=stack.pop()
        const row=byId.get(id)
        const kids=children(id).filter(k=>byId.has(k))
        groupPinned ||= !!row.n.pin
        group.push({...row,pageDepth,hasChildren:kids.length>0,lastChild,branchDepths})
        // Keep only the visible ancestor columns that continue below this row.
        const nextBranches=pageDepth>0&&pageDepth<=4&&!lastChild?[...branchDepths,pageDepth]:branchDepths
        for (let i=kids.length-1;i>=0;i--) stack.push([kids[i],pageDepth+1,i===kids.length-1,nextBranches])
      }
      group[0].groupPinned=groupPinned
      groups.push(group)
    }
    groups.sort((a,b)=>compareRows(a[0],b[0]))
    return groups.flat()
  }
  function ancestors(id) {
    const path=[]
    for(let k=parent(id);k;k=parent(k)) path.push(k)
    return path.reverse()
  }
  const root = id => ancestors(id)[0] || id
  function walk(id) {
    if (!docs.has(id)) return []
    const out=[], stack=[id]
    while(stack.length){
      const k=stack.pop(), sub=branches.get(k)
      out.push(k)
      if(sub) for(let i=sub.length-1;i>=0;i--) stack.push(sub[i])
    }
    return out
  }
  function year(id) {
    for(let k=id;k;k=parent(k)) if(validYear(docs.get(k)?.year))return docs.get(k).year
    return null
  }
  function style(id) {
    for(let k=parent(id);k;k=parent(k)) {
      const value=docs.get(k)?.childStyle
      if(noteImports.validStyle(value))return value
    }
    return ''
  }
  function context(id,n) {
    const y=year(id), path=ancestors(id).map(k=>nameOf(docs.get(k)))
    return [y,bookPath(keyFor(n)),...path].filter(Boolean).join(' › ')
  }
  function label(id,n) {
    if(!parent(id) && !year(id) && !isCollection(id))return ''
    const line=esc(context(id,n))
    return '<span class="page-context ellipsis" title="'+line+'">'+line+'</span>'
  }
  function open(id,mode) {
    const n=get(id)
    if (!n || n.kind!=='note' || n.trash || composing || unsaved) return false
    query=$('#search').value=''
    if(!matches(n,filter))filter=keyFor(n)
    reveal(keyFor(n))
    openNote(id)
    if (current!==id) return false
    if(mode)window.noteReader?.open(mode)
    $('#list .row.current')?.scrollIntoView({block:'nearest'})
    return true
  }
  function siblings(p) {
    return p?children(p):roots().filter(isCollection)
  }
  function appendOrder(p) {
    const list=siblings(p)
    return list.length?rank(list.at(-1))+1024:1024
  }
  function relocate(id,p,before='',folder='') {
    if (unsaved || composing || pendingImports || !docs.has(id) || (p&&!docs.has(p)))return false
    if (id===p || (p && ancestors(p).includes(id))) {
      toast(ui('不能把页面移到自身或其子页面下','A page cannot be moved inside itself or its descendants'))
      return false
    }
    const book=folder || keyFor(p?docs.get(p):docs.get(id))
    if (!Object.hasOwn(books,book))return false
    const list=siblings(p).filter(x=>x!==id)
    const pos=before?list.indexOf(before):list.length
    if (pos<0)return false
    const left=pos?rank(list[pos-1]):null, right=pos<list.length?rank(list[pos]):null
    let order=left===null?(right===null?1024:right-1024):(right===null?left+1024:left+(right-left)/2)
    // Most reorders change exactly one record. Rebalance just the relevant
    // siblings when positions coincide or floating-point gaps are exhausted.
    if(!Number.isFinite(order) || (left!==null && order<=left) || (right!==null && order>=right)){
      list.splice(pos,0,id)
      list.forEach((k,i)=>{
        const value=(i+1)*1024
        if(k!==id && rank(k)!==value)lib.save(k,{...get(k),sortOrder:value})
      })
      order=(pos+1)*1024
    }
    const page={...get(id),book,sortOrder:order}
    if(p)page.parentPageId=p
    else delete page.parentPageId
    lib.save(id,page)
    const subtree=walk(id)
    for(const child of subtree.slice(1)){
      const n=get(child)
      if(n.book!==book)lib.save(child,{...n,book})
    }
    if(subtree.includes(current) && books[filter])filter=book
    reveal(book)
    draw()
    return true
  }
  function moveFolder(id,book) {
    if(!docs.has(id))return changeNote(id,{book})
    return relocate(id,'','',book)
  }
  const activeNote = id => {
    const n=lib.get(id)
    return n?.kind==='note' && !n.trash && !n.demo ? n : null
  }
  const validFolder = id => typeof id==='string' && Object.hasOwn(books,id) && get(id)?.kind==='book'
  const locationOf = n => ({book:n.book,parentPageId:n.parentPageId,sortOrder:n.sortOrder})
  const sameLocation = (a,b) => !!a && !!b && Object.keys(b).every(k=>Object.is(a[k],b[k]))
  function withLocation(n,position) {
    const next={...n}
    for(const [k,value] of Object.entries(position)){
      if(value===undefined)delete next[k]
      else next[k]=value
    }
    return next
  }
  const moveReady = () => noteImportReady() && !window.noteReader?.busy()
  // List order ranks graph roots independently of their chapter positions.
  // Cache the rendered roots for inexpensive drag-over eligibility checks.
  let renderedList={scope:'',rows:[],byId:new Map(),visible:new Set()}
  function listRoots(rows) {
    return rows.filter(row=>row.pageDepth===0&&!row.n.demo&&!row.n.trash&&!parent(row.id))
  }
  function captureList(rows) {
    const scope=listScope(),roots=scope?listRoots(rows):[]
    renderedList={scope,rows:roots,byId:new Map(roots.map((row,i)=>[row.id,{row,i}])),visible:new Set(rows.map(row=>row.id))}
  }
  const listReady=()=>moveReady()&&!!renderedList.scope&&renderedList.scope===listScope()
  const sameOrder=(a,b)=>a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((id,i)=>id===b[i])
  function listMove(ids,target,after) {
    if(!listReady()||!Array.isArray(ids)||!ids.length||typeof after!=='boolean')return null
    const {rows,byId,visible:visibleIds}=renderedList,to=byId.get(target)
    if(!to||!activeNote(target))return null
    const selected=new Set(ids),moving=new Set()
    for(const id of selected){
      if(!visibleIds.has(id)||!activeNote(id))return null
      const top=root(id)
      if(!selected.has(top)||!byId.has(top)||top===target||byId.get(top).row.groupPinned!==to.row.groupPinned)return null
      moving.add(top)
    }
    const positions=[...moving].map(id=>byId.get(id).i).sort((a,b)=>a-b)
    // A contiguous block already at this boundary cannot be reordered there.
    if(positions.at(-1)-positions[0]+1===positions.length&&
      (after?to.i===positions[0]-1:to.i===positions.at(-1)+1))return null
    return {moving,rows}
  }
  const listDrop=(ids,target,after)=>!!listMove(ids,target,after)
  // Sync or navigation may refresh the underlying data before a drop/menu
  // activation. Recheck rendered rows immediately before writing an order.
  function freshList(){
    if(!listReady())return false
    collect()
    const latest=listRoots(visible())
    return listReady()&&latest.length===renderedList.rows.length&&latest.every((row,i)=>
      row.id===renderedList.rows[i].id&&row.groupPinned===renderedList.rows[i].groupPinned)
  }
  function enableManualOrder(){
    if(!freshList())return false
    const {scope,rows}=renderedList
    if(!listOrder(scope)&&!saveListOrder(scope,rows.map(row=>row.id)))return false
    setListSortOverride(scope,null)
    return true
  }
  function reorderList(ids,target,after){
    if(!freshList())return false
    const plan=listMove(ids,target,after)
    if(!plan)return false
    const {scope}=renderedList,{moving,rows}=plan
    const ordered=rows.map(row=>row.id),next=ordered.filter(id=>!moving.has(id))
    const pos=next.indexOf(target)+(after?1:0)
    next.splice(pos,0,...ordered.filter(id=>moving.has(id)))
    const before=listOrder(scope),override=listSortOverride(scope)
    const locations=new Map([...moving,target].map(id=>[id,locationOf(activeNote(id))]))
    if(!saveListOrder(scope,next))return false
    setListSortOverride(scope,null)
    draw()
    toast(ui('已保存手动排序','Manual order saved'),()=>{
      if(!moveReady()||!sameOrder(listOrder(scope),next)||listSortOverride(scope)!==null||
        (!virtualListScope(scope)&&get(scope)?.kind!=='book')||[...locations].some(([id,position])=>!sameLocation(activeNote(id),position))){
        toast(ui('笔记顺序已发生变化，无法撤销','Note order changed. Unable to undo.'));return
      }
      if(!saveListOrder(scope,before))return
      setListSortOverride(scope,override)
      draw()
      toast(ui('已撤销排序','Reorder undone'))
    })
    return true
  }
  function listStep(id,delta,apply=false){
    if(!listReady()||![1,-1].includes(delta))return false
    const item=renderedList.byId.get(id)
    if(!item)return false
    const target=renderedList.rows[item.i+delta]?.id
    return !!target&&(apply?reorderList([id],target,delta===1):listDrop([id],target,delta===1))
  }
  // Validate the entire move before updating any record. Use live records for
  // content and location checks because a sync may arrive while a menu is open.
  function moveToFolder(ids,book) {
    const changed=()=>toast(ui('笔记或文件夹已更新，请重试','Notes or folders changed. Try again.'))
    if(!moveReady()){
      toast(ui('请先完成当前操作','Finish the current operation first'))
      return false
    }
    if(!Array.isArray(ids)||!ids.length||!validFolder(book)){changed();return false}
    const selected=new Set(ids), visibleIds=new Set(visible().map(row=>row.id))
    for(const id of selected){
      const latest=activeNote(id)
      if(!visibleIds.has(id)||!latest||!docs.has(id)||!sameLocation(latest,locationOf(docs.get(id)))){
        changed();return false
      }
    }
    const moving=new Set([...selected].filter(id=>keyFor(activeNote(id))!==book))
    const tops=[...moving].filter(id=>{
      for(let p=parent(id);p;p=parent(p))if(moving.has(p))return false
      return true
    })
    const records=new Map()
    for(const top of tops){
      for(const id of walk(top)){
        const n=activeNote(id)
        if(!n||!sameLocation(n,locationOf(docs.get(id)))){changed();return false}
        const before=locationOf(n),after={...before,book}
        if(id===top)after.parentPageId=undefined
        records.set(id,{before,after,source:keyFor(n)})
      }
    }
    if(!records.size)return false
    // A child created or reparented since the projection was last indexed
    // would be left behind. Refuse the operation until the list is refreshed.
    function intact(which) {
      for(const [id,{[which]:position}] of records)
        if(!sameLocation(activeNote(id),position))return false
      for(const id of lib.keys()){
        const n=activeNote(id)
        if(n && records.has(n.parentPageId) && !records.has(id))return false
      }
      return true
    }
    if(!intact('before')){changed();return false}
    function apply(which){
      for(const [id,{[which]:position}] of records){
        const n=activeNote(id)
        if(!sameLocation(n,position))lib.save(id,withLocation(n,position))
      }
      draw()
    }
    function undo(){
      if(!moveReady()||!intact('after')||!validFolder(book)){
        toast(ui('笔记位置已发生变化，无法撤销','Note locations changed. Unable to undo.'));return
      }
      for(const [id,{before,source}] of records){
        if(!validFolder(source)){changed();return}
        const p=before.parentPageId
        if(p&&!records.has(p)){
          const oldParent=activeNote(p)
          if(!oldParent||keyFor(oldParent)!==source){changed();return}
          // Restoring a former parent must not introduce a cycle, even if the
          // former parent has been moved since the original operation.
          const seen=new Set([id])
          for(let k=p;k; k=activeNote(k)?.parentPageId){
            if(seen.has(k)||records.has(k)){changed();return}
            seen.add(k)
          }
        }
      }
      apply('before')
      toast(ui('已撤销移动','Move undone'))
    }
    apply('after')
    toast(ui('已移动 '+records.size+' 篇笔记','Moved '+records.size+' note'+(records.size===1?'':'s')),undo)
    return true
  }
  function copySource(n) {
    const copy={...n}
    // A manual copy is an independent page, never a target of import undo.
    for(const field of Object.keys(copy))if(field.startsWith('import')) delete copy[field]
    delete copy.seriesId
    if(copy.parentPageId)copy.sortOrder=appendOrder(copy.parentPageId)
    return copy
  }
  const fragment = () => /^#page=([\w-]{1,80})$/.exec(location.hash)?.[1] || ''
  function link(id) {
    if (!key(id))return ''
    return location.origin+location.pathname+'#page='+id
  }
  async function copyLink(id) {
    const url=link(id)
    if(!url)return
    try {
      await navigator.clipboard.writeText(url)
      toast(ui('已复制页面链接','Page link copied'))
    }catch{
      ask(ui('页面链接','Page link'),field(ui('复制此链接','Copy this link'),'url',url,2048,'readonly'),ui('完成','Done'),()=>{})
      $('#form [name=url]')?.select()
    }
  }
  function follow() {
    if(!pending || !docs.has(pending) || composing || unsaved)return
    const id=pending
    pending=''
    queueMicrotask(()=>{if(fragment()===id)open(id,'read')})
  }
  function start() {
    const request=()=>{pending=fragment();follow()}
    window.addEventListener('hashchange',request)
    document.addEventListener('click',e=>{
      const anchor=e.target.closest('a[href]')
      if(!anchor || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey)return
      const url=new URL(anchor.href,location.href)
      const id=/^#page=([\w-]{1,80})$/.exec(url.hash)?.[1]
      if(!id || url.origin!==location.origin || url.pathname!==location.pathname)return
      e.preventDefault()
      if(!open(id,'read'))toast(ui('当前笔记库中找不到该页面','Page unavailable in this library'))
    },true)
    request()
  }
  // Identity travels in native backups, not in the editable note payload.
  // Existing IDs are never overwritten, even if a new remote row arrives
  // while the user is viewing the confirmation dialog.
  function snapshot(id,n) {
    return {...n,id,book:keyFor(n)}
  }
  function backup(id) {
    if (!noteImportReady() || window.noteReader?.busy()) {
      toast(ui('请先完成当前操作','Finish the current operation first'))
      return
    }
    const ids=walk(id)
    if(!ids.length)return
    const rows=ids.map(k=>snapshot(k,get(k)))
    delete rows[0].parentPageId
    const selected=new Set()
    for(const n of rows) for(let k=n.book;k&&!selected.has(k);k=tree.parent.get(k))selected.add(k)
    const only=object=>Object.fromEntries(Object.entries(object).filter(([k])=>selected.has(k)))
    return exportBundle({format:'tipo/notes/2',books:only(books),parents:only(Object.fromEntries(tree.parent)),
      bookStyles:only(backupBookStyles()),bookOrders:only(backupBookOrders()),noteOrders:backupListOrders(rows),notes:rows},filename(nameOf(get(id))).slice(0,75),true)
  }
  function metadata(source,copy) {
    const {sortOrder,icon,year,cover,childStyle,seriesId}=source
    if(Number.isFinite(sortOrder))copy.sortOrder=sortOrder
    if(typeof icon==='string'&&icon.length<=64)copy.icon=icon
    if(validYear(year))copy.year=year
    if(rightId(cover)&&copy.files?.some(f=>f.id===cover&&isPhoto(f)))copy.cover=cover
    if(noteImports.validStyle(childStyle))copy.childStyle=childStyle
    if(typeof seriesId==='string'&&seriesId.length<=128)copy.seriesId=seriesId
    if(typeof source.importSourceId==='string'&&source.importSourceId.length<=2400){
      try{
        const ids=JSON.parse(source.importSourceId)
        if(Array.isArray(ids)&&ids.length===2&&ids.every(x=>typeof x==='string'&&/^[^\s\x00-\x1f]{1,200}$/.test(x)))
          copy.importSourceId=JSON.stringify(ids)
      }catch{}
    }
    for(const flag of ['collection','template'])if(source[flag]===true)copy[flag]=true
  }
  function prepareRestore(batch,sources) {
    const seen=new Set()
    for(const [i,n] of sources.entries()){
      const entry=batch[i]
      if (key(n.id)){
        if(seen.has(n.id))throw Error('Duplicate page ID')
        seen.add(n.id)
        entry.id=n.id
      }
      if(key(n.parentPageId))entry.parent=n.parentPageId
      metadata(n,entry.copy)
    }
  }
  function restoreListOrders(value,batch,mapped){
    if(!value||typeof value!=='object'||Array.isArray(value))return
    const byId=new Map(batch.filter(item=>item.id).map(item=>[item.id,item])),byScope=new Map()
    for(const [source,raw] of Object.entries(value)){
      const scope=virtualListScope(source)?source:mapped.get(source)
      const order=cleanListOrder(raw)
      if(!scope||!order)continue
      // Only rank imported root pages in the source scope. Existing note IDs
      // cannot be captured by stale backup references or ID collisions.
      const added=order.map(id=>byId.get(id)).filter(item=>item&&!byId.has(item.parent)&&
        (source==='all'||item.source===source)).map(item=>item.next)
      if(!added.length)continue
      if(!byScope.has(scope))byScope.set(scope,[])
      for(const id of added)byScope.get(scope).push(id)
    }
    for(const [scope,added] of byScope){
      const existing=notes.filter(({n})=>!n.demo&&(scope==='all'||keyFor(n)===scope))
      const previous=listOrder(scope)||[],existingIds=new Set(existing.map(row=>row.id))
      const roots=listRoots(projectList(existing.filter(row=>!row.n.trash),(a,b)=>
        Number(b.groupPinned)-Number(a.groupPinned)||compareNotes(a,b,automaticSorts.includes(sort)?sort:'updated')))
      const merged=[...new Set([...previous.filter(id=>existingIds.has(id)&&!parent(id)),...roots.map(row=>row.id),...added])]
      saveListOrder(scope,merged)
    }
  }
  function restore(batch,mapped,noteOrders) {
    const used=new Set(lib.keys()), remap=new Map(), series=new Map()
    for (const id of used) {
      const value=get(id)?.seriesId
      if(value)series.set(value,null)
    }
    for(const item of batch) {
      const id=item.id
      item.next=id && !used.has(id) && get(id)===undefined ? id:crypto.randomUUID()
      used.add(item.next)
      if(id)remap.set(id,item.next)
    }
    function relink(href) {
      if(!href?.includes('#page='))return href
      try{
        const url=new URL(href,location.href)
        if(url.origin!==location.origin||url.pathname!==location.pathname||url.search)return href
        const id=url.hash.slice(6)
        if(url.hash==='#page='+id&&remap.has(id)&&remap.get(id)!==id)return link(remap.get(id))
      }catch{}
      return href
    }
    for(const {copy,source,parent,next} of batch){
      copy.book=mapped.get(source)||'inbox'
      const p=remap.get(parent)
      if(p && p!==next)copy.parentPageId=p
      if(series.has(copy.seriesId)){
        if(!series.get(copy.seriesId))series.set(copy.seriesId,crypto.randomUUID())
        copy.seriesId=series.get(copy.seriesId)
      }
      copy.link=relink(copy.link)
      if(copy.html.includes('#page=')){
        const template=document.createElement('template')
        template.innerHTML=copy.html
        for(const a of template.content.querySelectorAll('a[href]')){
          const href=a.getAttribute('href'),replacement=relink(href)
          if(href!==replacement)a.setAttribute('href',replacement)
        }
        copy.html=template.innerHTML
      }
      lib.save(next,copy)
    }
    restoreListOrders(noteOrders,batch,mapped)
  }
  return {index,parent,children,roots,projectList,captureList,enableManualOrder,listDrop,reorderList,listStep,ancestors,walk,root,isCollection,year,style,open,
    context,label,appendOrder,move:relocate,moveFolder,moveToFolder,copySource,link,copyLink,start,follow,
    snapshot,backup,prepareRestore,restore}
})()

