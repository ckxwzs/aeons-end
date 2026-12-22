import { expect, test, type Page } from '@playwright/test'
import { ALL_MARKET_CARDS, MAGES, NEMESES } from '../../aeons-end-engine/src/data'
import { VISIBLE_MAGES, VISIBLE_NEMESES } from '../src/game/content-visibility'
import { displayMageName } from '../src/game/display-name'
import { UPCOMING_CONTENT } from '../src/game/upcoming-content'
import {
  ROADMAP_BOXES,
  ROADMAP_SEASONS,
  ROADMAP_TOTALS,
  roadmapBoxStats,
} from '../src/game/content-roadmap'

const REPORT_COUNTS = {
  mage: 82,
  nemesis: 59,
  expansion: 23,
  total: 164,
} as const

function entriesByType(type: 'mage' | 'nemesis' | 'expansion') {
  return UPCOMING_CONTENT.filter(entry => entry.type === type)
}

test('upcoming content data matches the gap report and is not in engine selection tables', () => {
  expect(entriesByType('mage')).toHaveLength(REPORT_COUNTS.mage)
  expect(entriesByType('nemesis')).toHaveLength(REPORT_COUNTS.nemesis)
  expect(entriesByType('expansion')).toHaveLength(REPORT_COUNTS.expansion)
  expect(UPCOMING_CONTENT).toHaveLength(REPORT_COUNTS.total)
  expect(new Set(UPCOMING_CONTENT.map(entry => `${entry.type}:${entry.englishName}`)).size).toBe(REPORT_COUNTS.total)

  for (const entry of UPCOMING_CONTENT) {
    expect(entry.englishName.trim()).not.toBe('')
    expect(entry.expansion.trim()).not.toBe('')
    expect(entry.status).toBe('coming-soon')
    if (entry.type !== 'expansion') expect(entry.chineseName).toBeUndefined()
  }

  const expansionsWithChineseName = entriesByType('expansion').filter(entry => entry.chineseName)
  expect(expansionsWithChineseName).toHaveLength(16)
  expect(UPCOMING_CONTENT.find(entry => entry.type === 'expansion' && entry.englishName === 'The Depths')).toBeUndefined()
  expect(UPCOMING_CONTENT.find(entry => entry.type === 'expansion' && entry.englishName === 'The Nameless')).toBeUndefined()
  expect(UPCOMING_CONTENT.find(entry => entry.type === 'expansion' && entry.englishName === 'Legacy of Gravehold')?.chineseName).toBe('墓都的遗产')
  expect(UPCOMING_CONTENT.find(entry => entry.type === 'expansion' && entry.englishName === 'The Caverns')?.chineseName).toBeUndefined()
  for (const name of ['Nym', 'Reeve', "Z'hana", 'Malastar']) {
    expect(entriesByType('mage').some(entry => entry.englishName === name)).toBe(false)
  }
  for (const name of ['Carapace Queen', 'Horde-Crone', 'Blight Lord', 'Wayward One']) {
    expect(entriesByType('nemesis').some(entry => entry.englishName === name)).toBe(false)
  }

  expect(Object.keys(MAGES)).toHaveLength(22)
  expect(Object.keys(NEMESES)).toHaveLength(12)
  expect(Object.keys(ALL_MARKET_CARDS)).toHaveLength(79)
})

