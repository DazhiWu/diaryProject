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
  await button('年度总结').click()
  await page.locator('select option[value="2027"]').waitFor({ state: 'attached' })
  assert.equal(sessionReads, 1)
  assert.deepEqual(errors, [])
  console.log('Diary editor, dates, navigation and shared session passed')
} finally {
  await browser.close()
}
