import { princeOfGluttonsRules } from './prince-of-gluttons'
import { crookedMaskRules } from './crooked-mask'
import { rageborneRules } from './rageborne'
import { oracleOfFilthRules } from './oracle-of-filth'
import { theTimelessRules } from './the-timeless'
import { twiceDeadProphetRules } from './twice-dead-prophet'
import { theTerrorInBrassRules } from './the-terror-in-brass'
import { blightLordRules } from './blight-lord'
import { hordeCroneRules } from './horde-crone'
import { carapaceQueenRules } from './carapace-queen'
import { waywardOneRules } from './wayward-one'
import type { NemesisRuleModule } from './types'

const NEMESIS_RULE_MODULES: Record<string, NemesisRuleModule> = {
  [rageborneRules.id]: rageborneRules,
  [princeOfGluttonsRules.id]: princeOfGluttonsRules,
  [crookedMaskRules.id]: crookedMaskRules,
  [oracleOfFilthRules.id]: oracleOfFilthRules,
  [theTimelessRules.id]: theTimelessRules,
  [twiceDeadProphetRules.id]: twiceDeadProphetRules,
  [theTerrorInBrassRules.id]: theTerrorInBrassRules,
  [blightLordRules.id]: blightLordRules,
  [hordeCroneRules.id]: hordeCroneRules,
  [carapaceQueenRules.id]: carapaceQueenRules,
  [waywardOneRules.id]: waywardOneRules,
}

/** Look up optional Nemesis-specific runtime behavior without putting ID branches in the core loop. */
export function getNemesisRules(id: string): NemesisRuleModule | null {
  return NEMESIS_RULE_MODULES[id] ?? null
}
