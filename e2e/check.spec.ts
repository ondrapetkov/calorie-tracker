import type { Page } from '@playwright/test'
import { expect, logFood, sheet, test } from './helpers'

/** Open Food Facts answers for the test barcodes (the helper blocks every other request to it). */
const PRODUCTS: Record<string, object> = {
  '5055534300001': {
    product_name: 'Protein Bar Chocolate',
    brands: 'Myprotein',
    quantity: '60 g',
    nutriments: { 'energy-kcal_100g': 373, proteins_100g: 35, carbohydrates_100g: 30, fat_100g: 14 },
  },
  '8590000000002': {
    product_name: 'Tyčinka ořechová',
    brands: 'Nutrend',
    nutriments: { 'energy-kcal_100g': 480, proteins_100g: 25, carbohydrates_100g: 40, fat_100g: 22 },
  },
}

async function serveProducts(page: Page) {
  await page.route(/openfoodfacts\.org\/api\/v2\/product\/(\d+)/, (route) => {
    const code = route.request().url().match(/product\/(\d+)/)![1]
    const product = PRODUCTS[code]
    return route.fulfill({
      json: product ? { status: 1, product: { code, ...product } } : { status: 0 },
      status: product ? 200 : 404,
    })
  })
}

async function typeBarcode(page: Page, code: string) {
  const check = sheet(page, 'Check')
  await check.getByPlaceholder('Or type the barcode digits').fill(code)
  await check.getByRole('button', { name: 'Look up' }).click()
}

test('checks scanned products one after another', async ({ page }) => {
  await serveProducts(page)
  await page.getByRole('button', { name: 'Check foods' }).click()
  const check = sheet(page, 'Check')

  await typeBarcode(page, '5055534300001')
  const bar = check.getByRole('region', { name: 'Protein Bar Chocolate' })
  await expect(bar.getByLabel('Weight')).toHaveValue('60')
  await expect(bar).toContainText('package weight')
  await expect(bar).toContainText('224')
  await expect(bar).toContainText('9.4 g protein / 100 kcal')

  await bar.getByLabel('Weight').fill('120')
  await expect(bar).toContainText('448')

  // A product without a package weight: values per 100 g until a weight is typed.
  await typeBarcode(page, '8590000000002')
  const nut = check.getByRole('region', { name: 'Tyčinka ořechová' })
  await expect(nut).toContainText('no package weight')
  await expect(nut).toContainText('Per 100 g: 480 kcal')
  await nut.getByLabel('Weight').fill('50')
  await expect(nut).toContainText('240')

  // Unknown barcode
  await typeBarcode(page, '8590000000099')
  await expect(check).toContainText('Not in Open Food Facts')

  await expect(check.getByRole('heading', { name: 'Scanned (3)' })).toBeVisible()
  await check.getByRole('button', { name: 'Remove 8590000000099' }).click()
  await expect(check.getByRole('heading', { name: 'Scanned (2)' })).toBeVisible()

  // Kept until cleared: close and reopen.
  await check.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Check foods' }).click()
  await expect(sheet(page, 'Check').getByRole('heading', { name: 'Scanned (2)' })).toBeVisible()
  await sheet(page, 'Check').getByRole('button', { name: 'Clear all' }).click()
  await expect(sheet(page, 'Check')).toContainText('Scan a product')
})

