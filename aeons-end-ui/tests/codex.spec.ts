import { expect, test } from '@playwright/test'
import {
  ALL_MARKET_CARDS,
  ALL_NEMESIS_CARDS,
  INITIAL_CARDS,
  MAGES,
  NEMESES,
} from '../../aeons-end-engine/src/data'
import {
  CODEX_ALL_CARD_IDS,
  CODEX_BASIC_NEMESIS_BY_TIER,
  CODEX_CARD_GROUPS,
  CODEX_DEFAULT_NEMESES,
  CODEX_MAGES,
  CODEX_NEMESES,
  CODEX_NEMESIS_BY_TYPE,
  CODEX_TIERS,
  codexNemesisAliasTypes,
  collectCodexNemesisSpecialCardIds,
  resolveCodexNemesisType,
} from '../src/game/codex'
import { HIDDEN_CARD_IDS } from '../src/game/content-visibility'

test('codex data covers every released card exactly once', () => {
  expect(CODEX_MAGES).toHaveLength(12)
  expect(CODEX_NEMESES).toHaveLength(7)
  expect(CODEX_DEFAULT_NEMESES).toHaveLength(7)
  expect(CODEX_DEFAULT_NEMESES.some(entry => entry.type === 'crooked_mask_core')).toBe(true)
  expect(CODEX_DEFAULT_NEMESES.some(entry => entry.type === 'crooked_mask')).toBe(false)
  expect(CODEX_NEMESIS_BY_TYPE.crooked_mask_core).toBeTruthy()
  expect(CODEX_NEMESIS_BY_TYPE.crooked_mask).toBeUndefined()
  expect(resolveCodexNemesisType('crooked_mask_core')).toBe('crooked_mask_core')
  expect(codexNemesisAliasTypes('crooked_mask_core')).toEqual([])
  expect(CODEX_ALL_CARD_IDS).toHaveLength(162)
  expect(new Set(CODEX_ALL_CARD_IDS).size).toBe(162)

  const engineCards = [...new Set([
    ...Object.keys(INITIAL_CARDS),
    ...Object.keys(ALL_MARKET_CARDS),
    ...Object.keys(ALL_NEMESIS_CARDS),
  ])].sort()
  expect(HIDDEN_CARD_IDS.size).toBe(173)
  const expectedVisibleCardIds = engineCards.filter(cardId => !HIDDEN_CARD_IDS.has(cardId))
  expect(expectedVisibleCardIds).toHaveLength(162)
  expect([...CODEX_ALL_CARD_IDS].sort()).toEqual(expectedVisibleCardIds)
  expect(CODEX_ALL_CARD_IDS.some(cardId => HIDDEN_CARD_IDS.has(cardId))).toBe(false)

  const counts = Object.fromEntries(CODEX_CARD_GROUPS.map(group => [group.category, group.cardIds.length]))
  expect(counts).toEqual({
    gem: 9,
    relic: 10,
    spell: 23,
    basic: 2,
    upgrade: 0,
    trinket: 0,
    mage_unique: 12,
    nemesis: 106,
  })

  for (const nemesis of CODEX_NEMESES) {
    expect(CODEX_TIERS.flatMap(tier => nemesis.uniqueByTier[tier])).toHaveLength(9)
    expect(new Set(nemesis.cardIds).size).toBe(nemesis.cardIds.length)
  }
  const rageborne = CODEX_NEMESES.find(entry => entry.type === 'rageborne')!
  expect(rageborne.strikeCardIds).toHaveLength(6)
  expect(rageborne.specialCardIds).toHaveLength(0)
  const crookedMask = CODEX_NEMESES.find(entry => entry.type === 'crooked_mask_core')!
  expect(crookedMask.specialCardIds).toHaveLength(11)
  expect(crookedMask.specialCardIds).toContain('blind_abandon')
  expect(CODEX_NEMESES.some(entry => entry.type === 'oracle_of_filth')).toBe(false)
  expect(CODEX_NEMESES.some(entry => entry.type === 'crooked_mask')).toBe(false)
  expect(CODEX_NEMESES.some(entry => entry.type === 'the_timeless')).toBe(false)

  for (const type of ['nym', 'reeve', 'zhana', 'malastar']) {
    expect(MAGES[type]).toBeTruthy()
    expect(CODEX_MAGES.some(entry => entry.type === type)).toBe(true)
  }
  for (const type of ['carapace_queen', 'horde_crone', 'blight_lord', 'wayward_one']) {
    expect(NEMESES[type]).toBeTruthy()
    expect(CODEX_NEMESES.some(entry => entry.type === type)).toBe(true)
  }
  expect(Object.keys(MAGES)).toHaveLength(22)
  expect(Object.keys(NEMESES)).toHaveLength(12)

  const hordeCrone = CODEX_NEMESES.find(entry => entry.type === 'horde_crone')!
  expect(hordeCrone.specialCardIds).toEqual(expect.arrayContaining(['orp', 'yud', 'zom']))
  const blightLord = CODEX_NEMESES.find(entry => entry.type === 'blight_lord')!
  expect(blightLord.specialCardIds).toContain('tainted_jade')
  const seasonOneSpecialIds = ['carapace_queen', 'horde_crone', 'blight_lord', 'wayward_one']
    .flatMap(type => CODEX_NEMESES.find(entry => entry.type === type)!.specialCardIds)
  expect([...seasonOneSpecialIds].sort()).toEqual(['orp', 'tainted_jade', 'yud', 'zom'])
  const nemesisCards = CODEX_CARD_GROUPS.find(group => group.category === 'nemesis')!
  expect(nemesisCards.cardIds).toEqual(expect.arrayContaining(['orp', 'yud', 'zom', 'tainted_jade']))

  const basicTotal = CODEX_TIERS.reduce((sum, tier) => sum + CODEX_BASIC_NEMESIS_BY_TIER[tier].length, 0)
  expect(basicTotal).toBe(22)
  expect(CODEX_TIERS.flatMap(tier => CODEX_BASIC_NEMESIS_BY_TIER[tier])).toContain('obliterate')
  expect(CODEX_TIERS.flatMap(tier => CODEX_BASIC_NEMESIS_BY_TIER[tier])).not.toContain('obliterate_btb')

  for (const mage of CODEX_MAGES) {
    expect(mage.uniqueCardIds.length).toBeGreaterThan(0)
    expect(mage.startingDeck.reduce((sum, item) => sum + item.count, 0)).toBeGreaterThan(0)
  }
})

