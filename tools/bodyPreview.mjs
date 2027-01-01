import { chromium } from 'playwright-core'
import { newTestPage } from './testPage.mjs'
import { createServer } from 'vite'
const server = await createServer({
  configFile: false, server: { host: '127.0.0.1', port: 5196, strictPort: true },
  cacheDir: 'node_modules/.body-vite', optimizeDeps: { entries:['tools/bodyPreview.html'] },
})
await server.listen()
try {
  const browser = await chromium.launch({ channel:'msedge', headless:true,
    args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] })
  try {
    const page = await newTestPage(browser,{viewport:{width:960,height:720}})
    page.on('pageerror', e => console.error(e.stack))
    page.on('console', msg => console.log(msg.text().slice(0,500)))
    await page.goto('http://127.0.0.1:5196/tools/bodyPreview.html')
    await page.waitForFunction(()=>window.ready, null, { timeout:40000 })
    for (const mode of ['wide','feet','grab','grabwide','gearwide','geargrab','gearswim','gearfeet','fish','seat']) {
      await page.evaluate(m => window.draw(m), mode)
      await page.waitForTimeout(220)
      const casters = await page.evaluate(()=>[...window.shadowParts])
      if (!casters.includes('Sailor / head')) throw new Error('Missing head shadow in ' + mode)
      await page.screenshot({path:'node_modules/.body-work/' + mode + '.png'})
    }
  } finally { await browser.close() }
} finally { await server.close() }
