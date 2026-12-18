import { readFileSync, mkdirSync } from 'node:fs'
const sql = readFileSync('supabase/migrations/007_curriculum.sql', 'utf8')
const fixed = Array.from(
  sql.matchAll(/\((\d+), '([^']+)', '([^']+)', '([^']+)',/g),
  ([, n, name, label_ja, description]) => ({ curriculum_no: Number(n), name, label_ja, description }),
)
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { randomUUID } from 'node:crypto'
import { curriculum } from '../src/levels.js'

const stageTitles = curriculum({skills: [], ratings: []}, {id:'test', coach:'coach', student:'student'}).courses.map(c=>c.title)
const checkDial = async (page) => {
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.jog').evaluate(el => Promise.all(el.getAnimations().filter(a=>a.effect.getTiming().iterations !== Infinity).map(a=>a.finished.catch(()=>{}))))
  const result = await page.locator('.jog-readout').evaluate(readout => {
    const jog = readout.closest('.jog').getBoundingClientRect()
    const logo = readout.querySelector('.jog-symbol').getBoundingClientRect()
    const number = readout.querySelector('.dial-number').getBoundingClientRect()
    const caption = readout.querySelector('.jog-caption').getBoundingClientRect()
    // A rectangular text box can cross a circular ring at its corners even
    // when its center is safely inside. Check the furthest of all four corners.
    const cx = (jog.left+jog.right)/2
    const cy = (jog.top+jog.bottom)/2
    const captionRadius = Math.max(...[caption.left,caption.right].flatMap(x=>[caption.top,caption.bottom].map(y=>Math.hypot(x-cx,y-cy)))) / jog.width
    return {
      captionRadius,
      centerX: Math.abs((jog.left+jog.right-number.left-number.right)/2),
      centerY: Math.abs((jog.top+jog.bottom-number.top-number.bottom)/2),
      above: number.top-logo.bottom,
      below: caption.top-number.bottom,
      left: number.left-jog.left,
      right: jog.right-number.right,
    }
  })
  assert.ok(result.centerX < 1.5 && result.centerY < 1.5 && result.above >= 1 && result.below >= 1 && result.left>0 && result.right>0 && result.captionRadius<0.29, JSON.stringify(result))
}

