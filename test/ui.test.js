import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { randomUUID } from 'node:crypto'

for (const [width,role] of [[375,'student'],[1280,'admin']]) {
  test('mock Auth session '+role+' '+width, async t => {
    const server = await preview({preview:{host:'127.0.0.1',port:0}})
    t.after(()=>server.close())
    const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || '/usr/bin/chromium'})
    t.after(()=>browser.close())
    const page = await browser.newPage({viewport:{width,height:800}})
    page.setDefaultTimeout(4000)
    const id = randomUUID()
    let attempts = 0
    await page.route('https://*.supabase.co/**',route=>{
      const url = new URL(route.request().url())
      if(url.pathname.includes('/token') && !attempts++) return route.fulfill({status:400,json:{message:'invalid'}})
      const json = url.pathname.includes('/profiles') ? [{role,name:'Test'}] :
        {access_token:'test',refresh_token:'test',expires_in:3600,user:{id}}
      return route.fulfill({json})
    })
    await page.goto(server.resolvedUrls.local[0])
    await page.fill('[type=email]','test@example.org')
    await page.fill('[type=password]',randomUUID())
    await page.click('form button')
    await page.getByText(/ログインできません/).waitFor()
    await page.click('form button')
    await page.waitForSelector('body[data-role='+role+'] h2')
    await page.reload()
    await page.waitForSelector('body[data-role='+role+'] h2')
    await page.click('#logout')
    await page.waitForSelector('form')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  })
}
