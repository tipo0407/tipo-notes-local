'use strict'

// Public, synthetic browser smoke test for the local editor.
// Run: node tools/test-editor.cjs /path/to/built-executable
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs/promises')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { chromium } = require('@playwright/test')

const origin = 'http://127.0.0.1:47831'
const setupPassword = `synthetic-${randomBytes(18).toString('hex')}`

function fail(message) { throw new Error(message) }

function assertPortFree() {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: 47831 })
    socket.setTimeout(700)
    socket.once('connect', () => { socket.destroy(); reject(new Error('Port 47831 is already occupied')) })
    socket.once('timeout', () => { socket.destroy(); resolve() })
    socket.once('error', error => {
      socket.destroy()
      if (error.code === 'ECONNREFUSED') resolve()
      else reject(new Error('Could not verify that port 47831 is free'))
    })
  })
}

function waitForSetup(child) {
  return new Promise((resolve, reject) => {
    let output = ''
    let settled = false
    const timer = setTimeout(() => done(new Error('App did not return a setup link')), 4000)
    function done(error, url) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdout.off('data', onData)
      child.stderr.off('data', onError)
      child.off('exit', onExit)
      error ? reject(error) : resolve(url)
    }
    function onData(chunk) {
      output += chunk.toString()
      const match = output.match(/http:\/\/127\.0\.0\.1:47831\/#setup=[A-Za-z0-9_-]+/)
      if (match) done(null, match[0])
    }
    function onError() { done(new Error('App failed before returning a setup link')) }
    function onExit() { done(new Error('App exited before returning a setup link')) }
    child.stdout.on('data', onData)
    child.stderr.on('data', onError)
    child.on('exit', onExit)
  })
}

async function waitUntilSaved(page) {
  await page.waitForFunction(() => {
    return typeof lib !== 'undefined' && lib.ready && lib.drafts.size === 0 && lib.status === '已保存'
  }, null, { timeout: 4000 })
}

async function createFolder(page, title) {
  await page.locator('#foldersHeading [data-do="addBook"]').click()
  await page.locator('#modal input[name="title"]').fill(title)
  await page.locator('#modal button[type="submit"]').click()
}

async function createChildFolder(page, parentName, title) {
  await page.locator('#nav .bookrow.folder').filter({ hasText: parentName }).click({ button: 'right' })
  await page.locator('#menu [role="menuitem"]').getByText('新建子文件夹', { exact: true }).click()
  await page.locator('#modal input[name="title"]').fill(title)
  await page.locator('#modal button[type="submit"]').click()
}

async function createNoteInFolder(page, folderName, title) {
  const folder = page.locator('#nav .bookrow.folder').filter({ hasText: folderName })
  await folder.locator('[data-filter]').click()
  await page.locator('[data-do="new"]:visible').first().click()
  await page.locator('#title').fill(title)
  await page.locator('#editor').fill(`Synthetic content ${title}`)
  await waitUntilSaved(page)
}

async function syntheticFolderOrder(page) {
  return page.locator('#nav .bookrow.folder').evaluateAll(rows => rows.map(row => row.getAttribute('title')))
}

