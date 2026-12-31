// Opens every screen in a phone-sized browser, saves a picture and lists what axe finds.
//   node look.mjs http://localhost:4173/ out        (run by .github/workflows/screens.yml)
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { takeReceipt } from './receipt-picture.mjs'
import axe from '@axe-core/playwright'

const [base, out] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
let problems = 0

async function run(width, prefix) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'hr-HR', reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    problems++
    console.log(`::error::${prefix}: ${e.message}`)
  })
  const look = async (name, full = true) => {
    // What a screen reader says on this screen, in its order; read by a person.
    if (process.env.WORDS_IN_LOG && prefix === 'telefon') {
      await page.getByText('Učitavam…').first().waitFor({ state: 'detached', timeout: 8000 }).catch(() => {})
      const open = page.locator('dialog[open]')
      const words = await ((await open.count()) ? open.first() : page.locator('body')).ariaSnapshot()
      console.log(words.split('\n').map((l) => `words ${name} ${l}`).join('\n'))
    }
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${out}/${prefix}-${name}.png`, fullPage: full })
    if (process.env.PICTURES_IN_LOG) {
      const small = await page.screenshot({ type: 'jpeg', quality: 55, scale: 'css', fullPage: full })
      console.log(`picture ${prefix}-${name} ` + small.toString('base64'))
    }
    const wide = await page.evaluate((w) => document.documentElement.scrollWidth - w, width)
    if (wide > 1) {
      problems++
      const who = await page.evaluate(() => [...document.querySelectorAll('main *, header *, nav *')].filter((e) => e.getBoundingClientRect().right > screen.width + 1 && !e.closest('.shelf, .overflow-x-auto')).slice(0, 5).map((e) => e.outerHTML.slice(0, 140)))
      console.log(who.join('\n'))
      console.log(`::error::${prefix}-${name}: ${wide} px wider than the screen`)
    }
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button, select, input:not([type=radio]):not([type=checkbox]), nav a')]
        .filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 43)
        .map((e) => `${e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 40)} (${Math.round(e.getBoundingClientRect().height)} px)`),
    )
    if (small.length) console.log(`${prefix}-${name}: small to tap: ${small.join('; ')}`)
    const found = (await new axe({ page }).analyze()).violations
    for (const v of found) {
      problems++
      console.log(`::error::${prefix}-${name}: ${v.id} (${v.impact}): ${v.help}`)
      for (const n of v.nodes.slice(0, 4)) console.log(`   ${n.target}  ${n.failureSummary?.split('\n').slice(1, 3).join(' ')}`)
    }
    if (!found.length) console.log(`${prefix}-${name}: ok`)
  }
  const go = async (path) => {
    await page.goto(base + '#' + path)
    await page.waitForLoadState('networkidle').catch(() => {})
  }

  await go('/')
  await page.getByRole('heading', { name: 'Na akciji u blizini' }).waitFor()
  await look('1-pocetna')
  await page.getByRole('searchbox').fill('mlijeko')
  await page.getByRole('button', { name: /^Dodaj u košaricu/ }).first().waitFor()
  await look('2-trazi')
  await page.getByRole('button', { name: /^Dodaj u košaricu/ }).first().click()
  await page.waitForTimeout(300)
  if (await page.getByRole('dialog').isVisible().catch(() => false)) {
    await look('3-slicno', false)
    await page.getByRole('button', { name: /Bilo koji sličan/ }).click()
  }
  await go('/akcije')
  await page.getByRole('heading', { name: /na akciji/ }).waitFor()
  await look('4-akcije')
  for (const b of (await page.getByRole('button', { name: /^Dodaj u košaricu/ }).all()).slice(0, 2)) {
    await b.click()
    const exact = page.getByRole('button', { name: /Samo ovaj proizvod/ })
    if (await exact.isVisible().catch(() => false)) await exact.click()
  }
  await go('/proizvod/p:101')
  await page.getByRole('heading', { name: /^Cijene u/ }).waitFor()
  await page.waitForTimeout(800)
  await look('5-proizvod')
  await go('/kosarica')
  await page.getByRole('heading', { name: /kom\.$/ }).waitFor()
  await page.waitForTimeout(1200)
  await look('6-kosarica')
  await go('/karta')
  await page.waitForTimeout(3500)
  await look('7-karta')
  await go('/ja')
  await look('8-podaci')
  await page.getByRole('button', { name: /^Lokacija/ }).click()
  await look('9-lokacija', false)
  await page.keyboard.press('Escape')
  await go('/odjel/mlijeko')
  await look('10-odjel')
  await go('/proizvod/p:101')
  await page.getByRole('button', { name: /Prati/ }).first().click().catch(() => console.log('no follow button'))
  await page.getByRole('button', { name: /Najbli/ }).first().click().catch(() => console.log('no closest shop button'))
  await look('11-najblizi')
  await go('/pracenje')
  await page.getByRole('button', { name: /^Željena cijena/ }).first().waitFor()
  await look('12-pracenje')
  await page.getByRole('button', { name: /^Željena cijena/ }).first().click()
  await look('12a-zeljena-cijena')
  await go('/letci')
  await page.getByRole('heading', { name: 'Kaufland' }).waitFor()
  await look('12b-letci')
  await go('/letci/kaufland/0')
  await page.getByRole('img', { name: /stranica 1/ }).waitFor()
  await look('12e-letak')
  await go('/uskoro')
  await page.getByText('Primjer bez proizvoda').waitFor()
  await look('12g-uskoro')
  await go('/inflacija')
  await page.getByRole('heading', { name: 'Obala i turistička sezona' }).waitFor()
  await look('12h-kroz-godine')
  await go('/razlike')
  await page.getByRole('heading', { name: 'Najveće razlike' }).waitFor()
  await look('12f-razlike')
  await go('/kretanje-cijena')
  await page.getByRole('heading', { name: 'Po lancima' }).waitFor()
  await look('12d-kretanje-cijena')
  // As if the followed product had cost more when it was last seen.
  await page.evaluate(
    () =>
      new Promise((done) => {
        const open = indexedDB.open('cijene')
        open.onsuccess = () => {
          const t = open.result.transaction('settings', 'readwrite').objectStore('settings')
          t.getAll().onsuccess = (e) => {
            for (const s of e.target.result) t.put({ ...s, followed: s.followed?.map((f) => ({ ...f, seen: 99 })) })
            t.transaction.oncomplete = () => (open.result.close(), done())
          }
        }
      }),
  )
  await page.goto('about:blank')
  await go('/')
  await page.getByRole('heading', { name: 'Pojeftinilo je što pratite' }).waitFor()
  await look('12c-pojeftinilo')
  await go('/moje-trgovine')
  await look('13-moje-trgovine')
  await go('/kartice')
  await look('14-kartice')
  await go('/potrosnja')
  await look('15-potrosnja')
  // A drawn receipt, askew and in shadow, read by the app itself in this browser.
  await page.getByRole('link', { name: 'Slikaj račun' }).click()
  const read = page.getByText('Provjerite podatke')
  for (const code of [true, false]) {
    if (code === false) await page.getByRole('button', { name: 'Drugi račun' }).click()
    else await look('15a-racun')
    const started = Date.now()
    await page.getByLabel('Odaberi sliku').setInputFiles({ name: 'racun.jpg', mimeType: 'image/jpeg', buffer: await takeReceipt(page, code) })
    await read.waitFor({ timeout: 60000 })
    const got = [await page.getByLabel('Lanac').inputValue(), await page.getByLabel('Iznos u eurima').inputValue(), await page.getByLabel('Datum').inputValue(), await page.getByRole('heading', { name: /s računa$/ }).textContent()].join(' | ')
    const day = new Date().toISOString().slice(0, 10)
    console.log(`${prefix} receipt ${code ? 'with' : 'without'} the code: ${got} (${Date.now() - started} ms)`)
    if (got !== `konzum | 10,35 | ${day} | 4 stavke s računa` || (await page.getByText('Zbroj stavki ne odgovara').count())) {
      problems++
      console.log(`::error::${prefix}: the receipt was not read right`)
    }
  }
  await page.getByRole('button', { name: /^Usporedi s cjenikom/ }).click()
  await page.getByText(/^Prepoznato \d od 4/).waitFor()
  console.log(`${prefix} ${await page.getByText(/^Prepoznato \d od 4/).textContent()}`)
  await page.getByRole('button', { name: 'Dodaj u potrošnju' }).click()
  await look('15b-racun-procitan')
  await go('/u-trgovini')
  await look('16-u-trgovini')
  await go('/recepti')
  await look('16a-recepti')
  await page.locator('main a[href*="/recepti/"]').first().click()
  await look('16b-recept')
  await go('/tjedni-plan')
  await look('16c-tjedni-plan')
  // The dark look, on the screens with the most on them.
  await go('/ja')
  await page.getByText('Tamno', { exact: true }).first().click()
  await look('17-tamno-podaci')
  await go('/')
  await page.getByRole('heading', { name: 'Na akciji u blizini' }).waitFor()
  await look('18-tamno-pocetna')
  await go('/proizvod/p:101')
  await page.getByRole('heading', { name: /^Cijene u/ }).waitFor()
  await look('19-tamno-proizvod')
  await go('/kosarica')
  await page.waitForTimeout(1200)
  await look('20-tamno-kosarica')
  await context.close()
}

await run(390, 'telefon')
await run(320, 'uski')
await browser.close()
console.log(`${problems} problems`)
process.exit(problems ? 1 : 0)
