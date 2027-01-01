// A headless Chromium window can still clip the desktop cursor on Windows.
// Replace the native methods before any game code runs, including on reload.
export async function newTestPage(browser, options) {
  const page = await browser.newPage(options)
  await page.context().addInitScript(() => {
    let target = null
    function setTarget(next) {
      if (next === target) return
      target = next
      document.dispatchEvent(new Event('pointerlockchange'))
    }
    window.pointerLockRequests = 0
    Object.defineProperty(Element.prototype, 'requestPointerLock', {
      value: async () => { window.pointerLockRequests++ }, configurable: false, writable: false
    })
    Object.defineProperties(Document.prototype, {
      exitPointerLock: {value: () => setTarget(null), configurable: false, writable: false},
      pointerLockElement: {get: () => target, configurable: false}
    })
    // Tests can exercise the relative-motion branch without grabbing the mouse.
    window.simulateCanvasLock = () => setTarget(document.getElementById('view'))
  })
  return page
}