async function main() {
  const executable = process.argv[2]
  if (!executable) fail('Pass the built executable as the first argument')
  const binary = path.resolve(executable)
  await fs.access(binary)
  await assertPortFree()

  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tipo-notes-editor-'))
  let child
  let browser
  try {
    child = spawn(binary, ['--app', '--no-reuse'], {
      env: { ...process.env, TIPO_NOTES_DATA_DIR: dataDir },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    const setupURL = await waitForSetup(child)
    assert.equal(new URL(setupURL).origin, origin)

    browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({viewport:{width:1280,height:850}})
    context.setDefaultTimeout(4000)
    await context.route('**/*', route => {
      let url
      try { url = new URL(route.request().url()) } catch { return route.abort() }
      if (url.origin !== origin) return route.abort()
      return route.continue()
    })
    await context.addInitScript(() => {
      window.bridgeMessages=[]
      Object.defineProperty(window, 'webkit', {
        configurable: true,
        value: { messageHandlers: { tipoLogin: { postMessage(message) { window.bridgeMessages.push(message) } } } }
      })
    })
    const page = await context.newPage()
    await page.goto(setupURL, { waitUntil: 'domcontentloaded' })
    await page.locator('#gatePassword').fill(setupPassword)
    await page.locator('#gateConfirm').fill(setupPassword)
    await page.locator('#gateSubmit').click()
    await page.locator('#gate').waitFor({state:'hidden'})
    await waitUntilSaved(page)

    await page.locator('[data-do="new"]:visible').first().click()
    const title = `Synthetic editor check ${Date.now()}`
    await page.locator('#title').fill(title)
    const markdown = '- first synthetic item\n- second synthetic item'
    await page.locator('#editor').click()
    await page.locator('#editor').evaluate((el, text) => {
      const clipboard = new DataTransfer()
      clipboard.setData('text/plain', text)
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }))
    }, markdown)
    await page.waitForFunction(() => document.querySelectorAll('#editor ul li').length >= 2, null, { timeout: 4000 })

    assert.deepEqual(await page.locator('#editor ul li').allTextContents(), ['first synthetic item','second synthetic item'])
    // Convert selected Markdown source through the editor's formatting menu.
    await page.locator('[data-do="formatToolbar"]').click()
    await page.locator('#editor').focus()
    await page.locator('#editor').evaluate(el => {
      el.textContent = '# selected synthetic heading\n\n- converted synthetic item'
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
      const range = document.createRange()
      range.selectNodeContents(el)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      remember()
    })
    await page.locator('[data-do="formatMore"]').click()
    await page.locator('#menu [data-format-command="markdown"]').click()
    await page.waitForFunction(() => document.querySelector('#editor h2, #editor h3')?.textContent.includes('selected synthetic heading') &&
      document.querySelector('#editor ul li')?.textContent.includes('converted synthetic item'), null, { timeout: 4000 })

    // Drop an in-memory Markdown file; no fixture or user file is read.
    await page.locator('#editor').focus()
    await page.locator('#editor').evaluate(el => {
      const range=document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      const selection=window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      const file = new File(['# dropped synthetic heading\n\n- dropped item'], 'synthetic-note.md', { type: 'text/markdown' })
      const transfer = new DataTransfer()
      transfer.items.add(file)
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer, clientX:-1,clientY:-1 }))
    })
    await page.waitForFunction(() => [...document.querySelectorAll('#editor h2,#editor h3')].some(el=>el.textContent.includes('dropped synthetic heading'))&&[...document.querySelectorAll('#editor li')].some(el=>el.textContent.includes('dropped item')), null, { timeout: 4000 })

    await page.locator('[data-do="more"]').click()
    await page.locator('#menu [role="menuitem"]').first().waitFor({ state: 'visible' })
    await page.keyboard.press('Escape')
    const sidebar = page.locator('[data-do="sidebar"]:visible').first()
    const before = await page.locator('#layout').getAttribute('class')
    await sidebar.click()
    assert.notEqual(await page.locator('#layout').getAttribute('class'), before, 'sidebar should toggle collapsed state')
    await sidebar.click()

    await waitUntilSaved(page)
    await page.reload()
    await page.locator('#gatePassword').fill(setupPassword)
    await page.locator('#gateSubmit').click()
    await page.locator('#gate').waitFor({state:'hidden'})
    await waitUntilSaved(page)
    await page.waitForFunction(expected=>document.querySelector('#title').value===expected,title,{timeout:4000})
    assert.match(await page.locator('#editor').innerText(), /dropped synthetic heading/)

    // The update entry remains a local UI path; bridge messages are inert.
    await page.locator('[data-do="settings"]').click()
    await page.locator('#menu [role="menuitem"]').filter({ hasText: /检查更新|Check for updates/ }).click()
    assert.ok(await page.evaluate(()=>window.bridgeMessages.includes('checkUpdate')))
    const secondPage = await context.newPage()
    await secondPage.goto(origin, { waitUntil: 'domcontentloaded' })
    await secondPage.locator('#gatePassword').fill(setupPassword)
    await secondPage.locator('#gateSubmit').click()
    await secondPage.locator('#gate').waitFor({state:'hidden'})
    await waitUntilSaved(secondPage)
    assert.equal(await page.evaluate(()=>window.tipoCanInstallUpdate()),true)
    assert.equal(await page.evaluate(()=>window.tipoSetUpdateLock(true)),true)
    assert.equal(await page.evaluate(()=>window.tipoPrepareUpdate()),false,'another unlocked session must prevent update preparation')
    assert.equal(await page.evaluate(()=>window.tipoSetUpdateLock(false)),true)
    await secondPage.evaluate(()=>window.tipoLock())
    await secondPage.locator('#gatePassword').waitFor({state:'visible'})
    assert.equal(await page.evaluate(()=>window.tipoCanInstallUpdate()),true)
    assert.equal(await page.evaluate(()=>window.tipoSetUpdateLock(true)),true)
    assert.equal(await page.evaluate(()=>window.tipoPrepareUpdate()),true,'the sole unlocked session should prepare the update')
    const cancelled=page.waitForResponse(response=>response.url()===origin+'/api/update/cancel')
    assert.equal(await page.evaluate(()=>window.tipoSetUpdateLock(false)),true)
    assert.ok((await cancelled).ok())

    await page.evaluate(() => window.tipoLock())
    await page.locator('#gatePassword').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#gateTitle').innerText(), '解锁笔记库')
    await page.locator('#gatePassword').fill(setupPassword)
    await page.locator('#gateSubmit').click()
    await page.locator('#gate').waitFor({state:'hidden'})
    await waitUntilSaved(page)

    // Folder counts and listings are direct-only; searching still crosses the tree.
    await createFolder(page, 'Synthetic direct parent')
    await createChildFolder(page, 'Synthetic direct parent', 'Synthetic direct child')
    await createChildFolder(page, 'Synthetic direct child', 'Synthetic direct grandchild')
    await createFolder(page, 'Synthetic empty parent')
    await createChildFolder(page, 'Synthetic empty parent', 'Synthetic side child')
    await createNoteInFolder(page, 'Synthetic direct parent', 'Synthetic parent note')
    await createNoteInFolder(page, 'Synthetic direct child', 'Synthetic child note')
    await createNoteInFolder(page, 'Synthetic direct grandchild', 'Synthetic grandchild note')
    await createNoteInFolder(page, 'Synthetic side child', 'Synthetic side child note')

    const folder = name => page.locator('#nav .bookrow.folder').filter({ hasText: name })
    await folder('Synthetic direct parent').locator('[data-filter]').click()
    await page.locator('#listPane header [data-do="sort"]').click()
    const folderSortMenu = page.locator('#menu [role="menuitem"]')
    const folderSortChoices = (await folderSortMenu.allTextContents()).join(' ')
    assert.match(folderSortChoices, /手动排序/)
    assert.match(folderSortChoices, /最近编辑/)
    assert.match(folderSortChoices, /创建时间/)
    assert.match(folderSortChoices, /标题名称/)
    await page.keyboard.press('Escape')
    assert.equal(await folder('Synthetic direct parent').locator('[data-filter] small').innerText(), '1')
    assert.equal(await folder('Synthetic direct child').locator('[data-filter] small').innerText(), '1')
    assert.equal(await folder('Synthetic direct grandchild').locator('[data-filter] small').innerText(), '1')
    assert.equal(await folder('Synthetic empty parent').locator('[data-filter] small').innerText(), '')

    await folder('Synthetic direct parent').locator('[data-filter]').click()
    assert.deepEqual(await page.locator('#list .row[data-id] .heading').allTextContents(), ['Synthetic parent note'])
    assert.deepEqual(await page.locator('#list .noterow').evaluateAll(rows => rows.map(row => ({
      depth: row.getAttribute('data-page-depth'),
      directRow: !!row.querySelector(':scope > button.row[data-id]'),
      hasHeading: !!row.querySelector(':scope > button.row[data-id] .heading')
    }))), [{ depth: '0', directRow: true, hasHeading: true }])
    await folder('Synthetic direct child').locator('[data-filter]').click()
    assert.deepEqual(await page.locator('#list .row[data-id] .heading').allTextContents(), ['Synthetic child note'])
    await folder('Synthetic direct grandchild').locator('[data-filter]').click()
    assert.deepEqual(await page.locator('#list .row[data-id] .heading').allTextContents(), ['Synthetic grandchild note'])
    await folder('Synthetic direct parent').locator('[data-filter]').click()
    await page.locator('#search').fill('Synthetic grandchild note')
    assert.deepEqual(await page.locator('#list .row[data-id] .heading').allTextContents(), ['Synthetic grandchild note'])

    // Direct note movement into a child folder is reversible and keeps the note intact.
    await page.locator('#search').fill('')
    await folder('Synthetic direct parent').locator('[data-filter]').click()
    const directNote = page.locator('#list .row[data-id]').filter({ hasText: 'Synthetic parent note' })
    await directNote.dragTo(page.locator('#nav .bookrow.folder').filter({ hasText: 'Synthetic direct child' }))
    await directNote.waitFor({ state: 'detached' })
    await page.locator('#toast button').waitFor({ state: 'visible' })
    await page.locator('#toast button').click()
    await page.locator('#list .row[data-id]').filter({ hasText: 'Synthetic parent note' }).waitFor({ state: 'visible' })

    // Moving a note above another keeps them siblings and survives navigation.
    await createNoteInFolder(page, 'Synthetic direct parent', 'Synthetic second note')
    const pair = page.locator('#list .row[data-id]')
    const initialPair = await pair.locator('.heading').allTextContents()
    assert.equal(initialPair.length, 2)
    await pair.nth(1).dragTo(pair.first(), { targetPosition: { x: 40, y: 2 } })
    await waitUntilSaved(page)
    await folder('Synthetic direct child').locator('[data-filter]').click()
    await folder('Synthetic direct parent').locator('[data-filter]').click()
    assert.deepEqual(await pair.locator('.heading').allTextContents(), initialPair.reverse())
    assert.equal(await page.locator('#list .noterow.is-subpage').count(), 0)

    // Folder sibling order can be changed from the touch friendly more menu.
    await createFolder(page, 'Synthetic menu A')
    await createFolder(page, 'Synthetic menu B')
    await createFolder(page, 'Synthetic menu C')
    await page.setViewportSize({ width: 390, height: 844 })
    const menuFolder = name => page.locator('#nav .bookrow.folder').filter({ hasText: name })
    const ensureSidebar = async () => {
      if (!await page.locator('#sidebar').isVisible()) await page.locator('#listPane [data-do="sidebar"]').click()
      await page.locator('#sidebar').waitFor({ state: 'visible' })
    }
    await ensureSidebar()
    await menuFolder('Synthetic menu B').locator('.extra').click()
    await page.locator('#menu [role="menuitem"]').getByText('上移', { exact: true }).click()
    assert.deepEqual((await syntheticFolderOrder(page)).filter(title => title.startsWith('Synthetic menu')), ['Synthetic menu B', 'Synthetic menu A', 'Synthetic menu C'])
    await ensureSidebar()
    await menuFolder('Synthetic menu B').locator('.extra').click()
    await page.locator('#menu [role="menuitem"]').getByText('下移', { exact: true }).click()
    assert.deepEqual((await syntheticFolderOrder(page)).filter(title => title.startsWith('Synthetic menu')), ['Synthetic menu A', 'Synthetic menu B', 'Synthetic menu C'])
    await ensureSidebar()
    await menuFolder('Synthetic menu B').locator('.extra').click()
    await page.locator('#menu [role="menuitem"]').getByText('下移', { exact: true }).click()
    assert.deepEqual((await syntheticFolderOrder(page)).filter(title => title.startsWith('Synthetic menu')), ['Synthetic menu A', 'Synthetic menu C', 'Synthetic menu B'])
    await waitUntilSaved(page)
    await page.reload()
    await page.locator('#gatePassword').fill(setupPassword)
    await page.locator('#gateSubmit').click()
    await page.locator('#gate').waitFor({state:'hidden'})
    await waitUntilSaved(page)
    assert.deepEqual((await syntheticFolderOrder(page)).filter(title => title.startsWith('Synthetic menu')), ['Synthetic menu A', 'Synthetic menu C', 'Synthetic menu B'])

    // Virtual list order is stored in the encrypted library. Reorder only
    // disposable synthetic notes so it cannot disturb earlier fixtures.
    const virtualOrders = await page.evaluate(async () => {
      const legacyKeys = ['note-manual-order:all', 'note-manual-order:inbox']
      for (const key of legacyKeys) localStorage.removeItem(key)
      const stamp = Date.now()
      const fixtures = Object.fromEntries(['all', 'inbox'].map(scope => [scope, [crypto.randomUUID(), crypto.randomUUID()]]))
      for (const [scope, ids] of Object.entries(fixtures)) {
        for (const [index, id] of ids.entries()) {
          lib.save(id, {...blank('inbox'), title:`Synthetic virtual order ${scope} ${index + 1}`, created:stamp, updated:stamp})
        }
      }
      if (!await lib.flush()) throw new Error('Could not save virtual order fixtures')
      const results = {}
      for (const scope of ['all', 'inbox']) {
        navigate(scope)
        draw()
        const ids = [...document.querySelectorAll('#list .row[data-id]')].map(row => row.dataset.id)
        const fixtureIds = fixtures[scope]
        if (!fixtureIds.every(id => ids.includes(id))) throw new Error(`Virtual order fixtures missing from ${scope}`)
        const [moving, target] = [...fixtureIds].sort((a, b) => ids.indexOf(a) - ids.indexOf(b))
        if (!pageGraph.reorderList([moving], target, true)) throw new Error(`Could not reorder ${scope}`)
        if (!await lib.flush()) throw new Error(`Could not save ${scope} order`)
        const record = lib.get(`order:${scope}`)
        if (record?.kind !== 'listOrder') throw new Error(`Missing encrypted ${scope} order record`)
        const targetIndex = record.noteOrder?.indexOf(target) ?? -1
        if (targetIndex < 0 || record.noteOrder?.[targetIndex + 1] !== moving) throw new Error(`Unexpected ${scope} order`)
        if (legacyKeys.some(key => localStorage.getItem(key) !== null)) throw new Error(`Legacy ${scope} order key was written`)
        results[scope] = { ids, noteOrder: record.noteOrder, fixtureIds }
      }
      return results
    })
    assert.ok(virtualOrders.all.noteOrder.length >= 2)
    assert.ok(virtualOrders.inbox.noteOrder.length >= 2)
    await page.reload()
    await page.locator('#gatePassword').fill(setupPassword)
    await page.locator('#gateSubmit').click()
    await page.locator('#gate').waitFor({state:'hidden'})
    await waitUntilSaved(page)
    const reloadedOrders = await page.evaluate(() => {
      const result = {}
      for (const scope of ['all', 'inbox']) {
        navigate(scope)
        draw()
        const record = lib.get(`order:${scope}`)
        if (record?.kind !== 'listOrder') throw new Error(`Missing reloaded ${scope} order`)
        result[scope] = {
          record,
          visibleIds: [...document.querySelectorAll('#list .row[data-id]')].map(row => row.dataset.id),
          legacyPresent: localStorage.getItem(`note-manual-order:${scope}`) !== null
        }
      }
      return result
    })
    for (const scope of ['all', 'inbox']) {
      assert.deepEqual(reloadedOrders[scope].record.noteOrder, virtualOrders[scope].noteOrder)
      assert.deepEqual([...reloadedOrders[scope].visibleIds].sort(), [...virtualOrders[scope].ids].sort(), `${scope} reload should preserve the existing visible notes`)
      assert.ok(virtualOrders[scope].fixtureIds.every(id => reloadedOrders[scope].visibleIds.includes(id)), `${scope} reload should retain its synthetic fixtures`)
      assert.equal(reloadedOrders[scope].legacyPresent, false, `${scope} should not use legacy localStorage`)
    }

    process.stdout.write('Synthetic editor smoke test passed.\n')
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (child && child.exitCode === null) {
      child.stdin.end()
      await new Promise(resolve => {
        const timer = setTimeout(() => { child.kill('SIGTERM'); resolve() }, 3000)
        child.once('exit', () => { clearTimeout(timer); resolve() })
      })
    }
    await fs.rm(dataDir, { recursive: true, force: true })
  }
}

main().catch(error => {
  process.stderr.write(`Synthetic editor smoke test failed: ${error.message}\n`)
  process.exitCode = 1
})
