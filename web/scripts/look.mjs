// Opens every screen in a phone-sized browser, saves a picture and lists what axe finds.
//   node look.mjs http://localhost:4173/ out        (run by .github/workflows/screens.yml)
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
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
  await look('12-pracenje')
  await go('/moje-trgovine')
  await look('13-moje-trgovine')
  await go('/kartice')
  await look('14-kartice')
  await go('/potrosnja')
  await look('15-potrosnja')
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
