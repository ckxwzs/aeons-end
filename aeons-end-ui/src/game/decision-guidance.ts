import type { PendingDecision } from '@engine/types'
import { t, type MessageParams } from '../i18n'
import type { DecisionHelpKey } from '../i18n/messages/decision-help-en'

const NEMESIS_POWER_COST_PROMPT_KEYS = new Set<string>([
  'engine.prompt.powerDiscardOne',
  'engine.prompt.powerDiscard',
  'engine.prompt.powerDestroy',
  'engine.prompt.powerDestroySpells',
])

function help(key: DecisionHelpKey, params?: MessageParams): string {
  return t(key, params)
}

/** Short, localized explanation of what the current decision expects. */
export function decisionGuidance(decision: PendingDecision): string {
  if (decision.promptKey && NEMESIS_POWER_COST_PROMPT_KEYS.has(decision.promptKey)) {
    return help('decision.help.nemesisPowerCost')
  }

  switch (decision.kind) {
    case 'choose_one': {
      const count = decision.options.filter(option => !option.disabled).length
      return help('decision.help.chooseOne', { count })
    }
    case 'choose_optional':
      return help('decision.help.chooseOptional')
    case 'choose_token_amount':
      return help('decision.help.chooseTokenAmount', {
        min: decision.minAmount,
        max: decision.maxAmount,
        available: decision.available,
      })
    case 'select_cards': {
      const params = {
        count: decision.min,
        min: decision.min,
        max: decision.max,
        reorderable: decision.reorderable ? 1 : 0,
      }
      if (decision.min === decision.max && decision.min > 0) {
        return help('decision.help.selectCardsExact', params)
      }
      if (decision.min === 0) {
        return help('decision.help.selectCardsOptional', params)
      }
      return help('decision.help.selectCardsRange', params)
    }
    case 'distribute_cards':
      return help('decision.help.distributeCards', {
        cards: decision.cards.length,
        destination: decision.destination,
      })
    case 'place_specific_deck_card':
      return help('decision.help.placeSpecificDeckCard', { count: decision.cards.length })
    case 'select_prepped_spell':
      return help('decision.help.selectPreppedSpell', {
        count: decision.candidates.length,
        allowSkip: decision.allowSkip ? 1 : 0,
        repeat: decision.repeat ? 1 : 0,
      })
    case 'select_breach':
      return help('decision.help.selectBreach', {
        count: decision.candidates.length,
        action: decision.action ?? '',
      })
    case 'select_conjure_breach':
      return help('decision.help.selectConjureBreach')
    case 'select_exhaust_breach':
      return help('decision.help.selectExhaustBreach')
    case 'select_prepped_spells':
      return help('decision.help.selectPreppedSpells', {
        min: decision.min,
        max: decision.max,
        confirmSelection: decision.confirmSelection ? 1 : 0,
      })
    case 'select_collective_cards':
      return help('decision.help.selectCollectiveCards', {
        min: decision.min,
        max: decision.max,
        repeat: decision.repeat ? 1 : 0,
      })
    case 'select_life_target':
      return help('decision.help.selectLifeTarget', { count: decision.targets.length })
    case 'select_player_target':
      return help('decision.help.selectPlayerTarget', {
        count: decision.targets.length,
        damage: decision.damageAmounts ? 1 : 0,
        discard: decision.playerDiscardAction ? 1 : 0,
      })
    case 'select_damage_target':
      return help('decision.help.selectDamageTarget', { count: decision.targets.length })
    case 'allocate_divided_damage':
      return help('decision.help.allocateDividedDamage', {
        total: decision.total,
        mode: decision.promptKey === 'engine.prompt.allocateDamage' ? 'players' : 'enemies',
      })
    case 'confirm_oracle_nemesis_damage_target':
      return help('decision.help.confirmOracleTarget')
    case 'select_market_pile':
      return help('decision.help.selectMarketPile', { count: decision.candidates.length })
    case 'select_setup_devour_pile':
      return help('decision.help.selectSetupDevourPile', { remaining: decision.remainingChoices })
    case 'select_setup_exiled_pile':
      return help('decision.help.selectSetupExiledPile')
    case 'select_setup_supply_replacement':
      return help('decision.help.selectSetupSupplyReplacement', {
        more: decision.nextReplacementCardId ? 1 : 0,
      })
    case 'reorder_turn_order':
      return help('decision.help.reorderTurnOrder', { count: decision.cards.length })
    case 'select_turn_order_card':
      return help('decision.help.selectTurnOrderCard', { count: decision.cards.length })
    case 'confirm_turn_order_reveal':
      return help('decision.help.confirmTurnOrderReveal')
    case 'confirm_nemesis_draw':
      return help('decision.help.confirmNemesisDraw', { source: decision.source ?? 'nemesis_deck' })
    case 'confirm_nemesis_effect':
      if (decision.trigger === 'power_resolved') return help('decision.help.confirmNemesisPower')
      if (decision.trigger === 'persistent') return help('decision.help.confirmNemesisPersistent')
      return help('decision.help.confirmNemesisEffect')
    case 'confirm_revealed_card':
      return help('decision.help.confirmRevealedCard')
    case 'choose_turn_order_position':
      return help('decision.help.chooseTurnOrderPosition')
    case 'confirm_prepped_effect':
      return help('decision.help.confirmPreppedEffect')
    case 'confirm_player_card_effect':
      return help('decision.help.confirmPlayerCardEffect')
    case 'await_card_motions':
      return help('decision.help.awaitCardMotions')
    default:
      return help('decision.help.fallback')
  }
}
