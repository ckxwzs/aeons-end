import type {
  CardEffect, CardEffectOption, DamageTargetRef, DividedDamageTargetScope, GameState, MarketPileChoice,
  NemesisCardDef, NemesisCardInPlay, NemesisDef, PendingDecision, PendingSpellCast, PreppedSpellChoice,
} from '../types'

export interface NemesisEffectLog {
  text: string
  messageKey: string
  params?: Record<string, string | number>
}

export interface NemesisRuleContext {
  game: GameState
  definition: NemesisDef
  marketPileChoices: (game: GameState, cardType?: 'gem' | 'relic' | 'spell') => MarketPileChoice[]
  createDecision: (
    prompt: string,
    kind: PendingDecision['kind'],
    details: Record<string, unknown>,
  ) => PendingDecision
}

export interface NemesisDamageContext {
  target: DamageTargetRef
  amount: number
  sourceCardId?: string
  pendingSpellCast?: PendingSpellCast
}

export interface NemesisDamageTargetConstraint {
  /** Replace the legal target list. */
  targets: DamageTargetRef[]
  /** Minimum points a divided-damage allocation must assign to a target. */
  minAllocation?: (target: DamageTargetRef) => number
}

export interface NemesisDamageTargetContext {
  scope: DividedDamageTargetScope
  targets: DamageTargetRef[]
  sourceCardId?: string
  pendingSpellCast?: PendingSpellCast
  /** True while the targets are for a divided-damage allocation rather than one hit. */
  divided?: boolean
}

/**
 * Runtime rules owned by one Nemesis. Keep this surface small: only behavior
 * that is not naturally expressed as a shared CardEffect belongs here.
 */
export interface NemesisRuleModule {
  id: string
  /** The complete effect sequence performed by this Nemesis' Unleash keyword. */
  unleashEffects: CardEffect[]
  /** Use this when a Nemesis' Unleash changes with its current board state. */
  unleashEffectsFor?: (game: GameState) => CardEffect[]
  /** Structured feedback for a dynamic Unleash, before its effects resolve. */
  unleashLog?: (game: GameState, times: number) => NemesisEffectLog | undefined
  /** Structured feedback when a tiered choice auto-selects its only eligible option. */
  autoSelectedOptionLog?: (
    game: GameState,
    effect: CardEffect,
    option: CardEffectOption,
  ) => NemesisEffectLog | undefined
  /** Optional setup owned by this Nemesis, before the first turn begins. */
  setup?: (context: NemesisRuleContext) => void
  /** Optional effects appended after a resolved Strike card. */
  strikeAfterResolve?: (game: GameState, definition: NemesisDef, strikeId: string) => CardEffect[]
  /** Optional shared continuation appended to each matching Persistent card. */
  additionalPersistentEffects?: (game: GameState, card: NemesisCardDef) => CardEffect[]
  /** Apply a Nemesis' shared damage rule at the common damage entry point. */
  modifyDamageTaken?: (game: GameState, amount: number, sourceCardId?: string) => number
  /** Whether the Nemesis currently has a rules-defined vulnerable state. */
  isVulnerable?: (game: GameState) => boolean
  /** Actions and effects for a Nemesis with a clickable sub board. */
  subBoard?: NemesisSubBoardRules
  /** Effects to queue after a Power token is removed from the named card instance. */
  afterPowerTokenRemoved?: (game: GameState, card: NemesisCardInPlay) => CardEffect[]
  endTurn?: NemesisEndTurnRule
  /** Effects resolved at the start of each Nemesis turn, before any other effects. */
  onNemesisTurnStart?: (game: GameState, definition: NemesisDef) => CardEffect[]
  /** Effects resolved at the end of every turn, player or Nemesis. */
  onAnyTurnEnd?: (game: GameState, definition: NemesisDef) => CardEffect[]
  /** Modify one player-dealt damage instance before it reaches its target. */
  modifyDamageDealtToTarget?: (game: GameState, context: NemesisDamageContext) => number
  /** Restrict the legal targets of player-dealt damage. */
  damageTargetConstraint?: (game: GameState, context: NemesisDamageTargetContext) => NemesisDamageTargetConstraint
  /** Prevent all damage to this Nemesis. */
  preventDamageToNemesis?: (game: GameState) => boolean
  /** Prevent all damage to one Minion in play. */
  preventDamageToMinion?: (game: GameState, minion: NemesisCardInPlay) => boolean
  /** Life of a newly placed sub-board token, before any card changes it. */
  subBoardTokenMaxLife?: (game: GameState, tokenId: string) => number
  /** A player may suffer this cost to spread damage dealt to one of these tokens. */
  subBoardTokenDamageDistribution?: { tokenId: string; cost: number }
  /** Whether a prepped spell is aligned with a damage target under this Nemesis' rules. */
  isSpellAligned?: (game: GameState, choice: PreppedSpellChoice, target: DamageTargetRef) => boolean
  /** Number of prepped spells a player has that are misaligned with the Nemesis. */
  misalignedPreppedSpellCount?: (game: GameState, playerId: string) => number
}

export interface NemesisSubBoardRules {
  id: string
  /** Ordered route from the starting space through each track space. */
  tokenRoute?: (tokenId: string) => readonly string[] | undefined
  /** Player operation that spends Aether to place a board token. */
  placement?: { tokenId: string; cost: number; regionIds: readonly string[] }
  canPlaceToken?: (game: GameState, playerId: string, tokenId: string, regionId: string) => boolean
  /** Effects to resolve when a token enters a region. */
  effectsForRegion?: (game: GameState, tokenId: string, regionId: string) => CardEffect[]
  /** Effects triggered immediately after a token has been placed by an effect. */
  afterTokenPlaced?: (game: GameState, tokenId: string, regionId: string) => CardEffect[]
  /** Return a route token to its first region after resolving the final region. */
  returnToStartAtRouteEnd?: boolean
  /** Advancing from the last route region moves to the first instead of failing. */
  cycleRoute?: boolean
}

export interface NemesisEndTurnRule {
  /** Whether this Nemesis has an additional end-of-turn action to resolve. */
  shouldResolve: (game: GameState, definition: NemesisDef) => boolean
  /** Effects are still executed by the shared effect interpreter. */
  effects: CardEffect[]
  message: string
  messageKey?: string
  sourceCardId: string
  /** Run this end-of-turn action at most once during the current Nemesis turn. */
  oncePerTurn?: boolean
  /** Re-check shouldResolve after resolving and repeat until it is false. */
  repeat?: boolean
}
