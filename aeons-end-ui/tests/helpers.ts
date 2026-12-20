import { expect, type Locator, type Page } from '@playwright/test'

export type PlayerNumber = 1 | 2 | 3 | 4

function ordinalName(player: PlayerNumber): string {
  if (player === 1) return 'First'
  if (player === 2) return 'Second'
  if (player === 3) return 'Third'
  return 'Fourth'
}

export function displayName(type: string): string {
  return type
    .split(/[_\s]+/)
    .filter(Boolean)
    .map(part => `${part.charAt(0).toUpperCase()}${part.slice(1).toLowerCase()}`)
    .join(' ')
}

export async function selectedMageName(page: Page, player: PlayerNumber): Promise<string> {
  return (await page.getByRole('status', { name: `Player ${player} Mage`, exact: true }).textContent())?.trim() ?? ''
}

async function findPickerOption(
  dialog: Locator,
  waveTablistName: string,
  optionName: string,
): Promise<Locator> {
  const option = dialog.getByRole('button', { name: optionName, exact: true })
  if (await option.count()) return option

  const tabs = dialog.getByRole('tablist', { name: waveTablistName, exact: true }).getByRole('tab')
  for (const wave of await tabs.allTextContents()) {
    await dialog.getByRole('tab', { name: wave.trim(), exact: true }).click()
    if (await option.count()) return option
  }
  throw new Error(`Could not find picker option "${optionName}"`)
}

async function moveOtherMage(page: Page, player: PlayerNumber, forbiddenName: string): Promise<void> {
  let otherPlayer: PlayerNumber = player === 1 ? 2 : 1
  for (const candidate of [1, 2, 3, 4] as PlayerNumber[]) {
    if (candidate === player) continue
    const slot = page.locator(`#player${candidate}-mage-select`)
    if (await slot.count() === 0) continue
    if ((await slot.innerText()).trim() === forbiddenName) {
      otherPlayer = candidate
      break
    }
  }
  await page.getByRole('button', { name: `Choose ${ordinalName(otherPlayer)} Mage`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Choose Player ${otherPlayer} Mage`, exact: true })
  await expect(dialog).toBeVisible()
  const options = dialog.locator('.mage-picker-card:enabled')
  for (let index = 0; index < await options.count(); index++) {
    const option = options.nth(index)
    const label = await option.getAttribute('aria-label')
    const selected = await option.evaluate(element => element.classList.contains('selected'))
    if (!selected && label !== `Choose ${forbiddenName} Mage`) {
      await option.click()
      await dialog.getByRole('button', { name: 'Close Mage picker', exact: true }).click()
      return
    }
  }
  throw new Error(`Could not move Player ${otherPlayer} away from ${forbiddenName}`)
}

export async function selectMage(page: Page, player: PlayerNumber, mageType: string): Promise<void> {
  const name = displayName(mageType)
  const openPicker = async () => {
    await page.getByRole('button', { name: `Choose ${ordinalName(player)} Mage`, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: `Choose Player ${player} Mage`, exact: true })
    await expect(dialog).toBeVisible()
    return dialog
  }
  let dialog = await openPicker()
  let option = await findPickerOption(dialog, 'Mage Wave', `Choose ${name} Mage`)
  if (await option.isDisabled()) {
    await dialog.getByRole('button', { name: 'Close Mage picker', exact: true }).click()
    await moveOtherMage(page, player, name)
    dialog = await openPicker()
    option = await findPickerOption(dialog, 'Mage Wave', `Choose ${name} Mage`)
  }
  if (!(await option.evaluate(element => element.classList.contains('selected')))) await option.click()
  await expect(page.getByRole('status', { name: `Player ${player} Mage`, exact: true })).toHaveText(name)
  await dialog.getByRole('button', { name: 'Close Mage picker', exact: true }).click()
}

export async function selectNemesis(page: Page, nemesisType: string): Promise<void> {
  const name = displayName(nemesisType)
    .replace(' Of ', ' of ')
    .replace(' In ', ' in ')
    .replace('Twice Dead', 'Twice-Dead')
  await page.getByRole('button', { name: 'Choose Nemesis', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Choose Nemesis', exact: true })
  await expect(dialog).toBeVisible()
  const option = await findPickerOption(dialog, 'Nemesis Wave', `Choose ${name} Nemesis`)
  if (!(await option.evaluate(element => element.classList.contains('selected')))) await option.click()
  await expect(page.getByRole('status', { name: 'Nemesis', exact: true })).toHaveText(name)
  await dialog.getByRole('button', { name: 'Close Nemesis picker', exact: true }).click()
}

export type SetupDifficulty = 'beginner' | 'standard' | 'increased' | 'extinction'

export async function setNemesisDifficulty(page: Page, difficulty: SetupDifficulty): Promise<void> {
  const select = page.getByRole('combobox', { name: 'Nemesis Difficulty', exact: true })
  await select.selectOption(difficulty)
  await expect(select).toHaveValue(difficulty)
}

export async function openSavedGames(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Load Saved Game/ }).click()
  await expect(page.getByRole('heading', { name: /Saved Games/ })).toBeVisible()
}

export async function resumeLatestSave(page: Page): Promise<void> {
  await page.goto('/?main-menu=1')
  await openSavedGames(page)
  await page.locator('.main-menu__save-load').first().click()
}