test('collecting Nemesis special cards does not consume global randomness', () => {
  const definition = NEMESES.crooked_mask_core
  const originalRandom = Math.random
  let randomCalls = 0
  Math.random = () => {
    randomCalls += 1
    return originalRandom()
  }
  try {
    const ids = collectCodexNemesisSpecialCardIds(
      definition,
      CODEX_TIERS.flatMap(tier => definition.uniqueCardIdsByTier[tier]),
      definition.strikeCardIds,
    )
    expect(ids).toContain('blind_abandon')
  } finally {
    Math.random = originalRandom
  }
  expect(randomCalls).toBe(0)
})

test('main menu opens the compendium and browses Nemeses, Mages and every card', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/?main-menu=1&lang=en')

  const trigger = page.locator('[data-codex-open]')
  await expect(trigger).toBeVisible()
  await expect(trigger).toContainText('Compendium')
  await trigger.click()

  const dialog = page.locator('dialog[data-codex-dialog]')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Compendium', exact: true })).toBeVisible()
  await expect(dialog.locator('[data-codex-summary]')).toHaveText('7 Nemeses · 12 Mages · 162 cards')

  await expect(dialog.locator('[data-codex-tab="nemeses"]')).toHaveAttribute('aria-selected', 'true')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(7)
  await expect(dialog.locator('[data-codex-nemesis="crooked_mask"]')).toHaveCount(0)
  const crookedMask = dialog.locator('[data-codex-nemesis="crooked_mask_core"]')
  await expect(crookedMask.getByRole('heading', { name: 'Crooked Mask', exact: true })).toBeVisible()
  await expect(crookedMask).toContainText('Wave 1')
  await expect(crookedMask.locator('[data-codex-nemesis-toggle="crooked_mask_core"]')).toHaveAttribute('aria-expanded', 'false')

  const rageborne = dialog.locator('[data-codex-nemesis="rageborne"]')
  await expect(rageborne.getByRole('heading', { name: 'Rageborne' })).toBeVisible()
  const rageborneToggle = rageborne.locator('[data-codex-nemesis-toggle="rageborne"]')
  await expect(rageborneToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(rageborne.locator('[data-codex-tier="1"]')).toBeHidden()
  await expect(rageborne.locator('[data-codex-tier="1"] [data-codex-card]')).toHaveCount(3)
  await expect(rageborne.locator('[data-codex-strike] [data-codex-card]')).toHaveCount(6)
  await rageborneToggle.focus()
  await page.keyboard.press('Enter')
  await expect(rageborneToggle).toHaveAttribute('aria-expanded', 'true')
  await expect(rageborne.locator('[data-codex-tier="1"]')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(rageborneToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(rageborne.locator('[data-codex-tier="1"]')).toBeHidden()
  await page.keyboard.press('Space')
  await expect(rageborneToggle).toHaveAttribute('aria-expanded', 'true')

  const basicToggle = dialog.locator('[data-codex-basic-toggle]')
  await expect(basicToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(dialog.locator('[data-codex-basic] [data-codex-card]')).toHaveCount(22)
  await expect(dialog.locator('[data-codex-basic] [data-codex-card]').first()).toBeHidden()
  await basicToggle.click()
  await expect(basicToggle).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog.locator('[data-codex-basic] [data-codex-card]').first()).toBeVisible()
  await basicToggle.click()
  await expect(basicToggle).toHaveAttribute('aria-expanded', 'false')

  await expect(dialog.locator('[data-codex-nemesis="crooked_mask_core"] [data-codex-special] [data-codex-card]')).toHaveCount(11)
  await expect(dialog.locator('[data-codex-nemesis="oracle_of_filth"]')).toHaveCount(0)
  await expect(dialog.locator('[data-codex-nemesis="horde_crone"] [data-codex-special] [data-codex-card]')).toHaveCount(3)
  await dialog.locator('[data-codex-nemesis-toggle="horde_crone"]').click()
  await expect(dialog.locator('[data-codex-nemesis="horde_crone"] [data-codex-special] [data-codex-card="orp"]')).toBeVisible()
  await expect(dialog.locator('[data-codex-nemesis="blight_lord"] [data-codex-special] [data-codex-card]')).toHaveCount(1)
  await dialog.locator('[data-codex-nemesis-toggle="blight_lord"]').click()
  await expect(dialog.locator('[data-codex-nemesis="blight_lord"] [data-codex-special] [data-codex-card="tainted_jade"]')).toBeVisible()

  const firstCardImage = rageborne.locator('[data-codex-tier="1"] img').first()
  await expect.poll(() => firstCardImage.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)

  await dialog.locator('[data-codex-search]').fill('crooked_mask_core')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(1)
  await expect(dialog.locator('[data-codex-nemesis="crooked_mask_core"]')).toBeVisible()
  await expect(dialog.locator('[data-codex-nemesis-toggle="crooked_mask_core"]')).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog.locator('[data-codex-nemesis="crooked_mask_core"] [data-codex-special]')).toBeVisible()
  await dialog.locator('[data-codex-search]').fill('oracle_of_filth')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(0)
  await dialog.locator('[data-codex-search]').fill('the_timeless')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(0)
  await dialog.locator('[data-codex-search]').fill('horde_crone')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(1)
  await expect(dialog.locator('[data-codex-nemesis-toggle="horde_crone"]')).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog.locator('[data-codex-nemesis="horde_crone"] [data-codex-card="orp"]')).toBeVisible()
  await dialog.locator('[data-codex-search]').fill('')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(7)
  await expect(dialog.locator('[data-codex-nemesis-toggle="horde_crone"]')).toHaveAttribute('aria-expanded', 'false')

  await dialog.locator('[data-codex-tab="mages"]').click()
  await expect(dialog.locator('[data-codex-tab="mages"]')).toHaveAttribute('aria-selected', 'true')
  await expect(dialog.locator('[data-codex-mage]')).toHaveCount(12)
  const jian = dialog.locator('[data-codex-mage="jian"]')
  await expect(jian.getByRole('heading', { name: 'Jian' })).toBeVisible()
  await expect(jian).toContainText('Black Mirror')
  await expect(jian).toContainText('Starting deck')
  await expect(jian.locator('[data-codex-unique] [data-codex-card="moonstone_shard"]')).toBeVisible()
  const nym = dialog.locator('[data-codex-mage="nym"]')
  await expect(nym.getByRole('heading', { name: 'Nym' })).toBeVisible()

  await dialog.locator('[data-codex-tab="cards"]').click()
  await expect(dialog.locator('[data-codex-card]')).toHaveCount(162)
  await expect(dialog.locator('[data-codex-card-count]')).toHaveText('162 cards')
  await expect(dialog.locator('[data-codex-card="wave9_crystal"]')).toHaveCount(0)
  await expect(dialog.locator('[data-codex-card="nook"]')).toHaveCount(0)
  await dialog.locator('[data-codex-category="gem"]').click()
  await expect(dialog.locator('[data-codex-card]')).toHaveCount(9)
  await expect(dialog.locator('[data-codex-card="jade"]')).toBeVisible()
  await expect(dialog.locator('[data-codex-card="atomized_ash"]')).toHaveCount(0)
  await dialog.locator('[data-codex-category="spell"]').click()
  await expect(dialog.locator('[data-codex-card]')).toHaveCount(23)
  await dialog.locator('[data-codex-category="all"]').click()
  await dialog.locator('[data-codex-search]').fill('jade')
  await expect(dialog.locator('[data-codex-card]')).toHaveCount(2)
  await expect(dialog.locator('[data-codex-card="jade"]')).toBeVisible()
  await expect(dialog.locator('[data-codex-card="tainted_jade"]')).toBeVisible()
  await expect(dialog.locator('[data-codex-card-count]')).toHaveText('2 cards')
  await dialog.locator('[data-codex-search]').fill('nook')
  await expect(dialog.locator('[data-codex-card]')).toHaveCount(0)
  await dialog.locator('[data-codex-search]').fill('')

  await dialog.locator('[data-codex-card="jade"]').click()
  const preview = page.locator('dialog[data-codex-preview]')
  await expect(preview).toBeVisible()
  await expect(preview.getByRole('heading', { name: 'Jade', exact: true })).toBeVisible()
  const previewImage = preview.locator('img')
  await expect(previewImage).toBeVisible()
  await expect.poll(() => previewImage.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()
  await expect(dialog).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(errors).toEqual([])
})

test('compendium localizes into Chinese and previews Mages and Nemeses', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=zh')

  const trigger = page.locator('[data-codex-open]')
  await expect(trigger).toContainText('图鉴')
  await trigger.click()

  const dialog = page.locator('dialog[data-codex-dialog]')
  await expect(dialog.getByRole('heading', { name: '图鉴', exact: true })).toBeVisible()
  await expect(dialog.locator('[data-codex-summary]')).toHaveText('天罚 7 · 法师 12 · 卡牌 162')
  await expect(dialog.locator('[data-codex-tab="nemeses"]')).toHaveText('天罚')
  await expect(dialog.locator('[data-codex-nemesis]')).toHaveCount(7)
  await expect(dialog.locator('[data-codex-nemesis="crooked_mask"]')).toHaveCount(0)
  await expect(dialog.locator('[data-codex-nemesis="crooked_mask_core"]')).toHaveCount(1)

  const rageborne = dialog.locator('[data-codex-nemesis="rageborne"]')
  await expect(rageborne.getByRole('heading', { name: '狂怒之裔' })).toBeVisible()
  await expect(rageborne.locator('[data-codex-nemesis-toggle="rageborne"]')).toContainText('展开卡牌')
  await expect(dialog.locator('[data-codex-basic]')).toContainText('基础天罚牌')

  await rageborne.locator('.codex-entry__art').click()
  const preview = page.locator('dialog[data-codex-preview]')
  await expect(preview).toBeVisible()
  await expect(preview.getByRole('heading', { name: '狂怒之裔', exact: true })).toBeVisible()
  await expect(preview).toContainText('Rageborne')
  await expect(preview.locator('img')).toBeVisible()
  await preview.getByRole('button', { name: '关闭预览', exact: true }).click()
  await expect(preview).toBeHidden()

  await dialog.locator('[data-codex-tab="mages"]').click()
  const jian = dialog.locator('[data-codex-mage="jian"]')
  await expect(jian.getByRole('heading', { name: '简' })).toBeVisible()
  await expect(jian).toContainText('黑镜')
  await expect(jian).toContainText('起始牌组')
  await expect(jian.locator('[data-codex-card="moonstone_shard"]')).toContainText('月光石碎片')

  await dialog.locator('[data-codex-tab="cards"]').click()
  await dialog.locator('[data-codex-category="gem"]').click()
  const jade = dialog.locator('[data-codex-card="jade"]')
  await expect(jade).toContainText('翡翠')
  await jade.click()
  await expect(preview).toBeVisible()
  await expect(preview.getByRole('heading', { name: '翡翠', exact: true })).toBeVisible()
  await expect(preview).toContainText('Jade')
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()

  await dialog.getByRole('button', { name: '关闭图鉴', exact: true }).click()
  await expect(dialog).toBeHidden()
})

