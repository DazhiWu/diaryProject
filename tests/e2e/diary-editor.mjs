// Optional local Playwright check. Synthetic data only, with every API intercepted.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { firefox } = createRequire(import.meta.url)('playwright')
const browser = await firefox.launch()
const origin = 'http://127.0.0.1:3178'
try {
  const page = await browser.newPage({ timezoneId: 'Asia/Shanghai', serviceWorkers: 'block' })
  page.setDefaultTimeout(8000)
  await page.clock.setFixedTime(new Date('2027-01-13T01:30:00+08:00'))
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const row = {
    id: 1, date: '2027-01-08', content: 'Example', subtitle: 'January entry',
    image_paths: [1, 2, 3].map(i => `2027/20270108_${i}.webp`),
  }
  let sessionReads = 0
  let listReads = 0
  const created = []
  const uploads = []
  const commits = []
  let titles = 0
  let saved
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const reply = json => route.fulfill({ json })
    if (path === '/api/auth/session') {
      sessionReads++
      return reply({ role: 'admin' })
    }
    if (path === '/api/diaries/calendar') return reply([row])
    if (path === '/api/diaries/title') {
      titles++
      if (titles > 2) return route.fulfill({ status: 502, json: { error: 'AI unavailable' } })
      return reply({ subtitle: 'Test title' })
    }
    if (path === '/api/diaries' && route.request().method() === 'POST') {
      const data = route.request().postDataJSON()
      if (data.date === '2026-12-21') return route.fulfill({ status: 409, json: { error: 'duplicate' } })
      if (data.date === '2026-12-22') {
        assert.equal(data.subtitle, data.date)
        assert.deepEqual(data.image_paths, [])
      }
      created.push(data.date)
      return reply({ ...data, id: created.length + 1 })
    }
    if (/^\/api\/diaries\/[23]\/images$/.test(path)) {
      const body = route.request().postDataBuffer().toString('latin1')
      uploads.push(body.match(/filename="([^"]+)"/)?.[1])
      if (uploads.length === 3) return route.fulfill({ status: 500, json: { error: 'offline' } })
      return reply({ path: uploads.at(-1) })
    }
    if (/^\/api\/diaries\/[23]$/.test(path) && route.request().method() === 'PATCH') {
      const data = route.request().postDataJSON()
      commits.push([data.date, data.image_paths])
      return reply({ entry: { ...data, id: Number(path.at(-1)) }, residualPaths: [] })
    }
    if (path === '/api/diaries') {
      listReads++
      return reply({ entries: [row], totalCount: 1 })
    }
    if (path === '/api/diaries/1' && route.request().method() === 'PATCH') {
      saved = route.request().postDataJSON()
      return reply({ entry: { ...row, ...saved }, residualPaths: [] })
    }
    if (path === '/api/health') return reply([])
    return reply(null)
  })
  await page.goto(origin)
  const button = name => page.getByRole('button', { name, exact: true })
  await page.getByText('January entry', { exact: true }).click()
  await page.getByText('2027年01月08日', { exact: true }).waitFor()
  await button('编辑').click()
  assert.equal(await page.locator('input[type=date]').isDisabled(), true)
  await button('删除第 2 张照片').click()
  await button('第 2 张照片前移').click()
  await button('Update Entry').click()
  await button('返回列表').waitFor()
  assert.deepEqual(saved.image_paths, [row.image_paths[2], row.image_paths[0]])
  assert.equal(listReads, 1)
  await button('返回列表').click()
  await button('日历视图').click()
  await button('12').click()
  await button('创建日记').click()
  const date = page.locator('input[type=date]')
  assert.equal(await date.inputValue(), '2027-01-12')
  assert.equal(await date.getAttribute('max'), '2027-01-13')
  await button('Cancel').click()
  await button('写日记').click()
  await button('自动填写').click()
  const source = page.locator('#diary-source')
  const days = ['【致致日记2027.1.10】\nFirst', '【致致日记2027.1.11】\nSecond']
  await source.fill(days.join('\n'))
  const photo = name => ({
    name: name + '.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  })
  const pickers = page.locator('fieldset input[type=file]')
  await pickers.nth(0).setInputFiles([photo('a'), photo('b')])
  await button('第 2 张照片前移').click()
  await pickers.nth(1).setInputFiles(photo('c'))
  await source.fill(days[0])
  assert.equal(await button('自动填写并保存').isDisabled(), true)
  await source.fill(days.reverse().join('\n'))
  await button('自动填写并保存').click()
  await button('重试保存').click()
  await source.waitFor({ state: 'detached' })
  assert.equal(titles, 2)
  assert.deepEqual(created, ['2027-01-11', '2027-01-10'])
  assert.deepEqual(uploads, ['c.webp', 'b.webp', 'a.webp', 'a.webp'])
  assert.deepEqual(commits, [['2027-01-11', ['c.webp']], ['2027-01-10', ['b.webp', 'a.webp']]])
  await button('写日记').click()
  await button('自动填写').click()
  await source.fill('【致致日记2026.12.21】\nDuplicate')
  await button('自动填写并保存').click()
  await page.locator('[role=status]').filter({ hasText: '该日期已有日记' }).first().waitFor()
  assert.match(await source.inputValue(), /Duplicate/)
  await source.fill('【致致日记2026.12.22】\nText only')
  await button('自动填写并保存').click()
  await source.waitFor({ state: 'detached' })
  assert.equal(created.at(-1), '2026-12-22')
  assert.equal(uploads.length, 4)
  await button('年度总结').click()
  await page.locator('select option[value="2027"]').waitFor({ state: 'attached' })
  assert.equal(sessionReads, 1)
  assert.deepEqual(errors, [])
  console.log('Diary editor, dates, navigation and shared session passed')
} finally {
  await browser.close()
}
