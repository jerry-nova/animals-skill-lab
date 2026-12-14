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
    const code = randomUUID().replaceAll('-','') + randomUUID().slice(-12) + 'cafe'
    const segment = data => Buffer.from(JSON.stringify(data)).toString('base64url')
    const jwt = [segment({alg:'HS256'}),segment({sub:id,exp:Math.floor(Date.now()/1000)+3600}), 'dGVzdA'].join('.')
    await page.route('https://*.supabase.co/**',route=>{
      const req = route.request()
      const path = new URL(req.url()).pathname
      if (path === '/functions/v1/lab-login') {
        assert.deepEqual(req.postDataJSON(),{code})
        if (!attempts++) return route.fulfill({status:401,json:{message:'private detail'}})
        return route.fulfill({json:{access_token:jwt,refresh_token:'test'}})
      }
      if(path === '/auth/v1/user') return route.fulfill({json:{id}})
      if(path === '/auth/v1/logout') return route.fulfill({json:{}})
      assert.equal(path,'/rest/v1/profiles')
      return route.fulfill({json:[{role,name:'Test'}]})
    })
    await page.goto(server.resolvedUrls.local[0])
    assert.equal(await page.locator('input,select').count(),1)
    await page.fill('[type=password]',code)
    await page.click('form button')
    await page.getByText(/ログインできません/).waitFor()
    assert.equal(await page.inputValue('[type=password]'),'')
    assert.ok(!(await page.textContent('body')).includes('private detail'))
    await page.fill('[type=password]',code)
    await page.click('form button')
    await page.waitForSelector('body[data-role='+role+'] h2')
    await page.reload()
    await page.waitForSelector('body[data-role='+role+'] h2')
    await page.click('#logout')
    await page.waitForSelector('form')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  })
}