for (const [width, role] of [
  [375, 'student'],
  [375, 'admin'],
  [1280, 'admin'],
]) {
  test('Chromium V1.8 mock API ' + role + ' ' + width, async (t) => {
    const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
    t.after(() => server.close())
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    page.setDefaultTimeout(4000)
    const id = randomUUID()
    const coach = role === 'admin'
    const team = {
      id: randomUUID(),
      coach: coach ? id : randomUUID(),
      student: coach ? randomUUID() : id,
    }
    const secondTeam = coach ? {id:randomUUID(), coach:id, student:randomUUID()} : null
    const task = randomUUID()
    const created_at = '2026-01-01T10:00:00Z'
    const tables = {
      profiles: [
        { id, role, name: 'Test' },
        { id: coach ? team.student : team.coach, name: 'Partner' },
        ...(secondTeam ? [{id:secondTeam.student, name:'Second Student', role:'student'}] : []),
      ],
      pairs: secondTeam ? [team,secondTeam] : [team],
      skills: fixed.map((s) => ({ ...s, id: randomUUID() })),
      ratings: [],
      comments: [],
      notifications: [{ id: randomUUID(), body: 'notice', created_at }],
      missions: [
        { id: task, pair_id: team.id, status: coach ? '提出済み' : '再提出', title: 'Mix', created_at },
      ],
      mission_skills: [],
      audio: [],
      reviews: [],
      submissions: coach ? [{ id: randomUUID(), mission: task, created_at }] : [],
    }
    const wav = Buffer.alloc(16044)
    wav.write('RIFF')
    wav.writeUInt32LE(wav.length - 8, 4)
    wav.write('WAVEfmt ', 8)
    wav.writeUInt32LE(16, 16)
    wav.writeUInt16LE(1, 20)
    wav.writeUInt16LE(1, 22)
    wav.writeUInt32LE(8000, 24)
    wav.writeUInt32LE(16000, 28)
    wav.writeUInt16LE(2, 32)
    wav.writeUInt16LE(16, 34)
    wav.write('data', 36)
    wav.writeUInt32LE(16000, 40)
    for (let i = 0; i < 8000; i++) wav.writeInt16LE(Math.round(Math.sin(i * 0.2) * 22000), 44 + 2 * i)
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9WQAAAAASUVORK5CYII=','base64')
    let assigned, imageUploaded=false,
      uploaded = false,
      version = 'v1'
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    let attempts = 0
    const code = width === 375 ? randomUUID().slice(0, 8) : randomUUID().repeat(2)
    const segment = (data) => Buffer.from(JSON.stringify(data)).toString('base64url')
    const jwt = [
      segment({ alg: 'HS256' }),
      segment({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 }),
      'dGVzdA',
    ].join('.')
    await page.route('https://*.supabase.co/**', (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      if (path === '/functions/v1/lab-login') {
        assert.deepEqual(req.postDataJSON(), { code })
        if (!attempts++) return route.fulfill({ status: 401, json: { message: 'private detail' } })
        return route.fulfill({ json: { access_token: jwt, refresh_token: 'test' } })
      }
      if (path === '/auth/v1/user') return route.fulfill({ json: { id } })
      if (path === '/auth/v1/logout') return route.fulfill({ json: {} })
      if (path.startsWith('/storage/v1/object/sign/')) {
        if (req.method() === 'POST')
          return route.fulfill({ json: { signedURL: path.includes('lab-images')?'/object/sign/lab-images/test.png?token=test':'/object/sign/lab-audio/test.wav?token=test' } })
        if (path.includes('lab-images')) return route.fulfill({body:png,contentType:'image/png'})
        return route.fulfill({
          status: 206,
          headers: { 'accept-ranges': 'bytes', 'content-range': 'bytes 0-16043/16044' },
          body: wav,
          contentType: 'audio/wav',
        })
      }
      if(path.startsWith('/storage/v1/object/lab-images/')){
        imageUploaded=req.postDataBuffer().equals(png)&&req.headers()['content-type']==='image/png'
        return route.fulfill({json:{}})
      }
      if (path.startsWith('/storage/v1/object/lab-audio/')) {
        uploaded =
          req.postDataBuffer().equals(wav) && req.headers().apikey?.startsWith('sb_publishable_')
        return route.fulfill({ json: {} })
      }
      if (path.endsWith('/rpc/lab_revision')) return route.fulfill({ json: version })
      if (path.endsWith('/rpc/lab_usage')) return route.fulfill({ json: 800000000 })
      if (path.endsWith('/rpc/lab_assign')) {
        assigned = req.postDataJSON()
        return route.fulfill({ json: task })
      }
      if (path.endsWith('/rpc/lab_finish')) {
        tables.audio.find(a=>a.id===req.postDataJSON().target).ready = true
        return route.fulfill({ json: null })
      }
      const table = path.split('/').pop()
      const rows = tables[table]
      if (req.method() === 'POST') {
        const item = { ...req.postDataJSON(), id: randomUUID(), created_at, author: id, owner_id: id }
        rows.push(item)
        return route.fulfill({ json: item })
      }
      if (req.method() === 'PATCH') {
        const filter=new URL(req.url()).searchParams.get('id')
        if(table==='notifications') {
          for(const row of rows) if(!filter||filter.includes(row.id)) Object.assign(row,req.postDataJSON())
        } else Object.assign(rows[0],req.postDataJSON())
      }
      if (req.method() === 'DELETE') rows.shift()
      return route.fulfill({
        json: path.endsWith('/profiles') && new URL(req.url()).searchParams.has('id') ? [rows[0]] : rows,
      })
    })
    await page.goto(server.resolvedUrls.local[0])
    if (process.env.UI_SCREENSHOTS) {
      mkdirSync(process.env.UI_SCREENSHOTS, { recursive: true })
      await page.locator('#login').waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(1200)
      await page.screenshot({ path: process.env.UI_SCREENSHOTS + '/login-' + width + '-' + role + '.png' })
    }
    await page.waitForFunction(() => document.querySelector('.login-brand').naturalWidth > 0)
    assert.equal(await page.locator('input,select').count(), 1)
    await page.fill('[type=password]', '1234567')
    await page.click('form button')
    assert.equal(attempts, 0)
    await page.fill('[type=password]', code)
    await page.click('form button')
    await page.getByText(/ログインできません/).waitFor()
    assert.equal(await page.inputValue('[type=password]'), '')
    assert.ok(!(await page.textContent('body')).includes('private detail'))
    await page.fill('[type=password]', code)
    await page.click('form button')
    await page.waitForSelector('body[data-role=' + role + '] h2')
    await page.locator('#notificationDialog[open]').waitFor()
    assert.equal(await page.locator('#notificationBadge').innerText(),'1')
    await page.locator('#notificationDialog [data-notice=close]').click()
    await page.reload()
    await page.waitForSelector('body[data-role=' + role + '] h2')
    const act = (action) =>
      page
        .locator('[data-act="' + action + '"]')
        .first()
        .click()
    const tab = (title) => page.locator('nav button', { hasText: title }).click()
    const save = async () => {
      await page.locator('#editor form button').first().click()
      await page.waitForFunction(
        () =>
          !document.querySelector('#editor').open ||
          document.querySelector('#editor [role=alert]').textContent !== '処理中…',
        null,
        { timeout: 10000 },
      )
      if (await page.locator('#editor').isVisible())
        throw Error(await page.locator('#editor [role=alert]').textContent())
      await page.waitForSelector('#editor', { state: 'hidden', timeout: 10000 })
    }
    await page.waitForSelector('.radar')
    assert.equal(await page.locator('#notificationDialog').isVisible(),false,'login popup must not repeat on reload')
    assert.ok(await page.locator('#notificationBell').isVisible())
    await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}))
    const bellRect=await page.locator('#notificationBell').boundingBox()
    assert.ok(bellRect.y>=0 && bellRect.y<90,'notification bell must remain visible while scrolling')
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
    assert.doesNotMatch(await page.locator('.toolbar').innerText(), /担当ペア/)
    const studentPicker = page.getByRole('combobox', {name:'受講生を選択'})
    assert.equal(await studentPicker.count(), coach ? 1 : 0)
    if (coach) {
      assert.deepEqual(await studentPicker.locator('option').allTextContents(), ['Partner','Second Student'])
      await studentPicker.selectOption(secondTeam.id)
      assert.equal(await studentPicker.inputValue(), secondTeam.id)
      await studentPicker.selectOption(team.id)
      assert.equal(await studentPicker.inputValue(), team.id)
    } else {
      assert.equal(await page.locator('#toolbar select').count(), 0)
      assert.equal(await page.locator('#toolbar').isVisible(), false)
    }
    await page.waitForFunction(() => [...document.querySelectorAll('[data-count]')].every(n => n.textContent === n.dataset.count + (n.dataset.suffix ?? '%')))
    assert.equal(await page.locator('.dial-number').count(), 1)
    await page.evaluate(() => document.fonts.ready)
    await checkDial(page)
    if (width === 1280) {
      // Check every real stage title for whole-word wrapping at all layout breakpoints.
      for (const viewportWidth of [320,375,600,800,801,1024,1280,1585,1920]) {
        await page.setViewportSize({width:viewportWidth,height:900})
        const overflows = await page.locator('.stage-title').evaluate((heading,titles)=>{
          const original=heading.innerHTML
          const bad=[]
          for(const title of titles) {
            heading.replaceChildren()
            title.split(/\s+/).forEach((word,i)=>{
              if(i) heading.append(document.createTextNode(' '))
              const span=document.createElement('span');span.className='stage-title-word';span.textContent=word;heading.append(span)
            })
            const h=heading.getBoundingClientRect()
            for(const word of heading.children) {
              const r=word.getBoundingClientRect()
              if(r.left<h.left-1 || r.right>h.right+1 || word.getClientRects().length!==1) bad.push(title+': '+word.textContent)
            }
          }
          heading.innerHTML=original
          return bad
        }, stageTitles)
        assert.deepEqual(overflows, [], 'Title overflow at '+viewportWidth)
        await checkDial(page)
        if (viewportWidth===1585 && process.env.UI_SCREENSHOTS) await page.screenshot({path:process.env.UI_SCREENSHOTS+'/hotfix-1585.png',fullPage:false})
      }
      await page.setViewportSize({width,height:800})
    }
    assert.ok(await page.locator('#screen').evaluate(el => el.classList.contains('motion-enter')))
    await page.locator('[data-act=open-skills]').first().click()
    await page.waitForSelector('.stage-group')
    await tab('HOME')
    await page.waitForSelector('.radar')
    if (process.env.UI_SCREENSHOTS) {
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(1200)
      await page.screenshot({ path: process.env.UI_SCREENSHOTS + '/home-' + width + '-' + role + '.png', fullPage: true })
    }
    assert.equal(await page.locator('.course').count(), 17)
    assert.equal(await page.locator('.course:visible').count(), 4)
    await page.locator('[data-act=tier][data-id="番外編"]').click()
    assert.equal(await page.locator('.course:visible').count(), 5)
    if (coach) {
      const previewNode = page.locator('.course:visible').first()
      assert.equal(await previewNode.getAttribute('aria-disabled'), null)
      assert.match(await previewNode.innerText(), /ロック · 閲覧可/)
      await previewNode.click()
      const preview = page.locator('.stage-preview[data-stage="EX.01"][open]')
      await preview.waitFor()
      assert.equal(await preview.locator('.branch').count(), 8)
      assert.equal(await preview.locator('[data-act=rate]').count(), 0)
      assert.equal(await page.locator('.stage-preview').count(), 16)
      assert.equal(await page.locator('.skill-history').count(), 89)
      assert.equal(await page.locator('[data-act=rate]').count(), 5)
      await preview.getByText(fixed[60].description, { exact: true }).waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await tab('HOME')
    } else {
      assert.equal(await page.locator('.course:visible').first().getAttribute('aria-disabled'),'true')
      await page.locator('.course:visible').first().dispatchEvent('click')
      assert.match(await page.innerText('#achievement'), /未解放/)
      await tab('SKILLS')
      assert.equal(await page.locator('.stage-preview').count(), 0)
      assert.equal(await page.locator('.skill-history').count(), 5)
      assert.equal(await page.getByText(fixed[60].description, { exact: true }).count(), 0)
      await tab('HOME')
    }
    await page.locator('[data-act=tier][data-id="初級"]').click()
    await page.locator('.course[aria-current=step]').click()
    await page.waitForSelector('.stage-group[open]')
    await tab('HOME')
    await page.waitForSelector('.radar')
    await page.locator('#motion').click()
    assert.equal(await page.locator('html').getAttribute('data-motion'), 'off')
    await page.locator('#motion').click()
    assert.equal(await page.locator('html').getAttribute('data-motion'), 'on')
    assert.equal(await page.locator('.radar text').count(), 5)
    assert.match(await page.innerText('.stage-now'), /STAGE 01/)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.waitForSelector('.warn')
    await page.locator('#notificationBell').click()
    await page.locator('#notificationDialog').getByRole('button',{name:'既読',exact:true}).click()
    await page.getByText('未読の通知はありません').waitFor()
    assert.equal(await page.locator('#notificationBadge').isVisible(),false)
    await page.locator('#notificationDialog [data-notice=close]').click()
    version = 'v2'
    tables.notifications.push({ id: randomUUID(), body: '別端末の更新', created_at })
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await page.locator('#notificationBadge:visible').waitFor()
    assert.equal(await page.locator('#notificationDialog').isVisible(),false)
    assert.equal(await page.locator('#screen').evaluate(el => el.classList.contains('motion-enter')), false)
    await tab('SKILLS')
    await page.locator('#notificationBell').click()
    await page.getByText('別端末の更新').waitFor()
    await page.locator('#notificationDialog').getByRole('button',{name:'すべて既読'}).click()
    await page.getByText('未読の通知はありません').waitFor()
    await page.locator('#notificationDialog [data-notice=close]').click()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await tab('SKILLS')
    assert.equal(await page.locator('#screen > article').evaluate(el => getComputedStyle(el).animationName), 'none')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    assert.equal(await page.locator('[data-act=skill]').count(), coach ? 1 : 0)
    await act('rate')
    const ratingDialog = page.locator('#editor')
    assert.equal(await ratingDialog.locator('select[name=score]').count(), 0)
    assert.equal(await ratingDialog.getByRole('radio').count(), 5)
    assert.ok(await ratingDialog.getByRole('radio', {name:'未評価',exact:true}).isChecked())
    for (const name of ['×','△','○','◎','未評価']) {
      const option = ratingDialog.getByRole('radio',{name,exact:true})
      await option.check()
      assert.ok(await option.isChecked())
    }
    assert.equal(tables.ratings.length, 0, 'Choosing a mark must not save prematurely')
    await ratingDialog.getByRole('button',{name:'キャンセル'}).click()
    assert.equal(tables.ratings.length, 0)
    await act('rate')
    await ratingDialog.getByRole('radio',{name:'◎',exact:true}).check()
    if (process.env.UI_SCREENSHOTS) await page.screenshot({path:process.env.UI_SCREENSHOTS+'/rating-'+width+'-'+role+'.png'})
    await save()
    await page.getByText('◎', { exact: true }).first().waitFor()
    assert.equal(tables.ratings[0].score, 3)
    const rateCount = async (n) =>
      page.waitForFunction((n) => document.querySelectorAll('[data-act=rate]').length === n, n)
    await rateCount(5)
    const remote = async (first, last, score, body = '') => {
      version = randomUUID()
      for (let n = first; n <= last; n++) {
        tables.ratings.unshift({
          id: randomUUID(),
          skill: tables.skills[n - 1].id,
          score,
          body,
          pair_id: team.id,
          author: team.coach,
          created_at: new Date(Date.UTC(2026, 1, 1, 0, 0, tables.ratings.length)).toISOString(),
        })
      }
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    }
    await remote(1, 5, 3)
    await rateCount(10)
    assert.match(await page.innerText('#achievement'), /STAGE 02.*解放/)
    await remote(6, 12, 3)
    await rateCount(15)
    await tab('HOME')
    await page.waitForFunction(() => document.querySelector('.dial-number')?.textContent === '20%')
    if (process.env.UI_SCREENSHOTS) {
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(500)
      await page.screenshot({ path: process.env.UI_SCREENSHOTS + '/stage03-' + width + '-' + role + '.png', fullPage: true })
    }
    await tab('SKILLS')
    await remote(13, 59, 3)
    await rateCount(60)
    await remote(60, 60, 3)
    await rateCount(89)
    const history = page.locator('.skill-history').last()
    const toggleHistory = history.locator(':scope > summary')
    const checkHistory = async () => {
      await rateCount(89)
      await page.locator('.stage-group > summary', { hasText: 'EX.05' }).click()
      assert.equal(await page.locator('.skill-history').count(), 89)
      assert.equal(await page.locator('.skill-history[open]').count(), 0)
      assert.equal(await page.locator('.history-list .rating-entry').count(), 0)
      assert.equal(await page.getByText('番外編履歴').isVisible(), false)
      await toggleHistory.click()
      await history.getByText('番外編履歴', { exact: true }).waitFor()
      assert.equal(await history.locator('.rating-entry').count(), 5)
      assert.match(await history.innerText(), /自己評価/)
      assert.match(await history.innerText(), /講師評価/)
      assert.equal(await history.locator('time[datetime]').count(), 5)
      assert.equal(await history.locator('img').count(), 0)
      assert.equal(await history.getByRole('button', { name: /以前の評価/ }).count(), 0)
      assert.equal(await history.getByText('過去', { exact: true }).count(), 0)
      assert.equal(await history.getByText('4件目', { exact: true }).count(), 0)
      assert.equal(tables.ratings.filter(r => r.pair_id === team.id && r.skill === tables.skills[88].id).length, 7)
      await history.locator('.full-comment summary').click()
      assert.equal(await history.locator('.full-comment p').innerText(), '長文'.repeat(150))
      assert.equal(await history.getByText('番外編履歴', { exact: true }).count(), 1)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await toggleHistory.click()
      assert.equal(await history.locator('.history-list').isVisible(), false)
    }
    for (let i = 0; i < 6; i++) {
      tables.ratings.unshift({
        id: randomUUID(),
        skill: tables.skills[88].id,
        score: 2,
        pair_id: team.id,
        author: i === 5 ? team.student : team.coach,
        body: ['4件目', '過去', '長文'.repeat(150), '3件目', '', '自己評価のみ<img>'][i],
        created_at: new Date(Date.UTC(2026, 1, 1, 0, 0, tables.ratings.length)).toISOString(),
      })
    }
    await remote(89, 89, 3, '番外編履歴')
    await toggleHistory.filter({ hasText: '評価履歴（直近5件）' }).waitFor({ state: 'attached' })
    await checkHistory()
    assert.doesNotMatch(await page.innerText('#screen'), /GROWTH/)
    await tab('HOME')
    const feedback = page.locator('article').filter({ hasText: 'COACH FEEDBACK' })
    assert.equal(await feedback.locator('.rating-entry').count(), 3)
    assert.deepEqual(await feedback.locator('p').allTextContents(), ['番外編履歴', '3件目'])
    assert.doesNotMatch(await page.innerText('#screen'), /GROWTH|自己評価のみ|4件目/)
    assert.equal(await page.locator('.radar text').count(), 8)
    assert.match(await page.innerText('.totals'), /60 \/ 60/)
    await page.waitForFunction(() => document.querySelector('.dial-number').textContent === '100%')
    await checkDial(page)
    assert.match(await page.innerText('.totals'), /1 \/ 29/)
    await remote(1, 1, 1)
    await page.waitForFunction(() => document.querySelectorAll('.radar text').length === 5)
    assert.match(await feedback.innerText(), /番外編履歴/)
    await tab('SKILLS')
    await rateCount(5)
    if (coach) {
      assert.equal(await page.locator('.stage-preview').count(), 16)
      await page.locator('.stage-preview[data-stage="EX.05"] > summary').click()
      assert.equal(await page.locator('.stage-preview[data-stage="EX.05"] [data-act=rate]').count(), 0)
      assert.equal(await page.locator('.skill-history').count(), 89)
    } else await page.getByText('ロック中の評価履歴（閲覧のみ）', { exact: true }).click()
    await page.locator('summary[aria-label="SHOW FINALEの評価履歴"]').click()
    await page.getByText('番外編履歴', { exact: true }).waitFor()
    assert.equal(await page.locator('[data-act=rate]').count(), 5)
    if (coach) {
      await act('skill')
      assert.equal(await page.inputValue('[name=level]'), '1')
      assert.equal(await page.locator('[name=parent] option').count(), 6)
      await page.click('#editor [data-act=cancel]')
      await tab('MISSION')
      await act('new')
      assert.equal(await page.locator('[name=targets]').count(), 5)
      await page.getByText('BPMの理解').waitFor()
      await page.click('#editor [data-act=cancel]')
    }
    await tab('SKILLS')
    await remote(1, 1, 3)
    await checkHistory()
    await rateCount(89)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await tab('MISSION')
    assert.equal(await page.locator('[data-act=new]').count(), coach ? 1 : 0)
    if (coach) {
      await act('new')
      await page.fill('[name=name]', 'Test')
      await page.fill('textarea', 'practice')
      assert.equal(await page.locator('[name=targets]').count(), 89)
      assert.ok(
        await page.evaluate(
          () =>
            document.querySelector('#editor').scrollWidth <= document.querySelector('#editor').clientWidth,
        ),
      )
      await page.getByLabel('BPM合わせ').check()
      await page.getByLabel('EQミックス').check()
      await save()
      assert.deepEqual(assigned.targets, [tables.skills[7].id, tables.skills[13].id])
      await act('review')
      await page.fill('textarea', 'good')
      await page.selectOption('[name=passed]', 'yes')
      await save()
      assert.equal(tables.reviews[0].passed, true)
      await act('demo')
    } else await act('submit')
    await page.fill('[name=title]', 'track')
    await page.setInputFiles('input[type=file]', {
      name: 'test.wav',
      mimeType: 'audio/wav',
      buffer: wav,
    })
    await save()
    assert.ok(uploaded)
    assert.equal(tables.audio[0].kind, coach ? 'demo' : 'submission')
    assert.ok(Math.max(...tables.audio[0].peaks) > 0.6)
    await tab('AUDIO LAB')
    await act('play')
    await page.waitForFunction(() => document.querySelector('audio')?.duration === 1)
    await page.locator('canvas').click({ position: { x: 50, y: 20 } })
    await act('comment')
    await page.fill('textarea', '<img src=x>')
    await save()
    await page.getByText('<img src=x>', { exact: true }).waitFor()
    assert.ok(tables.comments[0].at_ms > 0)
    await act('reply')
    await page.fill('textarea', 'answer')
    await save()
    assert.equal(tables.comments[1].reply_to, tables.comments[0].id)
    await act('edit')
    await page.fill('textarea', '修正後')
    await save()
    assert.equal(tables.comments[0].body, '修正後')
    await act('seek')
    page.once('dialog', (dialog) => dialog.accept())
    await act('remove')
    await page.waitForFunction(() => document.querySelectorAll('.note').length === 1)
    assert.equal(tables.comments.length, 1)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await act('close')
    await act('upload')
    const kindPicker=page.locator('#editor .kind-options')
    assert.equal(await kindPicker.getByRole('radio').count(),4)
    assert.equal(await page.locator('#editor select[name=kind]').count(),0)
    const submissionChoice=kindPicker.getByRole('radio',{name:'課題提出'})
    if(coach) assert.ok(await submissionChoice.isDisabled())
    else {
      await submissionChoice.check()
      assert.equal(await page.locator('#editor select[name=mission]').inputValue(),task)
      assert.equal(await page.locator('#editor select[name=mission]').getAttribute('required'),'')
    }
    await kindPicker.getByRole('radio',{name:'上手くいったMIX'}).check()
    await page.fill('[name=title]','photo')
    await page.setInputFiles('#editor input[type=file]',{name:'image.png',mimeType:'image/png',buffer:png})
    await save()
    assert.ok(imageUploaded)
    const photo=tables.audio.find(a=>a.title==='photo')
    assert.equal(photo.image_mime,'image/png')
    assert.equal(photo.duration,0)
    assert.equal(photo.kind,'free')
    await page.locator('[data-act=play][data-id="'+photo.id+'"]').click()
    await page.locator('.image-preview img:visible').waitFor()
    assert.equal(await page.locator('#player audio').count(),0)
    await act('comment')
    await page.fill('#editor textarea','画像コメント')
    await save()
    assert.equal(tables.comments.at(-1).at_ms,0)
    await act('close')
    assert.deepEqual(errors, [])
    await page.click('#logout')
    await page.waitForSelector('form')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  })
}
