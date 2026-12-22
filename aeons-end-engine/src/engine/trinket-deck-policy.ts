import type { ScenarioConfig } from '../types'
import { WAVE9_BASIC_NEMESIS_CARDS } from '../data'

/**
 * Visible-content rooms with an explicit Basic Nemesis pool omit the Wave 9
 * Trinket deck. Legacy scenarios and internal Wave 9 fixtures keep the
 * historical default unless they explicitly opt out.
 */
export function scenarioIncludesTrinketDeck(scenario: ScenarioConfig | undefined): boolean {
  if (!scenario) return true
  if (scenario.includeTrinketDeck !== undefined) return scenario.includeTrinketDeck
  if (scenario.basicNemesisPool === undefined) return true
  return Object.values(scenario.basicNemesisPool)
    .flat()
    .some(cardId => Object.prototype.hasOwnProperty.call(WAVE9_BASIC_NEMESIS_CARDS, cardId))
}