test('shows what a product leaves of today, and adds it to the diary', async ({ page }) => {
  await serveProducts(page)
  // Targets: profile and weight.
  await page.getByRole('button', { name: /Set up targets/ }).click()
  await page.getByLabel('Date of birth').fill('1990-05-01')
  await page.getByLabel('Height (cm)').fill('180')
  await page.getByLabel('Weight now (kg)').fill('80')
  await page.getByRole('button', { name: 'Save targets' }).click()
  await expect(page.getByRole('button', { name: 'Save targets' })).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: 'Diary' }).click()
  await logFood(page, 'kureci prsa', 'Kuřecí prsa bez kůže, syrová', 100)

  await page.getByRole('button', { name: 'Check foods' }).click()
  await typeBarcode(page, '5055534300001')
  const bar = sheet(page, 'Check').getByRole('region', { name: 'Protein Bar Chocolate' })
  await expect(bar).toContainText(/After this: [\d,]+ kcal left/)
  await expect(bar).toContainText(/g protein to go/)

  await bar.getByRole('button', { name: 'Add to diary' }).click()
  await page.getByRole('dialog', { name: 'Add to which meal?' }).getByRole('button', { name: 'Snacks' }).click()
  await expect(bar).toContainText('Added to Snacks')
  await sheet(page, 'Check').getByRole('button', { name: 'Close' }).click()
  const snack = page.locator('.rounded-xl').filter({ has: page.getByRole('heading', { name: 'Snacks', exact: true }) })
  await expect(snack.getByRole('button', { name: /Protein Bar Chocolate/ })).toContainText('60 g')
})

test('a product added from Check is not counted twice', async ({ page }) => {
  await serveProducts(page)
  await page.getByRole('button', { name: /Set up targets/ }).click()
  await page.getByLabel('Date of birth').fill('1990-05-01')
  await page.getByLabel('Height (cm)').fill('180')
  await page.getByLabel('Weight now (kg)').fill('80')
  await page.getByRole('button', { name: 'Save targets' }).click()
  await expect(page.getByRole('button', { name: 'Save targets' })).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: 'Diary' }).click()

  await page.getByRole('button', { name: 'Check foods' }).click()
  await typeBarcode(page, '5055534300001')
  const bar = sheet(page, 'Check').getByRole('region', { name: 'Protein Bar Chocolate' })
  const line = bar.getByText(/kcal left/)
  const before = (await line.textContent())!.match(/([\d,]+) kcal left/)![1]

  await bar.getByRole('button', { name: 'Add to diary' }).click()
  await page.getByRole('dialog', { name: 'Add to which meal?' }).getByRole('button', { name: 'Snacks' }).click()
  await expect(bar).toContainText('Added to Snacks')
  await expect(bar).toContainText(`Left now: ${before} kcal left`)

  // The weight note follows an edit.
  await bar.getByLabel('Weight').fill('70')
  await expect(bar).not.toContainText('package weight')
})

test('closing Check stops the camera, even with a second start while the first was pending', async ({ page }) => {
  // A fake camera that answers slowly and counts the streams it hands out and the ones stopped.
  await page.addInitScript(() => {
    const w = window as unknown as { __streams: { live: number; made: number } }
    w.__streams = { live: 0, made: 0 }
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () =>
          new Promise((resolve) =>
            setTimeout(() => {
              const canvas = document.createElement('canvas')
              canvas.width = 64
              canvas.height = 48
              canvas.getContext('2d')!.fillRect(0, 0, 64, 48)
              const stream = canvas.captureStream(5)
              w.__streams.made++
              w.__streams.live++
              for (const t of stream.getTracks()) {
                const stop = t.stop.bind(t)
                t.stop = () => {
                  if (t.readyState !== 'ended') w.__streams.live--
                  stop()
                }
              }
              resolve(stream)
            }, 600),
          ),
      },
    })
  })
  await page.reload()
  await page.getByRole('button', { name: 'Check foods' }).click()
  // The camera starts by itself; tap Start again while it is still waiting.
  await sheet(page, 'Check').getByRole('button', { name: 'Start camera' }).click()
  await expect(sheet(page, 'Check').getByRole('button', { name: 'Stop camera' })).toBeVisible()
  await sheet(page, 'Check').getByRole('button', { name: 'Close' }).click()
  await page.waitForTimeout(1000)
  expect(await page.evaluate(() => (window as unknown as { __streams: { live: number } }).__streams.live)).toBe(0)
})
