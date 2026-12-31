(() => {
  'use strict'
  const gate = document.getElementById('gate')
  const dialog = document.getElementById('gateDialog')
  const form = document.getElementById('gateForm')
  const password = document.getElementById('gatePassword')
  const next = document.getElementById('gateNext')
  const confirm = document.getElementById('gateConfirm')
  const submit = document.getElementById('gateSubmit')
  const retry = document.getElementById('gateRetry')
  const cancel = document.getElementById('gateCancel')
  const status = document.getElementById('gateStatus')
  const text = (id, value) => { document.getElementById(id).textContent = value }
  let language = localStorage.getItem('note-language') === 'en' ? 'en' : 'zh-CN'
  const ui = (zh, en) => language === 'en' ? en : zh

  let setupToken = new URLSearchParams(location.hash.slice(1)).get('setup')
  if (location.hash && !/^#page=[\w-]{1,80}$/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search)
  let token = null
  let mode = 'loading'
  let message = null
  let busy = false
  let loaded = false
  let loadingScripts = null
  let unlockWait = null
  let resolveUnlock = null
  let notesCommand, notesQuit, notesLock
  let checkUpdateReady, setUpdateLock
  let installing = false

  function setMessage(zh, en, kind='error') {
    message = zh ? [zh,en,kind] : null
    status.hidden = !message
    status.textContent = message ? ui(zh,en) : ''
    status.dataset.kind = kind
  }

  function render() {
    document.documentElement.lang = language
    text('gateBrand',ui('拾页本地版','Tipo Notes Local'))
    text('gateLocal',ui('本机加密存储','Encrypted local storage'))
    text('gateLanguage',ui('English','简体中文'))
    document.getElementById('gateLanguage').setAttribute('aria-label',ui('English','简体中文'))
    const titles = {
      loading:ui('连接本机笔记库','Connecting to local library'),
      setup:ui('创建本机密码','Create your password'),
      unlock:ui('解锁笔记库','Unlock your notes'),
      change:ui('修改本机密码','Change your password'),
      missing:ui('完成首次设置','Complete initial setup'),
      error:ui('无法连接本机笔记库','Local library unavailable'),
      scriptError:ui('无法打开编辑器','Editor unavailable')
    }
    const descriptions = {
      loading:ui('正在准备笔记库，请稍候。','Preparing the library. Please wait.'),
      setup:ui('为你的本机笔记和附件设置加密密码。','Choose a password to protect the notes and attachments on this computer.'),
      unlock:ui('使用本机密码访问加密的笔记和附件。','Enter your local password to access your encrypted notes and attachments.'),
      change:ui('请输入当前密码，然后创建新密码。','Enter your current password and choose a new password.'),
      missing:ui('首次设置需要通过应用程序提供的专用链接。请退出并重新启动拾页本地版，使用新提供的链接。','Initial setup requires the setup link provided by the application. Quit and reopen Tipo Notes Local, then use the new link.'),
      error:ui('请确认本机服务正在运行后重试。','Make sure the local service is running, then try again.'),
      scriptError:ui('请重新加载页面，并再次解锁。','Reload this page and unlock again.')
    }
    text('gateTitle',titles[mode])
    text('gateDesc',descriptions[mode])
    form.hidden = !['setup','unlock','change'].includes(mode)
    next.hidden = mode!=='change'
    document.getElementById('gateNextLabel').hidden = next.hidden
    confirm.hidden = !['setup','change'].includes(mode)
    document.getElementById('gateConfirmLabel').hidden = confirm.hidden
    cancel.hidden = mode!=='change'
    retry.hidden = !['error','scriptError'].includes(mode)
    password.autocomplete = mode==='setup' ? 'new-password' : 'current-password'
    text('gatePasswordLabel',mode==='change'?ui('当前密码','Current password'):ui('密码','Password'))
    text('gateNextLabel',ui('新密码','New password'))
    text('gateConfirmLabel',ui('再次输入密码','Confirm password'))
    text('gateSubmit',busy?ui('处理中…','Please wait…'):mode==='setup'?ui('创建笔记库','Create library'):mode==='change'?ui('保存新密码','Save password'):ui('解锁','Unlock'))
    text('gateCancel',ui('取消','Cancel'))
    text('gateRetry',mode==='scriptError'?ui('重新加载','Reload'):ui('重试','Retry'))
    text('gateHelp',['setup','change'].includes(mode)
      ?ui('密码至少 10 个字符。请妥善保存，遗忘后将无法找回密码或访问加密笔记。','Use at least 10 characters. Keep your password safe. If you forget it, the password and encrypted notes cannot be recovered.')
      :ui('笔记和附件保存在此电脑的加密库中。忘记密码将无法解锁。','Notes and attachments are stored in an encrypted library on this computer. If you forget your password, you cannot unlock it.'))
    submit.disabled = busy
    cancel.disabled = busy
    password.disabled = next.disabled = confirm.disabled = busy
    if (message) setMessage(...message)
  }

  function setLanguage(code) {
    if (code!=='zh-CN'&&code!=='en') return
    language = code
    document.documentElement.lang = code
    try { localStorage.setItem('note-language', code) } catch {}
    window.webkit?.messageHandlers?.tipoLogin?.postMessage('language:'+code)
    render()
  }

  function show(newMode, notice=null) {
    mode = newMode
    form.reset()
    message = null
    status.hidden = true
    if (loaded) window.noteReader?.reset()
    document.body.classList.add('locked')
    gate.hidden = false
    render()
    if (!dialog.open) dialog.showModal()
    if (notice) setMessage(...notice)
    if (!form.hidden) password.focus()
  }

  function hide() {
    form.reset()
    message = null
    if (dialog.open) dialog.close()
    gate.hidden = true
    document.body.classList.remove('locked')
    if (loaded) window.noteReader?.sync(cur())
  }

  function announceError(code, operation) {
    if (code===409 && operation!=='setup') {
      setMessage('正在更新拾页，请稍后重试。','An update is in progress. Try again shortly.')
    } else if (code===401) {
      setMessage('密码不正确，请重试。','Incorrect password. Try again.')
    } else if (code===403 && operation==='setup') {
      setMessage('设置链接已失效，请重新启动应用程序。','The setup link has expired. Restart the application.')
    } else if (code===429) {
      setMessage('尝试次数过多，请稍候再试。','Too many attempts. Please wait and try again.')
    } else if (code===400) {
      setMessage('密码不符合要求，请检查长度。','Password does not meet the requirements. Check its length.')
    } else {
      setMessage('本机服务无法完成操作，请重试。','The local service could not complete the operation. Try again.')
    }
  }

  function validPassword(value) {
    return [...value].length>=10 && new TextEncoder().encode(value).length<=1024
  }

  async function post(path, data, bearer=null) {
    const headers = {'X-Tipo-Notes':'1','Content-Type':'application/json'}
    if (bearer) headers.Authorization = 'Bearer '+bearer
    const signal=path==='/api/update/prepare'?AbortSignal.timeout(8000):undefined
    return fetch(path,{method:'POST',headers,body:JSON.stringify(data),cache:'no-store',redirect:'error',signal})
  }

  async function requestStatus() {
    show('loading')
    try {
      const response=await fetch('/api/status',{cache:'no-store',redirect:'error'})
      if (!response.ok) throw Error()
      const result=await response.json()
      if(typeof result.ready!=='boolean')throw Error()
      if(result.ready){setupToken=null;show('unlock')}
      else show(setupToken?'setup':'missing')
    } catch { show('error') }
  }

  function loadScript(path) {
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script')
      script.src=path
      script.async=false
      script.onload=resolve
      script.onerror=reject
      document.head.append(script)
    })
  }

  async function openNotes() {
    if(loaded){hide();return}
    if(!loadingScripts) loadingScripts=(async()=>{
      for(const path of ['/files.js','/sync.js','/markdown-it.min.js','/markdown.js','/imports.js','/sunset.js','/print.js',
        '/pdf-engine.js','/pdf-viewer.js','/page-graph.js','/pages.js','/reader.js','/anthology.js','/notes.js'])await loadScript(path)
      notesCommand=window.tipoCommand
      notesQuit=window.tipoCanQuit
      notesLock=window.tipoLock
      checkUpdateReady=window.tipoCanInstallUpdate
      setUpdateLock=window.tipoSetUpdateLock
      installCommands()
      loaded=true
    })()
    try{
      await loadingScripts
      hide()
    } catch {show('scriptError')}
  }

  function requireUnlock(invalidToken) {
    if (token && token!==invalidToken) return Promise.resolve(token)
    if (!unlockWait) {
      token=null
      unlockWait=new Promise(resolve=>{resolveUnlock=resolve})
      show('unlock',['本机笔记库已锁定，请再次解锁。','Your local library is locked. Unlock again to continue.','info'])
    }
    return unlockWait
  }

  window.localRequest=async (path, options={})=>{
    if(path!=='/api/sync')throw Error('Invalid local library request')
    const request = (bearer,retrying=false) => {
      const headers = new Headers(options.headers)
      headers.set('X-Tipo-Notes','1')
      if(!headers.has('Content-Type'))headers.set('Content-Type','application/json')
      headers.set('Authorization','Bearer '+bearer)
      const signal=retrying||options.signal?.aborted?AbortSignal.timeout(90000):options.signal
      return fetch(path,{...options,headers,signal,cache:'no-store',redirect:'error'})
    }
    const bearer=token || await requireUnlock(null)
    const response=await request(bearer)
    if(response.status!==401)return response
    const replacement=await requireUnlock(bearer)
    return request(replacement,true)
  }

  window.finishLock=async ()=>{
    try {
      const response=await post('/api/lock',{},token)
      if(!response.ok&&response.status!==401)return false
      token=null
      window.noteReader?.reset()
      document.body.classList.add('locked')
      location.reload()
      return true
    } catch {return false}
  }

  window.changeLocalPassword=async ()=>{
    if(!loaded||!token||!gate.hidden)return
    if(notesQuit&&!await notesQuit())return
    show('change')
  }

  function installCommands() {
    const unlocked=()=>loaded&&gate.hidden&&!!token&&!busy&&!unlockWait
    window.tipoCanInstallUpdate=async()=>unlocked()&&await checkUpdateReady()&&unlocked()
    window.tipoSetUpdateLock=value=>{
      if(value===false){
        if(installing&&token)void post('/api/update/cancel',{},token).catch(()=>{})
        installing=false
        return setUpdateLock?.(false)??true
      }
      if(value!==true||!unlocked()||!setUpdateLock(true))return false
      installing=true
      return true
    }
    window.tipoPrepareUpdate=async()=>{
      if(!installing||!unlocked())return false
      try {
        const result=await post('/api/update/prepare',{},token)
        return result.ok&&unlocked()&&installing
      } catch {return false}
    }
    window.tipoCommand=(cmd,arg)=>{
      if(cmd==='language'){
        if(gate.hidden&&notesCommand)return notesCommand(cmd,arg)
        setLanguage(arg)
        return notesCommand?.(cmd,arg)
      }
      if(gate.hidden)return notesCommand?.(cmd,arg)
      if(cmd==='browser')window.webkit?.messageHandlers?.tipoLogin?.postMessage('browser')
    }
    window.tipoCanQuit=()=>{
      if(!gate.hidden)return Promise.resolve(!busy&&(!loaded||!window.tipoHasUnsaved?.()))
      return notesQuit?.() ?? Promise.resolve(true)
    }
    window.tipoLock=()=>{
      if(!gate.hidden)return Promise.resolve(!busy&&(!loaded||(mode==='unlock'&&!window.tipoHasUnsaved?.())))
      return notesLock?.() ?? Promise.resolve(true)
    }
  }

  // Closing a saved browser tab should not leave a phantom writer until expiry.
  window.addEventListener('pagehide',event=>{
    if(token&&!event.persisted&&!installing&&!window.tipoHasUnsaved?.()){
      void fetch('/api/lock',{method:'POST',keepalive:true,redirect:'error',
        headers:{'X-Tipo-Notes':'1','Content-Type':'application/json',Authorization:'Bearer '+token},
        body:'{}'}).catch(()=>{})
    }
  })

  form.onsubmit=async event=>{
    event.preventDefault()
    if(busy)return
    if(!password.value){
      setMessage('请输入密码。','Enter your password.')
      return
    }
    if(new TextEncoder().encode(password.value).length>1024){
      setMessage('密码长度超过 1024 字节。','Password exceeds 1024 bytes.')
      return
    }
    const operation=mode
    const chosen=operation==='change'?next.value:password.value
    if(['setup','change'].includes(operation)){
      if(!validPassword(chosen)){
        setMessage('密码至少需要 10 个字符，长度不超过 1024 字节。','Use at least 10 characters and no more than 1024 bytes.')
        return
      }
      if(chosen!==confirm.value){
        setMessage('两次输入的密码不一致。','The passwords do not match.')
        return
      }
    }
    const data=operation==='setup'?{password:chosen,setup:setupToken}:operation==='change'?{password:password.value,next:chosen}:{password:password.value}
    const bearer=token
    busy=true
    setMessage(null)
    render()
    try{
      const response=await post('/api/'+(operation==='change'?'password':operation),data,operation==='change'?bearer:null)
      if(!response.ok){
        if(response.status===409&&operation==='setup'){
          setupToken=null
          show('unlock')
        } else if(response.status===401&&operation==='change'){
          // A harmless empty read distinguishes a wrong current password from an expired session.
          const probe=await post('/api/sync',{action:'read',since:Number.MAX_SAFE_INTEGER},bearer)
          if(probe.status===401)void requireUnlock(bearer)
          else announceError(401,operation)
        } else announceError(response.status,operation)
        return
      }
      const result=await response.json()
      if(typeof result.token!=='string'||!result.token)throw Error()
      token=result.token
      setupToken=null
      form.reset()
      if(resolveUnlock){
        const resolve=resolveUnlock
        resolveUnlock=null
        unlockWait=null
        hide()
        resolve(token)
      } else if(operation==='change')hide()
      else await openNotes()
    }catch{
      setMessage('本机服务无法完成操作，请重试。','The local service could not complete the operation. Try again.')
    }finally{
      busy=false
      render()
      if(!gate.hidden&&!form.hidden)password.focus()
    }
  }

  cancel.onclick=()=>{if(mode==='change'&&!busy)hide()}
  retry.onclick=()=>mode==='scriptError'?location.reload():requestStatus()
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(mode==='change'&&!busy)hide()})
  document.getElementById('gateLanguage').onclick=()=>window.tipoCommand('language',language==='en'?'zh-CN':'en')
  window.addEventListener('tipo-language',()=>{
    language=document.documentElement.lang==='en'?'en':'zh-CN'
    render()
  })
  installCommands()
  setLanguage(language)
  requestStatus()
})()
