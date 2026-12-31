// A PDF export always uses the prepared, sanitized reading layout. The original
// attachment is never a print target and remains byte-for-byte unchanged.
(() => {
  let pending = null
  window.tipoPrintFinished = (id, result) => {
    if (pending?.id !== id) return
    const task = pending
    pending = null
    result === 'failed' ? task.reject(new Error('PDF export failed')) : task.resolve()
  }
  window.tipoPrintDocument = async title => {
    if (pending || !document.getElementById('notePrint') || document.body.classList.contains('locked')) throw Error('Print unavailable')
    const id = crypto.randomUUID()
    const safe = String(title || ui('笔记','Note')).replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').trim().slice(0,90)
    const bridge = window.webkit?.messageHandlers?.tipoLogin
    if (bridge && window.tipoNativePDF === true) {
      return new Promise((resolve,reject) => {
        pending = { id, resolve, reject }
        try { bridge.postMessage('exportPDF:' + id + ':' + safe) }
        catch { window.tipoPrintFinished(id,'failed') }
      })
    }
    const old = document.title
    document.title = safe || old
    try {
      await new Promise((resolve,reject) => {
        let timer
        const complete = () => {
          clearTimeout(timer)
          window.removeEventListener('afterprint',complete)
          resolve()
        }
        window.addEventListener('afterprint',complete,{once:true})
        try {
          window.print()
          // Some embedded browsers and cancelled dialogs never send afterprint.
          timer = setTimeout(complete, matchMedia('print').matches ? 60000 : 1000)
        } catch (e) {
          window.removeEventListener('afterprint',complete)
          reject(e)
        }
      })
    } finally { document.title = old }
  }
})()

