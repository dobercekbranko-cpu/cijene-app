// Runs in the background of a browser that allows it (Chrome with the app on the home screen):
// asks for the prices of the followed products and shows a notification when one got cheaper.
// The app writes what to ask into a cache of its own; nothing about the person leaves the device
// except the same question the app itself asks. Loaded by the service worker (vite.config.ts).
;(() => {
  const BOX = 'cijene-javljanje'
  const PLAN = '/javljanje/plan'
  const TAG = 'cijene-pojeftinjenja'
  const CENT = 0.005

  function isNews(now, seen, target) {
    if (now == null || seen == null) return false
    if (target != null) return now <= target + CENT && seen > target + CENT
    return now < seen - CENT
  }
  const eur = (n) => `${n.toFixed(2).replace('.', ',')} €`

  async function check() {
    const hour = new Date().getHours()
    if (hour < 8 || hour >= 21) return
    const box = await caches.open(BOX)
    const saved = await box.match(PLAN)
    if (!saved) return
    const plan = await saved.json()
    if (!plan.items.length) return
    const answer = await fetch(plan.url, { headers: { Accept: 'application/json' } })
    if (!answer.ok) return
    const { products } = await answer.json()
    const now = new Map(products.map((p) => [p.asked ?? p.key, p]))
    const news = plan.items.filter((i) => isNews(now.get(i.key)?.min_price, i.seen, i.target))
    // The plan may have changed while the prices were on their way.
    const latest = await (await box.match(PLAN))?.json()
    if (!latest || latest.url !== plan.url) return
    for (const i of latest.items) i.seen = now.get(i.key)?.min_price ?? i.seen
    await box.put(PLAN, new Response(JSON.stringify({ ...latest, checkedAt: new Date().toISOString() })))
    if (!news.length) return
    const was = new Map(plan.items.map((i) => [i.key, i.seen]))
    const line = (i) => {
      const p = now.get(i.key)
      return `${eur(p.min_price)}, prije ${eur(was.get(i.key))}${p.store ? ` (${p.store.chain_name})` : ''}`
    }
    await self.registration.showNotification(news.length === 1 ? `Pojeftinilo: ${news[0].name}` : `Pojeftinili su praćeni proizvodi (${news.length})`, {
      body: news.length === 1 ? line(news[0]) : news.slice(0, 5).map((i) => `${i.name}: ${line(i)}`).join('\n'),
      icon: 'icons/icon-192.png',
      tag: TAG,
      renotify: true,
    })
  }

  self.addEventListener('periodicsync', (e) => {
    if (e.tag === TAG) e.waitUntil(check().catch(() => {}))
  })
  self.addEventListener('notificationclick', (e) => {
    e.notification.close()
    const page = new URL('./#/pracenje', self.registration.scope).href
    e.waitUntil(
      self.clients.matchAll({ type: 'window' }).then(async (all) => {
        if (!all.length) return self.clients.openWindow(page)
        await all[0].navigate(page).catch(() => {})
        return all[0].focus()
      }),
    )
  })
  self.priceAlerts = { isNews, check }
})()
