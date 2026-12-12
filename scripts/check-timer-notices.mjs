/** Timer endings away from Focus, remembered-duration wording and short-lived
 * success messages, on an installed page clock with its own storage. */
import { setPickerMinutes, applyPickerMinutes } from './focus-duration-actions.mjs'

export async function checkTimerNotices(browser, url, check) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.setDefaultTimeout(6000)
    await page.clock.install({ time: new Date('2026-11-03T12:00:00+08:00') })
    await page.goto(url)
    const button = (name, within = page) => within.getByRole('button', { name, exact: true })
    const session = () => page.evaluate(() => JSON.parse(localStorage.getItem('whale-focus:snapshot'))?.timer.session)
    const banner = page.locator('.timer-ended')
    const live = page.locator('.app > [aria-live]')
    const tab = name => page.locator('.tab-bar').getByRole('button', { name, exact: true })
    const startPausedRest = async () => {
      await button('潮汐呼吸').click()
      await button('暂停引导').click()
      await button('留个标记').waitFor()
    }
    const expire = async () => {
      const { durationMs } = await session()
      await page.clock.fastForward(durationMs + 100)
      await page.clock.runFor(300)
    }

    await button('开始专注').waitFor()
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.clock.runFor(500)
    check('Offline readiness adds no note to Focus', await button('查看状态').count() === 0)
    await page.clock.runFor(10_100)
    check('The time shows an edit mark', await page.locator('.fp-clock-trigger .fp-clock-edit').count() === 1)
    await page.locator('.fp-clock-edit').click()
    await page.getByRole('dialog', { name: '调专注时长' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog', { name: '调专注时长' }).waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: /^调整专注时长/ }).click()
    const picker = page.getByRole('dialog', { name: '调专注时长' })
    await picker.getByRole('slider', { name: '专注时长刻度尺' }).waitFor()
    await page.setViewportSize({ width: 320, height: 568 })
    const apply = await button('完成时长调整', picker).boundingBox()
    const nav = await page.locator('.tab-bar').boundingBox()
    check('The ruler keeps its apply button clear of navigation at 320x568', apply.y + apply.height <= nav.y)
    await page.setViewportSize({ width: 375, height: 812 })
    await setPickerMinutes(picker, 1)
    await applyPickerMinutes(picker)

    await button('开始专注').click()
    await button('暂停专注').waitFor()
    await tab('记录').click()
    const page0 = await page.evaluate(() => [document.scrollingElement.scrollHeight, document.querySelector('.tab-bar').getBoundingClientRect().y])
    await expire()
    await banner.waitFor()
    check('A focus ending on Records shows the result and its save state', (await banner.innerText()).includes('这一段计时结束了') && (await banner.innerText()).includes('已保存'))
    check('The ending reaches the shared live region', (await live.innerText()).includes('这一段计时结束了'))
    check('The tab title names the ending', await page.title() === '专注结束 — Whale Focus')
    const page1 = await page.evaluate(() => [document.scrollingElement.scrollHeight, document.querySelector('.tab-bar').getBoundingClientRect().y])
    check('The banner does not move the page', page0.every((value, i) => Math.abs(value - page1[i]) <= 1))
    await button('查看结果', banner).click()
    await button('潮汐呼吸').waitFor()
    check('Viewing the result opens Focus with no rest duration picker',
      await page.locator('.app').getAttribute('data-screen') === 'home' && await page.locator('.fp-result').isVisible() &&
      !await page.locator('.fp-rest-duration').count())
    await tab('记录').click()
    check('An ending already seen on Focus is not announced again', !await banner.count())
    await page.clock.runFor(300)
    check('The title stops naming a seen ending away from Focus and names Records', await page.title() === '记录 — Whale Focus')
    await tab('专注').click()

    await button('潮汐呼吸').click()
    await button('暂停引导').waitFor()
    check('The guide runs for exactly one minute', (await session()).durationMs === 60_000)
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await expire()
    await banner.waitFor()
    check('A rest ending on Settings offers a return without starting anything', (await banner.innerText()).includes('休息计时结束了') && await button('回到专注', banner).isVisible() && !await session())
    await button('知道了', banner).click()
    check('Dismissing leaves the reader on the same screen', !await banner.count() && await page.locator('.app').getAttribute('data-screen') === 'settings')
    const settingsText = await page.locator('.settings').innerText()
    check('Settings explains the fixed guide and how to return to the focus default',
      settingsText.includes('更改从下一段开始生效。潮汐呼吸每次 1 分钟。') &&
      settingsText.includes('改这里的专注时长或恢复默认后，专注页回到这里的时长。'))
    await button('回到专注').click()
    check('After a rest deadline, the clock names the next focus and the receipt gives the actual rest time',
      await page.locator('.fp-clock-phase').innerText() === '准备专注' &&
      (await page.locator('.fp-status').innerText()).includes('本次休息 1 分钟') && !await session())
    await startPausedRest()
    await button('记下想法').click()
    const writing = page.locator('#thought-text')
    await writing.fill('读一页')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await button('结束引导').waitFor()
    await page.clock.runFor(1000)
    await button('结束引导').click()
    check('A manual rest ending keeps the intention draft and focus start available',
      await button('开始专注').isEnabled() && await button('继续草稿').isVisible() &&
      (await page.locator('.fp-status').innerText()).includes('本次休息') && !await session())
    await button('继续草稿').click()
    check('The original intention is intact when reopened', await writing.inputValue() === '读一页')
    await button('收好').click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    const note = page.locator('.fp-note')
    const details = button('查看状态')
    const noteText = note.locator('.fp-note__text')
    await startPausedRest()
    await button('留个标记').click()
    await button('撤销标记', note).waitFor()
    check('A saved mark needs no details button', !await details.count())
    await page.clock.runFor(10_100)
    await noteText.getByText('已记下一个标记。').waitFor({ state: 'detached' })
    check('The message fades while its mark shortcuts stay', await button('撤销标记', note).isVisible() && await button('补充文字', note).isVisible())

    await button('撤销标记', note).click()
    const restore = button('撤销删除：空标记', note)
    await restore.waitFor()
    await page.evaluate(() => document.activeElement?.blur())
    await page.clock.runFor(10_100)
    await noteText.getByText('已删除。').waitFor({ state: 'detached' })
    check('Undoing a mark keeps its named restore after the message fades', await restore.isVisible())
    await restore.focus()
    await page.keyboard.press('Enter')
    await restore.waitFor({ state: 'detached' })
    check('Keyboard focus returns to a visible paused tool when its restore action goes away', await page.evaluate(() =>
      document.activeElement instanceof HTMLButtonElement && !!document.activeElement.getClientRects().length &&
      ['专注工具', '留个标记'].includes(document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim())))
    check('The named restore brings the mark back', (await page.evaluate(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')).thoughts)).filter(t => t.deletedAt === null).length >= 1)
    await page.clock.runFor(10_100)

    if (!await button('留个标记').isVisible()) await button('专注工具').click()
    await button('留个标记').click()
    await button('撤销标记', note).waitFor()
    await button('结束引导').click()
    await button('开始专注').click()
    await button('暂停专注').waitFor()
    check('The independent rest thought keeps its original owner when focus starts', (await session()).step === null &&
      await page.evaluate(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')).thoughts.some(t => t.text === '读一页' && t.sessionId === null)))
    await button('撤销标记', note).waitFor({ state: 'detached' })
    check('A new session retires the earlier mark shortcuts', !await button('补充文字', note).count())
    await button('结束专注').click()
    await button('确认结束', page.getByRole('dialog')).click()
    await button('开始专注').waitFor()
    await page.clock.runFor(10_100)

    await tab('记录').click()
    await page.getByRole('tab', { name: '想法', exact: true }).click()
    const thoughtDetail = page.locator('[data-jl-detail="note"]')
    await page.locator('[data-jl-note]').first().click()
    await button('删除这条想法', thoughtDetail).click()
    await page.locator('#rj-leaf').getByRole('button', { name: /^撤销删除/ }).waitFor()
    await tab('专注').click()
    check('A deletion made on Records offers no restore on Focus', !await note.getByRole('button', { name: /^撤销删除/ }).count())

    await tab('记录').click()
    const feedback = page.locator('#rj-leaf')
    const undoButtons = feedback.getByRole('button', { name: /^撤销删除/ })
    await page.locator('[data-jl-note]').first().click()
    await button('删除这条想法', thoughtDetail).click()
    await undoButtons.nth(1).waitFor()
    const restoreByKeyboard = async target => {
      const restoredId = await target.getAttribute('data-jl-undo')
      await target.focus()
      await page.keyboard.press('Enter')
      await undoButtons.nth(1).waitFor({ state: 'detached' })
      await page.waitForFunction(id => {
        const rowId = document.activeElement.closest('[data-jl-note]')?.dataset.jlNote
        return rowId === id && JSON.parse(localStorage.getItem('whale-focus:snapshot')).thoughts
          .some(thought => thought.id === id && thought.deletedAt === null)
      }, restoredId)
      return true
    }
    check('Restoring by keyboard returns focus to the restored thought', await restoreByKeyboard(undoButtons.first()))
    await page.locator('[data-jl-note]').first().click()
    await button('删除这条想法', thoughtDetail).click()
    await undoButtons.nth(1).waitFor()
    check('Restoring the last listed thought also keeps focus on it', await restoreByKeyboard(undoButtons.nth(1)))
    await tab('专注').click()

    await startPausedRest()
    await page.evaluate(() => {
      window.originalSetItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (name, value) {
        if (name === 'whale-focus:snapshot') throw new DOMException('Injected quota failure', 'QuotaExceededError')
        return window.originalSetItem.call(this, name, value)
      }
    })
    await button('留个标记').click()
    await details.waitFor()
    await page.clock.runFor(10_100)
    check('A failed save stays with its details', await details.isVisible() && (await note.innerText()).trim() !== '')
    await details.click()
    await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem })
    const panelUndo = page.locator('.fp-save-details').getByRole('button', { name: /^撤销/ }).first()
    await panelUndo.focus()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(100)
    check('An undo in the status panel leaves focus inside the panel', await page.evaluate(() => !!document.activeElement.closest('.focus-panel')))
    await page.keyboard.press('Escape')
    await button('结束引导').click()
    await button('开始专注').waitFor()
    await page.close()

    // Another tab settles the deadline; a save fails and is retried.
    const records = await context.newPage(), peer = await context.newPage()
    for (const tabPage of [records, peer]) { await tabPage.goto(url); await button('开始专注', tabPage).waitFor() }
    await button('开始专注', peer).click()
    await button('暂停专注', peer).waitFor()
    const recordsBanner = records.locator('.timer-ended'), recordsLive = records.locator('.app > [aria-live]')
    await records.locator('.tab-bar').getByRole('button', { name: '记录', exact: true }).click()
    await records.locator('.records-status-button').getByText('计时状态').waitFor()
    await button('结束专注', peer).click()
    await button('确认结束', peer.getByRole('dialog')).click()
    await button('潮汐呼吸', peer).waitFor()
    await peer.locator('.fp-result').waitFor()
    await records.locator('.records-status-button').getByText('计时状态').waitFor({ state: 'hidden' })
    check('A manual end in another tab raises no banner', !await recordsBanner.count())
    await button('开始专注', peer).click()
    await button('暂停专注', peer).waitFor()
    await records.locator('.records-status-button').getByText('计时状态').waitFor()
    const peerSession = await peer.evaluate(() => JSON.parse(localStorage.getItem('whale-focus:snapshot')).timer.session)
    await context.clock.fastForward(peerSession.durationMs + 100)
    await context.clock.runFor(500)
    await recordsBanner.waitFor()
    check('A deadline settled by either tab raises the banner', (await recordsBanner.innerText()).includes('这一段计时结束了'))
    check('The shared live region announces that ending', (await recordsLive.innerText()).includes('这一段计时结束了'))
    await button('查看结果', recordsBanner).click()
    await button('潮汐呼吸', records).waitFor()
    await records.locator('.fp-result').waitFor()
    await peer.close()

    await button('开始专注', records).click()
    await button('暂停专注', records).waitFor()
    await records.locator('.tab-bar').getByRole('button', { name: '记录', exact: true }).click()
    const failing = await records.evaluate(() => {
      window.originalSetItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (name, value) {
        if (name === 'whale-focus:snapshot') throw new DOMException('Injected quota failure', 'QuotaExceededError')
        return window.originalSetItem.call(this, name, value)
      }
      return JSON.parse(localStorage.getItem('whale-focus:snapshot')).timer.session
    })
    await context.clock.fastForward(failing.durationMs + 100)
    await context.clock.runFor(500)
    await recordsBanner.waitFor()
    check('A failed save says so in the banner and the announcement', (await recordsBanner.innerText()).includes('尚未保存') && (await recordsLive.innerText()).includes('尚未保存'))
    await records.evaluate(() => { Storage.prototype.setItem = window.originalSetItem })
    await records.locator('.records-status-button').click()
    await button('重试保存', records.locator('[data-jl-detail="status"]')).click()
    await recordsBanner.getByText('已保存', { exact: false }).waitFor()
    await records.keyboard.press('Escape')
    check('A successful retry updates the banner and the announcement together', (await recordsLive.innerText()).includes('已保存') && !(await recordsLive.innerText()).includes('尚未保存'))
    check('Timer notices produce no unexpected browser errors', errors.filter(text => !text.includes('Injected quota')).length === 0)
  } finally { await context.close() }
}
