import { useI18n } from '../i18n'
import { displayLocalizedMageName } from '../i18n/display'
import { turnExtraEn } from '../i18n/messages/turn-extra-en'
import playerOneTurnToken from '../../../image-database/common images/turn order images/token/105px-Player_1.png'
import playerTwoTurnToken from '../../../image-database/common images/turn order images/token/105px-Player_2.png'
import playerThreeTurnToken from '../../../image-database/common images/turn order images/token/105px-Player_3.png'
import playerFourTurnToken from '../../../image-database/common images/turn order images/token/105px-Player_4.png'
import playerWildTurnToken from '../../../image-database/common images/turn order images/token/105px-Player_Wild.png'
import nemesisTurnToken from '../../../image-database/common images/turn order images/token/Nemesis Turn Order Token 128.png'

export interface TurnOrderPlayerLabelSource {
  id: string
  mageType: string
}

export type TurnOrderExtraKey = keyof typeof turnExtraEn
export type TurnOrderCardKind = 'player' | 'nemesis' | 'wild' | 'unknown'

export function turnOrderExtraText(key: TurnOrderExtraKey): string {
  return useI18n().t(key)
}

export function turnOrderWildLabel(): string {
  return turnOrderExtraText('turnOrder.wild')
}

/** Turn-order token art for each supported Mage seat, one through four. */
export function playerTurnOrderTokenImageUrl(playerNumber: number): string | undefined {
  if (playerNumber === 1) return playerOneTurnToken
  if (playerNumber === 2) return playerTwoTurnToken
  if (playerNumber === 3) return playerThreeTurnToken
  if (playerNumber === 4) return playerFourTurnToken
  return undefined
}

export function wildTurnOrderTokenUrl(): string {
  return playerWildTurnToken
}

export function nemesisTurnOrderTokenImageUrl(): string {
  return nemesisTurnToken
}

export function turnOrderCardKind(
  actor: string | null | undefined,
  players: readonly Pick<TurnOrderPlayerLabelSource, 'id'>[],
): TurnOrderCardKind {
  if (!actor) return 'unknown'
  if (actor === 'nemesis') return 'nemesis'
  if (actor === 'wild') return 'wild'
  return players.some(player => player.id === actor) ? 'player' : 'unknown'
}

export function turnOrderActorTokenUrl(
  actor: string | null | undefined,
  players: readonly Pick<TurnOrderPlayerLabelSource, 'id'>[],
): string | undefined {
  if (!actor) return undefined
  if (actor === 'nemesis') return nemesisTurnToken
  if (actor === 'wild') return playerWildTurnToken
  const playerIndex = players.findIndex(player => player.id === actor)
  return playerIndex >= 0 ? playerTurnOrderTokenImageUrl(playerIndex + 1) : undefined
}

/** Create compact, unambiguous labels for player turn-order cards. */
export function createTurnOrderLabels(players: TurnOrderPlayerLabelSource[]): Record<string, string> {
  const { locale } = useI18n()
  const names = new Map(players.map(player => [
    player.id,
    locale.value === 'zh' ? displayLocalizedMageName(player.mageType) : player.mageType.toUpperCase(),
  ]))
  const labels: Record<string, string> = {}
  for (const player of players) {
    const name = names.get(player.id)!
    const peers = players.filter(candidate => candidate.id !== player.id)
    let length = 1
    while (length < name.length && peers.some(peer => names.get(peer.id)!.slice(0, length) === name.slice(0, length))) {
      length++
    }
    labels[player.id] = name.slice(0, length)
  }

  const collisions = new Map<string, string[]>()
  for (const player of players) {
    const label = labels[player.id]!
    collisions.set(label, [...(collisions.get(label) ?? []), player.id])
  }
  for (const ids of collisions.values()) {
    if (ids.length < 2) continue
    ids.forEach((id, index) => { labels[id] = `${labels[id]} ${index + 1}` })
  }
  return labels
}

export function turnOrderActorLabel(actor: string, playerLabels: Record<string, string>): string {
  if (actor === 'nemesis') return useI18n().t('nemesis.short')
  if (actor === 'wild') return turnOrderWildLabel()
  if (!actor) return turnOrderExtraText('turnOrder.unknown')
  return playerLabels[actor] ?? actor.toUpperCase()
}
