import type { GameState, NemesisSubBoardToken } from '../types'

export function getSubBoardTokens(game: GameState): NemesisSubBoardToken[] {
  return game.nemesis.subBoardTokens ??= []
}

export function getSubBoardTokenAt(
  game: GameState,
  tokenId: string,
  regionId: string,
): NemesisSubBoardToken | undefined {
  return getSubBoardTokens(game).find(token => token.tokenId === tokenId && token.regionId === regionId)
}

export function hasSubBoardToken(
  game: GameState,
  tokenId: string,
  regionId?: string,
): boolean {
  return getSubBoardTokens(game).some(token =>
    token.tokenId === tokenId && (regionId === undefined || token.regionId === regionId))
}

export function getSubBoardTokenByInstance(
  game: GameState,
  instanceId: string,
): NemesisSubBoardToken | undefined {
  return getSubBoardTokens(game).find(token => token.instanceId === instanceId)
}

/** The next unoccupied region along a token's route, if the route has one. */
export function nextAvailableSubBoardRegion(
  game: GameState,
  tokenId: string,
  route: readonly string[] | undefined,
): string | undefined {
  if (!route) return undefined
  const occupied = new Set(getSubBoardTokens(game)
    .filter(token => token.tokenId === tokenId)
    .map(token => token.regionId))
  return route.find(regionId => !occupied.has(regionId))
}

/**
 * Place one token. Tokens that are Minions carry life; pass `maxLifeTokens`
 * from the active Nemesis' rules at the moment the token enters play.
 */
export function addSubBoardToken(
  game: GameState,
  tokenId: string,
  regionId: string,
  instanceId?: string,
  maxLifeTokens = 0,
): NemesisSubBoardToken {
  const counter = (game.nemesis.subBoardTokenCounter ?? 0) + 1
  game.nemesis.subBoardTokenCounter = counter
  const token: NemesisSubBoardToken = {
    instanceId: instanceId ?? `sub-board-token:${counter}`, tokenId, regionId,
    ...(maxLifeTokens > 0 ? { lifeTokens: maxLifeTokens, maxLifeTokens } : {}),
  }
  getSubBoardTokens(game).push(token)
  return token
}

export function moveSubBoardToken(
  game: GameState,
  tokenId: string,
  regionId: string,
  instanceId?: string,
): NemesisSubBoardToken | undefined {
  const token = instanceId
    ? getSubBoardTokens(game).find(candidate => candidate.instanceId === instanceId)
    : [...getSubBoardTokens(game)].reverse().find(candidate => candidate.tokenId === tokenId)
  if (!token || token.tokenId !== tokenId) return undefined
  token.regionId = regionId
  return token
}

export function removeSubBoardToken(game: GameState, instanceId: string): NemesisSubBoardToken | undefined {
  const tokens = getSubBoardTokens(game)
  const index = tokens.findIndex(token => token.instanceId === instanceId)
  if (index < 0) return undefined
  return tokens.splice(index, 1)[0]
}

/**
 * Keep minion-token life consistent with the active rules' current maximum.
 * A token that was at full life follows a raised maximum; damage is clamped
 * when the maximum drops.
 */
export function syncSubBoardTokenLife(
  game: GameState,
  resolveMaxLife: (tokenId: string) => number | undefined,
): void {
  for (const token of getSubBoardTokens(game)) {
    if (token.lifeTokens === undefined) continue
    const maxLife = resolveMaxLife(token.tokenId)
    if (maxLife === undefined || maxLife <= 0) continue
    const previousMax = token.maxLifeTokens ?? maxLife
    const wasFull = token.lifeTokens >= previousMax
    token.maxLifeTokens = maxLife
    if (wasFull && maxLife > previousMax) token.lifeTokens = maxLife
    if (token.lifeTokens > maxLife) token.lifeTokens = maxLife
  }
}
