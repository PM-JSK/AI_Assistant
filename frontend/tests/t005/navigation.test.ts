/** Black-box against an explicitly simulated, isolated server on 5199/8099.
 * Never run against the paid real-mode backend. Credentials: t005/test-only-password.
 * npm test = vitest; devDependencies vitest, playwright. No App import contract.
 */
import { afterAll, beforeAll, expect, test } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
let browser: Browser
let page: Page
beforeAll(async () => {
  const channel = process.env.T005_BROWSER_CHANNEL
  browser = await chromium.launch(channel ? { channel } : {})
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const health = await page.request.get('http://127.0.0.1:5199/api/health')
  expect(health.ok()).toBe(true)
  // Fail closed: operator must provide explicit simulated mode in health response.
  expect(JSON.stringify(await health.json())).toContain('simulated')
  await page.goto('http://127.0.0.1:5199/#login')
}, 30000)
afterAll(async () => { await browser?.close() })
test('B01-B04 login, blank task, reserved navigation and legacy URLs', async () => {
  await page.getByLabel('用户名').fill('t005')
  await page.getByLabel('密码', { exact: true }).fill('wrong')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByRole('alert').waitFor({ state: 'visible', timeout: 10000 })
  expect(page.url()).toContain('#login')
  await page.getByLabel('密码', { exact: true }).fill('test-only-password')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForURL('**/#task')
  const before = await (await page.request.get('http://127.0.0.1:5199/api/tasks')).json()
  const writes: string[] = []
  page.on('request', r => { if (r.method() !== 'GET' && r.url().includes('/api/')) writes.push(r.url()) })
  for (let i=0;i<5;i++) await page.getByRole('button', { name: '新任务', exact:true }).click()
  await page.getByRole('textbox', {name:'任务内容'}).fill('  ')
  await page.getByRole('textbox', {name:'任务内容'}).press('Enter')
  for (const [hash, title] of [['skills','技能'],['experts','专家'],['scheduled','定时任务']]) {
    await page.goto(`http://127.0.0.1:5199/#${hash}`)
    await page.reload()
    await page.getByRole('heading', {name:title, exact:true}).waitFor()
    expect(page.url()).toContain(`#${hash}`)
    expect(await page.locator('main').getByRole('button').count()).toBe(0)
  }
  for (const hash of ['employee','agent']) {
    await page.goto(`http://127.0.0.1:5199/#${hash}`)
    await page.waitForURL('**/#task')
  }
  expect(writes).toEqual([])
  expect(await (await page.request.get('http://127.0.0.1:5199/api/tasks')).json()).toEqual(before)
  expect(await page.locator('body').innerText()).not.toMatch(/员工咨询|咨询|人工坐席|转人工/)
}, 60000)
