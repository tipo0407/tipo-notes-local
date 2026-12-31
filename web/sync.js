// All document changes remain in memory until acknowledged by the local library.
// The read cursor advances only with server pages.
function orderScope(id) { return id === 'order:all' ? 'all' : id === 'order:inbox' ? 'inbox' : null }
function sameOrder(a,b) {
  return a?.kind === 'listOrder' && b?.kind === 'listOrder' && JSON.stringify(a.noteOrder) === JSON.stringify(b.noteOrder)
}
class Library {
  files = new FileVault(this)
  docs = new Map()
  drafts = new Map()
  versions = new WeakMap()
  sending = new Map()
  attempted = new Map()
  since = 0
  online = false
  ready = false
  status = '连接中'
  changed = () => {}
  signal = () => {}
  error = () => {}

  setStatus(label) { this.status = label; this.signal() }

  async init() {
    window.addEventListener('focus', () => this.sync())
    window.addEventListener('online', () => this.sync())
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden || this.drafts.size) this.sync()
    })
    this.channel = 'BroadcastChannel' in window ? new BroadcastChannel('tipo-notes-local') : null
    if (this.channel) this.channel.onmessage = () => this.schedule(100)
    setInterval(() => { if (!document.hidden || this.drafts.size) this.sync() }, 10000)
    await this.sync()
  }

  get(id) { return (this.drafts.get(id) || this.docs.get(id))?.doc }
  keys() { return new Set([...this.docs.keys(), ...this.drafts.keys()]) }

  save(id, doc, previous = this.get(id)) {
    const prev = this.drafts.get(id)
    const d = {
      id, doc, key:prev?.key || crypto.randomUUID(), op:crypto.randomUUID(),
      base:prev?.base ?? this.versions.get(previous) ?? this.docs.get(id)?.seq ?? 0
    }
    this.drafts.set(id, d)
    this.setStatus('等待保存')
    this.schedule(300)
  }

  schedule(delay) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.sync(), delay)
  }

  async rpc(command, bytes) {
    const headers={'Content-Type':'application/json'}
    if (bytes !== undefined) Object.assign(headers, {
      'Content-Type':'application/octet-stream',
      'X-Tipo-File':command.id, 'X-Tipo-Index':String(command.index)
    })
    const response = await localRequest('/api/sync', {
      method:'POST', cache:'no-store', redirect:'error', headers,
      signal:AbortSignal.timeout(bytes !== undefined || command.action==='fileGet' ? 90000 : 30000),
      body:bytes ?? JSON.stringify(command)
    })
    if ([401,403].includes(response.status)) throw Error('请重新解锁')
    if (response.status === 413) throw Error('笔记过大')
    if (response.status === 425) {
      this.files.confirmed.clear()
      throw Error('附件未就绪')
    }
    if (response.status === 507) throw Error('本机空间不足')
    if (!response.ok && response.status !== 409) throw Error('保存失败')
    if (command.action === 'fileGet') return response.arrayBuffer()
    const result = await response.json()
    if (command.action === 'read') for (const row of result.changes || []) await this.files.hydrate(row)
    if (result.current) await this.files.hydrate(result.current)
    return response.status === 409 ? {...result, conflict:true} : result
  }

  remember(row) {
    if (!Number.isSafeInteger(row.seq) || row.seq < 0) throw Error('保存失败')
    if ((this.docs.get(row.id)?.seq ?? -1) > row.seq) return
    this.docs.set(row.id, row)
    if (row.doc) this.versions.set(row.doc, row.seq)
  }

  fork(d) {
    this.drafts.delete(d.id)
    this.attempted.delete(d.id)
    if (!d.doc) {
      this.changed()
      this.error('其他窗口已更新，未永久删除')
      return
    }
    const id = (d.doc.kind === 'book' ? 'b-' : '') + d.key
    const english = document.documentElement.lang === 'en'
    const suffix = english ? ' · Conflict copy' : ' · 冲突副本'
    const limit = d.doc.kind === 'book' ? 50 : 300
    const title = (d.doc.title || (english ? 'Untitled' : '无标题')).slice(0,limit-suffix.length)+suffix
    const doc = {...d.doc, title}
    if (doc.kind === 'note') { doc.updated = Date.now(); doc.trash = false }
    this.save(id, doc)
    this.changed(d.id, id)
    this.error('多个窗口都有修改，已保留冲突副本')
  }

  async push(d) {
    const {id, op, base, doc} = d
    this.sending.set(id, op)
    let result
    try {
      const prepared = await this.files.prepare(doc)
      if(!this.attempted.has(id))this.attempted.set(id,new Set())
      this.attempted.get(id).add(op)
      result = await this.rpc({action:'save', id, op, base, doc:prepared, mediaVersion:1})
    } finally {
      this.sending.delete(id)
    }
    const latest = this.drafts.get(id)
    const row = result.conflict ? result.current : {id, op, doc, seq:result.seq}
    if (row) this.remember(row)
    if (!latest) return
    if (result.conflict) {
      const acknowledged = row && (row.op === op || (orderScope(id) ? sameOrder(row.doc,doc) : JSON.stringify(row.doc) === JSON.stringify(doc)))
      if (!acknowledged) {
        if (row && this.attempted.get(id)?.has(row.op)) {
          latest.base = row.seq
          this.attempted.delete(id)
          return
        }
        if (orderScope(id)) {
          // A collection preference cannot become a conflict-copy document.
          if (!row || (!sameOrder(latest.doc,row.doc) &&
              this.orderConflict?.(orderScope(id),latest.doc?.noteOrder ?? null) !== true)) throw Error('保存失败')
          this.drafts.delete(id)
          this.attempted.delete(id)
          this.changed()
          this.channel?.postMessage('update')
          return
        }
        this.fork(latest)
        return
      }
      if(doc) this.versions.set(doc, row.seq)
    }
    this.attempted.delete(id)
    if (latest.op === op) {
      this.drafts.delete(id)
      if (orderScope(id) && !sameOrder(doc,this.docs.get(id)?.doc)) this.changed()
    }
    else latest.base = row.seq
    this.channel?.postMessage('update')
  }

  async runSync() {
    if (this.drafts.size) this.setStatus('正在保存')
    let redraw = false
    try {
      const pending = Array.from(this.drafts.values())
      for (const d of pending) if (this.drafts.get(d.id) === d) await this.push(d)
      let more
      do {
        const page = await this.rpc({action:'read', since:this.since})
        if (!Array.isArray(page.changes) || typeof page.more !== 'boolean') throw Error('保存失败')
        more = page.more
        if (!page.changes.length) {
          if (more) throw Error('保存失败')
          break
        }
        for (const row of page.changes) {
          if (!Number.isSafeInteger(row.seq) || row.seq <= this.since) throw Error('保存失败')
          this.since = row.seq
          if ((this.docs.get(row.id)?.seq || 0) >= row.seq) continue
          this.remember(row)
          if (!this.drafts.has(row.id)) redraw = true
        }
      } while(more)
      if (redraw || !this.ready) {
        this.ready = true
        this.changed()
      }
      this.ordersReady?.()
      this.online = true
      this.last = Date.now()
      this.setStatus(this.drafts.size ? '等待保存' : '已保存')
      if (this.drafts.size) this.schedule(300)
      return true
    } catch (err) {
      if(redraw&&this.ready)this.changed()
      this.online = false
      const messages = ['请重新解锁','笔记过大','保存失败','附件未就绪','附件校验失败','本机空间不足']
      this.setStatus(messages.includes(err.message) ? err.message : '本机服务不可用')
      return false
    }
  }

  sync() {
    clearTimeout(this.timer)
    if (!this.inFlight) {
      this.inFlight = this.runSync().finally(() => {
        this.inFlight = null
      })
    }
    return this.inFlight
  }

  async flush() {
    let ok = await this.sync()
    while (ok && this.drafts.size) ok = await this.sync()
    return !this.drafts.size && !this.sending.size
  }
}