test('content roadmap maps the full Wiki roster to implemented catalogues', () => {
  expect(ROADMAP_SEASONS.map(season => season.id)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', 'digital'])
  expect(ROADMAP_TOTALS).toEqual({ seasons: 9, boxes: 27, mages: 94, nemeses: 66, availableMages: 12, availableNemeses: 7 })
  for (const box of ROADMAP_BOXES) {
    for (const mage of box.mages) if (mage.mageId) expect(MAGES[mage.mageId]).toBeTruthy()
    for (const nemesis of box.nemeses) if (nemesis.nemesisId) expect(NEMESES[nemesis.nemesisId]).toBeTruthy()
  }
  const roadmapComingMages = ROADMAP_BOXES.flatMap(box => box.mages).filter(mage => !mage.mageId).map(mage => mage.name).sort()
  const roadmapComingNemeses = ROADMAP_BOXES.flatMap(box => box.nemeses).filter(nemesis => !nemesis.nemesisId).map(nemesis => nemesis.name).sort()
  expect(roadmapComingMages).toEqual(entriesByType('mage').map(entry => entry.englishName).sort())
  expect(roadmapComingNemeses).toEqual(entriesByType('nemesis').map(entry => entry.englishName).sort())
  expect(roadmapBoxStats(ROADMAP_BOXES.find(box => box.id === 'aeons_end')!)).toMatchObject({
    totalMages: 8, availableMages: 8, totalNemeses: 4, availableNemeses: 4, status: 'available',
  })
  expect(roadmapBoxStats(ROADMAP_BOXES.find(box => box.id === 'the_depths')!).status).toBe('available')
  expect(roadmapBoxStats(ROADMAP_BOXES.find(box => box.id === 'the_nameless')!).status).toBe('available')
  expect(ROADMAP_SEASONS.some(season => season.id === '9')).toBe(false)
  expect(ROADMAP_BOXES.some(box => ['beyond_the_breach', 'the_surface', 'the_returned'].includes(box.id))).toBe(false)
  expect(UPCOMING_CONTENT.some(entry => ['Wayward Reflection', 'Rampaging Vin'].includes(entry.englishName))).toBe(false)
})

test('main menu entry opens the season-grouped Coming Soon overview with wiki counts and closes', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=en')
  await expect(page.locator('.main-menu__eyebrow')).toHaveText('THE VOID')
  await expect(page.locator('body')).not.toContainText('Beyond the Breach')

  const trigger = page.locator('[data-upcoming-open]')
  await expect(trigger).toBeVisible()
  await expect(trigger).toContainText('Coming Soon')
  await trigger.click()

  const dialog = page.locator('dialog[data-upcoming-dialog]')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Coming Soon', exact: true })).toBeVisible()
  await expect(dialog.locator('.upcoming-content-dialog__subtitle')).toContainText('Boxes, Mages and Nemeses')
  await expect(dialog.locator('.upcoming-content-dialog__subtitle')).not.toContainText('Season 9')
  await expect(dialog).not.toContainText('Beyond the Breach')
  await expect(dialog).not.toContainText('The Surface')
  await expect(dialog).not.toContainText('The Returned')
  await expect(dialog.locator('[data-upcoming-summary]')).toHaveText(
    '9 seasons · 27 boxes · Mages 94 (12 available) · Nemeses 66 (7 available)',
  )
  await expect(dialog.locator('[data-upcoming-season]')).toHaveCount(9)
  await expect(dialog.locator('[data-upcoming-box]')).toHaveCount(27)
  await expect(dialog.locator('[data-upcoming-season="9"]')).toHaveCount(0)
  await expect(dialog.locator('img')).toHaveCount(0)
  await expect(dialog.locator('.upcoming-content-item')).toHaveCount(160)

  const core = dialog.locator('[data-upcoming-box="aeons_end"]')
  await expect(core).toHaveAttribute('data-upcoming-status', 'available')
  await expect(core).toContainText('Aeon\'s End')
  await expect(core).toContainText('末日决战')
  await expect(core).toContainText('Standalone')
  await expect(core).toContainText('Available')
  await expect(core).toContainText('Mages 8/8')
  await expect(core).toContainText('Nemeses 4/4')
  await expect(core).toContainText('Supply sets 27')
  await expect(core.locator('[data-upcoming-type="mage"]')).toHaveCount(8)
  await expect(core.locator('[data-upcoming-type="nemesis"]')).toHaveCount(4)
  await expect(core.locator('[data-upcoming-available="true"]')).toHaveCount(12)
  await expect(core.locator('[data-upcoming-type="nemesis"][data-upcoming-available="false"]')).toHaveCount(0)
  await expect(core.locator('[data-upcoming-type="nemesis"]').filter({ hasText: 'Carapace Queen' })).toContainText('Available')

  const depths = dialog.locator('[data-upcoming-box="the_depths"]')
  await expect(depths).toHaveAttribute('data-upcoming-status', 'available')
  await expect(depths).toContainText('The Depths')
  await expect(depths).toContainText('地底深处')
  await expect(depths).toContainText('Expansion')
  await expect(depths).toContainText('Mages 3/3')
  await expect(depths).toContainText('Nemeses 1/1')
  await expect(depths).toContainText('Supply sets 8')
  await expect(depths.locator('[data-upcoming-type="mage"]')).toHaveCount(3)
  await expect(depths.locator('[data-upcoming-available="true"]')).toHaveCount(4)
  await expect(depths.locator('[data-upcoming-type="nemesis"][data-upcoming-available="false"]')).toHaveCount(0)

  const newAge = dialog.locator('[data-upcoming-box="the_new_age"]')
  await expect(newAge).toContainText('新纪元')
  await expect(newAge).toContainText('Treasures 28')
  await expect(newAge).toContainText('Upgraded basics 15')
  const newAgeNemeses = newAge.locator('[data-upcoming-type="nemesis"]')
  await expect(newAgeNemeses).toHaveCount(4)
  await expect(newAgeNemeses.filter({ hasText: 'Ageless Walker' })).toContainText('Coming Soon')

  const legacy = dialog.locator('[data-upcoming-box="legacy"]')
  await expect(legacy).toContainText('传承')
  await expect(legacy).toContainText('Blank Mages 4')
  await expect(legacy).toContainText('Nemeses 0/8')

  const buried = dialog.locator('[data-upcoming-box="buried_secrets"]')
  await expect(buried).toContainText('This box lists no Mages or Nemeses.')
  await expect(buried).toContainText('Supply sets 22')

  await expect(dialog.locator('[data-upcoming-box="the_surface"]')).toHaveCount(0)
  await expect(dialog.locator('[data-upcoming-box="beyond_the_breach"]')).toHaveCount(0)
  await expect(dialog.locator('[data-upcoming-box="the_returned"]')).toHaveCount(0)

  const promo = dialog.locator('[data-upcoming-box="promo"]')
  await expect(promo).toContainText('Promo')
  await expect(promo.locator('[data-upcoming-type="nemesis"]')).toHaveCount(2)

  await dialog.getByRole('button', { name: 'Close coming soon list', exact: true }).click()
  await expect(dialog).toBeHidden()

  await trigger.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

async function readPicker(page: Page, locale: 'en' | 'zh', kind: 'mage' | 'nemesis') {
  const copy = locale === 'en'
    ? kind === 'mage'
      ? { open: 'Choose First Mage', dialog: 'Choose Player 1 Mage', close: 'Close Mage picker', tabs: 'Mage Wave', card: '.mage-picker-card' }
      : { open: 'Choose Nemesis', dialog: 'Choose Nemesis', close: 'Close Nemesis picker', tabs: 'Nemesis Wave', card: '.nemesis-picker-card' }
    : kind === 'mage'
      ? { open: '选择玩家 1 的法师', dialog: '选择玩家 1 的法师', close: '关闭法师选择窗口', tabs: '法师波次', card: '.mage-picker-card' }
      : { open: '选择天罚', dialog: '选择天罚', close: '关闭天罚选择窗口', tabs: '天罚波次', card: '.nemesis-picker-card' }

  await page.getByRole('button', { name: copy.open, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: copy.dialog, exact: true })
  await expect(dialog).toBeVisible()
  const tabs = dialog.getByRole('tablist', { name: copy.tabs, exact: true }).getByRole('tab')
  const tabCount = await tabs.count()
  expect(tabCount).toBeGreaterThan(0)

  const labels: string[] = []
  for (let index = 0; index < tabCount; index += 1) {
    await tabs.nth(index).click()
    const cards = dialog.locator(copy.card)
    labels.push(...await cards.evaluateAll(elements =>
      elements.map(element => element.getAttribute('aria-label') ?? '')))
  }

  await dialog.getByRole('button', { name: copy.close, exact: true }).click()
  await expect(dialog).toHaveCount(0)
  return labels
}

for (const locale of ['en', 'zh'] as const) {
  test(`Setup ${locale} Mage and Nemesis pickers keep their original options and exclude placeholders`, async ({ page }) => {
    await page.addInitScript(() => { Math.random = () => 0 })
    await page.goto(`/?lang=${locale}`)

    const mageLabels = await readPicker(page, locale, 'mage')
    expect(mageLabels).toHaveLength(12)
    const nemesisLabels = await readPicker(page, locale, 'nemesis')
    expect(nemesisLabels).toHaveLength(7)

    if (locale === 'en') {
      const expectedMageLabels = VISIBLE_MAGES
        .map(mage => `Choose ${displayMageName(mage.type)} Mage`)
        .sort()
      const expectedNemesisLabels = VISIBLE_NEMESES
        .map(nemesis => `Choose ${nemesis.name ?? displayMageName(nemesis.type)} Nemesis`)
        .sort()
      expect([...mageLabels].sort()).toEqual(expectedMageLabels)
      expect([...nemesisLabels].sort()).toEqual(expectedNemesisLabels)
    }
  })
}

test('Coming Soon panel switches between English and Chinese', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=en')
  await page.getByRole('button', { name: 'Game settings', exact: true }).click()
  const settings = page.getByRole('region', { name: 'Game settings', exact: true })
  await expect(settings).toBeVisible()
  await settings.getByLabel('Language', { exact: true }).selectOption('zh')
  await page.getByRole('button', { name: '游戏设置', exact: true }).click()
  await expect(page.locator('.main-menu__eyebrow')).toHaveText('虚空')
  await expect(page.locator('body')).not.toContainText('穿越裂隙')

  const trigger = page.locator('[data-upcoming-open]')
  await expect(trigger).toContainText('敬请期待')
  await trigger.click()
  const dialog = page.locator('dialog[data-upcoming-dialog]')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: '敬请期待', exact: true })).toBeVisible()
  await expect(dialog.locator('.upcoming-content-dialog__subtitle')).toContainText('汇总各赛季及数字版')
  await expect(dialog.locator('.upcoming-content-dialog__subtitle')).not.toContainText('第 1 季至第 9 季')
  await expect(dialog).not.toContainText('裂隙之外')
  await expect(dialog).not.toContainText('穿越裂隙')
  await expect(dialog.locator('[data-upcoming-summary]')).toHaveText(
    '9 个赛季/分类 · 27 个盒/扩展 · 法师 94（已收录 12）· 天罚 66（已收录 7）',
  )
  await expect(dialog.locator('[data-upcoming-season="1"]')).toContainText('第 1 季')
  const depths = dialog.locator('[data-upcoming-box="the_depths"]')
  await expect(depths).toContainText('地底深处')
  await expect(depths).toContainText('扩展')
  await expect(depths).toContainText('法师 3/3')
  const core = dialog.locator('[data-upcoming-box="aeons_end"]')
  await expect(core).toContainText('独立盒')
  await expect(core).toContainText('已收录')
  await expect(dialog).not.toContainText('Coming Soon')

  await dialog.getByRole('button', { name: '关闭敬请期待列表', exact: true }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: '游戏设置', exact: true }).click()
  await page.getByRole('region', { name: '游戏设置', exact: true })
    .getByLabel('语言', { exact: true }).selectOption('en')
  await page.getByRole('button', { name: 'Game settings', exact: true }).click()

  await expect(trigger).toContainText('Coming Soon')
  await trigger.click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Coming soon', { exact: true }).first()).toBeVisible()
  await expect(dialog).not.toContainText('敬请期待')
})

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
  test.describe(`upcoming content mobile ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true })

    test('dialog fits the viewport, scrolls vertically, and does not overflow horizontally', async ({ page }) => {
      await page.goto('/?main-menu=1&lang=zh')

      const layout = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }))
      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth)

      const trigger = page.locator('[data-upcoming-open]')
      await expect(trigger).toBeVisible()
      await trigger.scrollIntoViewIfNeeded()
      await trigger.tap()

      const dialog = page.locator('dialog[data-upcoming-dialog]')
      await expect(dialog).toBeVisible()
      const metrics = await dialog.evaluate(element => {
        const body = element.querySelector<HTMLElement>('.upcoming-content-dialog__body')!
        const rect = element.getBoundingClientRect()
        return {
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          rectLeft: rect.left,
          rectRight: rect.right,
          rectTop: rect.top,
          rectBottom: rect.bottom,
          documentScrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: body.scrollWidth,
          bodyClientWidth: body.clientWidth,
          bodyScrollHeight: body.scrollHeight,
          bodyClientHeight: body.clientHeight,
          bodyOverflowY: getComputedStyle(body).overflowY,
        }
      })

      expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
      expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.bodyClientWidth + 1)
      expect(metrics.rectLeft).toBeGreaterThanOrEqual(-1)
      expect(metrics.rectRight).toBeLessThanOrEqual(metrics.viewportWidth + 1)
      expect(metrics.rectTop).toBeGreaterThanOrEqual(-1)
      expect(metrics.rectBottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
      expect(metrics.bodyScrollHeight).toBeGreaterThan(metrics.bodyClientHeight)
      expect(['auto', 'scroll']).toContain(metrics.bodyOverflowY)

      const body = dialog.locator('.upcoming-content-dialog__body')
      await body.evaluate(element => { element.scrollTop = element.scrollHeight })
      const dialogBox = await dialog.boundingBox()
      const lastItemBox = await dialog.locator('.upcoming-content-item').last().boundingBox()
      expect(dialogBox).not.toBeNull()
      expect(lastItemBox).not.toBeNull()
      expect(lastItemBox!.y).toBeGreaterThanOrEqual(dialogBox!.y - 1)
      expect(lastItemBox!.y + lastItemBox!.height).toBeLessThanOrEqual(dialogBox!.y + dialogBox!.height + 1)
    })
  })
}