test('compendium fits a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?main-menu=1&lang=en')

  await page.locator('[data-codex-open]').click()
  const dialog = page.locator('dialog[data-codex-dialog]')
  await expect(dialog).toBeVisible()
  expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)

  await dialog.locator('[data-codex-tab="mages"]').click()
  await expect(dialog.locator('[data-codex-mage]')).toHaveCount(12)
  const body = dialog.locator('[data-codex-panel]')
  expect(await body.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)

  await dialog.locator('[data-codex-tab="cards"]').click()
  await expect(dialog.locator('[data-codex-card]')).toHaveCount(162)
  expect(await body.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
})


test('compendium season tab browses every wiki box and marks available entries', async ({ page }) => {
  await page.goto('/?main-menu=1&lang=en')
  await page.locator('[data-codex-open]').click()
  const dialog = page.locator('dialog[data-codex-dialog]')
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-codex-tab="expansions"]').click()
  await expect(dialog.locator('[data-codex-expansion-summary]')).toHaveText(
    '9 seasons · 27 boxes · 94 Mages · 66 Nemeses',
  )
  await expect(dialog.locator('[data-codex-season]')).toHaveCount(9)
  await expect(dialog.locator('[data-codex-box]')).toHaveCount(27)
  await expect(dialog.locator('[data-codex-season="9"]')).toHaveCount(0)
  await expect(dialog.locator('[data-codex-box="beyond_the_breach"]')).toHaveCount(0)

  const core = dialog.locator('[data-codex-box="aeons_end"]')
  await expect(core).toHaveAttribute('data-codex-box-status', 'available')
  await expect(core).toContainText('Standalone')
  await expect(core).toContainText('Mages 8/8')
  await expect(core).toContainText('Nemeses 4/4')
  await expect(core.locator('[data-codex-roster-coming-soon]')).toHaveCount(0)
  await core.locator('[data-codex-roster-nemesis="carapace_queen"]').click()
  const preview = page.locator('dialog[data-codex-preview]')
  await expect(preview).toBeVisible()
  await expect(preview.getByRole('heading', { name: 'Carapace Queen', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()
  await core.locator('[data-codex-roster-nemesis="rageborne"]').click()
  await expect(preview).toBeVisible()
  await expect(preview.getByRole('heading', { name: 'Rageborne', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()

  await expect(core.locator('[data-codex-roster-nemesis="crooked_mask_core"]')).toHaveCount(1)
  await expect(core.locator('[data-codex-roster-nemesis="crooked_mask"]')).toHaveCount(0)
  await core.locator('[data-codex-roster-nemesis="crooked_mask_core"]').click()
  await expect(preview).toBeVisible()
  await expect(preview.getByRole('heading', { name: 'Crooked Mask', exact: true })).toBeVisible()
  await expect(preview).toContainText('Wave 1')
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()

  const depths = dialog.locator('[data-codex-box="the_depths"]')
  await expect(depths).toHaveAttribute('data-codex-box-status', 'available')
  await expect(depths).toContainText('地底深处')
  await expect(depths).toContainText('Mages 3/3')
  await expect(depths).toContainText('Nemeses 1/1')
  await expect(depths.locator('[data-codex-roster-coming-soon]')).toHaveCount(0)
  await expect(depths.locator('[data-codex-roster-mage="nym"]')).toBeVisible()
  await expect(depths.locator('[data-codex-roster-mage="reeve"]')).toBeVisible()
  await expect(depths.locator('[data-codex-roster-mage="zhana"]')).toBeVisible()
  await expect(depths.locator('[data-codex-roster-nemesis="horde_crone"]')).toBeVisible()

  const nameless = dialog.locator('[data-codex-box="the_nameless"]')
  await expect(nameless).toHaveAttribute('data-codex-box-status', 'available')
  await expect(nameless).toContainText('不可名状')
  await expect(nameless).toContainText('Mages 1/1')
  await expect(nameless).toContainText('Nemeses 2/2')
  await expect(nameless.locator('[data-codex-roster-coming-soon]')).toHaveCount(0)
  await expect(nameless.locator('[data-codex-roster-mage="malastar"]')).toBeVisible()
  await expect(nameless.locator('[data-codex-roster-nemesis="blight_lord"]')).toBeVisible()
  await expect(nameless.locator('[data-codex-roster-nemesis="wayward_one"]')).toBeVisible()

  await dialog.locator('[data-codex-search]').fill('horde-crone')
  await expect(dialog.locator('[data-codex-box]')).toHaveCount(1)
  await expect(dialog.locator('[data-codex-box="the_depths"]')).toContainText('Horde-Crone')

  await dialog.locator('[data-codex-search]').fill('buried secrets')
  await expect(dialog.locator('[data-codex-box="buried_secrets"]')).toContainText('This box lists no Mages or Nemeses.')

  const buried = dialog.locator('[data-codex-box="buried_secrets"]')
  await expect(buried).toContainText('Supply sets 22')
  await dialog.locator('[data-codex-search]').fill('no such box')
  await expect(dialog.locator('[data-codex-box]')).toHaveCount(0)
  await expect(dialog.locator('.codex-empty')).toContainText('No matching entries.')
  await dialog.getByRole('button', { name: 'Close compendium', exact: true }).click()
  await expect(dialog).toBeHidden()
})
