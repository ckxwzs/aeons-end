#!/usr/bin/env node
// Read-only content audit. Never writes files.
// Usage: node scripts/check-content.mjs [--allow-missing]
//   --allow-missing  Report every gap but exit 0 (useful for a baseline run).

import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const repositoryRoot = resolve(scriptDirectory, '..')
const engineDataRoot = resolve(repositoryRoot, 'aeons-end-engine/src/data')
const generatedFile = resolve(repositoryRoot, 'aeons-end-ui/src/generated-image-imports.ts')
const displayFile = resolve(repositoryRoot, 'aeons-end-ui/src/i18n/display.ts')
const cardsRoot = resolve(repositoryRoot, 'image-database/cards')
const uiSourceRoot = resolve(repositoryRoot, 'aeons-end-ui/src')

const allowMissing = process.argv.includes('--allow-missing')
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif'])

const toPosix = (value) => value.split('\\').join('/')

async function walkFiles(directory) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  const files = []
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const entryPath = resolve(directory, entry.name)
    if (entry.isDirectory()) files.push(...await walkFiles(entryPath))
    else files.push(entryPath)
  }
  return files
}

async function fileExists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function slug(value) {
  return value
    .replace(/\.[^.]+$/, '')
    .replace(/\s+(front|back)$/i, '')
    .replace(/\s*\(aeon's end\)$/i, '')
    .replace(/[\u0027\u2019]/g, '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
}

function extractObjectBody(source, constName) {
  const marker = new RegExp(`(?:export\\s+)?const\\s+${constName}\\b`)
  const match = marker.exec(source)
  if (!match) return null
  const braceStart = source.indexOf('{', match.index)
  if (braceStart < 0) return null
  let depth = 0
  for (let index = braceStart; index < source.length; index++) {
    const character = source[index]
    if (character === '{') depth++
    else if (character === '}') {
      depth--
      if (depth === 0) return source.slice(braceStart + 1, index)
    }
  }
  return null
}

function extractCardIds(source) {
  const ids = new Set()
  const directCardPattern = /\bid:\s*['"]([a-z0-9_]+)['"](?:(?!\bid:)[\s\S]){0,240}?\bname:\s*['"][^'\"]+['"](?:(?!\bid:)[\s\S]){0,160}?\btype:\s*['"](?:gem|relic|spell|treasure|corruption|mage_form|breach_upgrade|attack|minion|power|strike)['"]/g
  const factoryCardPattern = /\b(?:make(?:Nemesis|Strike)Card|makeCard|makeGem|makeSpell|corruptionCard|vaultCard|trinket|prophecy)\(\s*['"]([a-z0-9_]+)['"]/g
  for (const pattern of [directCardPattern, factoryCardPattern]) {
    for (const match of source.matchAll(pattern)) ids.add(match[1])
  }
  return [...ids]
}

function extractMageTypes(source) {
  const types = new Set()
  const mageDefinitionPattern = /\btype:\s*['"]([a-z0-9_]+)['"](?:(?!\btype:)[\s\S]){0,280}?\babilityName:/g
  for (const match of source.matchAll(mageDefinitionPattern)) types.add(match[1])
  return [...types]
}

function extractNemesisTypes(source) {
  const types = new Set()
  const nemesisDefinitionPattern = /\b\w+\s*:\s*NemesisDef\s*=\s*\{[\s\S]*?\btype:\s*['"]([a-z0-9_]+)['"]/g
  for (const match of source.matchAll(nemesisDefinitionPattern)) types.add(match[1])
  return [...types]
}

function parseQuotedPath(token) {
  const value = token.trim()
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value)
    } catch {
      return null
    }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) return value.slice(1, -1)
  return null
}

function parseGeneratedImports(source) {
  const imports = new Map()
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^import\s+(\w+)\s+from\s+(.+)$/)
    if (!match) continue
    const specifier = parseQuotedPath(match[2])
    if (!specifier) continue
    const resolvedPath = resolve(dirname(generatedFile), specifier)
    imports.set(match[1], {
      relativePath: toPosix(relative(repositoryRoot, resolvedPath)),
      resolvedPath,
    })
  }

  const cards = new Map()
  const cardBody = extractObjectBody(source, 'CARD_IMAGE_IMPORTS') ?? ''
  for (const match of cardBody.matchAll(/^\s*([a-z0-9_]+):\s*(image\d+)\s*,?\s*$/gm)) {
    cards.set(match[1], match[2])
  }

  const parsePairs = (name) => {
    const pairs = new Map()
    const body = extractObjectBody(source, name) ?? ''
    for (const match of body.matchAll(/^\s*([a-z0-9_]+):\s*\{\s*front:\s*(image\d+),\s*back:\s*(image\d+)\s*\}\s*,?\s*$/gm)) {
      pairs.set(match[1], { front: match[2], back: match[3] })
    }
    return pairs
  }

  return {
    imports,
    cards,
    mages: parsePairs('MAGE_IMAGE_IMPORTS'),
    nemeses: parsePairs('NEMESIS_MAT_IMAGE_IMPORTS'),
  }
}

function parseCardNamesZh(source) {
  const names = new Map()
  const body = extractObjectBody(source, 'cardNamesZh') ?? ''
  for (const match of body.matchAll(/^\s*([a-z0-9_]+):\s*(['"])(.*?)\2\s*,?\s*$/gm)) {
    names.set(match[1], match[3])
  }
  return names
}

async function collectDirectImageImports() {
  const referenced = new Set()
  const sourceFiles = (await walkFiles(uiSourceRoot)).filter((file) => /\.(?:ts|vue)$/i.test(file)
    && resolve(file) !== resolve(generatedFile))
  const importPattern = /\bfrom\s+(?:"([^"]+)"|'([^']+)')/g
  for (const sourceFile of sourceFiles) {
    const source = await readFile(sourceFile, 'utf8')
    for (const match of source.matchAll(importPattern)) {
      const specifier = match[1] ?? match[2]
      if (!specifier || !specifier.startsWith('.')) continue
      const assetPath = resolve(dirname(sourceFile), specifier)
      const relativeToCards = toPosix(relative(cardsRoot, assetPath))
      if (relativeToCards.startsWith('../')) continue
      referenced.add(relativeToCards.toLowerCase())
    }
  }
  return referenced
}

function isNonCardAsset(baseName) {
  if (/^\d+(?:_\d+)?\.[^.]+$/.test(baseName)) return true
  return /\b(standee|board|token|track|position chart)\b/i.test(baseName)
}

async function main() {
  const engineSourceFiles = (await walkFiles(engineDataRoot)).filter((file) => file.endsWith('.ts'))
  const engineSource = (await Promise.all(engineSourceFiles.map((file) => readFile(file, 'utf8')))).join('\n')

  const registeredCards = new Set(extractCardIds(engineSource))
  const registeredMages = new Set(extractMageTypes(engineSource))
  const registeredNemeses = new Set(extractNemesisTypes(engineSource))

  const generatedSource = await readFile(generatedFile, 'utf8')
  const generated = parseGeneratedImports(generatedSource)
  const displaySource = await readFile(displayFile, 'utf8')
  const cardNamesZh = parseCardNamesZh(displaySource)

  const sorted = (iterable) => [...iterable].sort((left, right) => left.localeCompare(right))

  const resolveImport = async (importName, cache) => {
    if (cache.has(importName)) return cache.get(importName)
    const entry = generated.imports.get(importName)
    const result = entry
      ? { ...entry, exists: await fileExists(entry.resolvedPath) }
      : { relativePath: '(missing import statement)', exists: false }
    cache.set(importName, result)
    return result
  }
  const existenceCache = new Map()

  // 1. Registered content without artwork.
  const missingCardArt = []
  for (const cardId of sorted(registeredCards)) {
    const importName = generated.cards.get(cardId)
    if (!importName) {
      missingCardArt.push(`card ${cardId}: 未在 generated-image-imports.ts 的 CARD_IMAGE_IMPORTS 中注册（运行 cd aeons-end-ui && npm run generate:images）`)
      continue
    }
    const entry = await resolveImport(importName, existenceCache)
    if (!entry.exists) {
      missingCardArt.push(`card ${cardId}: 导入的卡图文件不存在: ${entry.relativePath}`)
    }
  }

  const missingMageArt = []
  for (const mageType of sorted(registeredMages)) {
    const pair = generated.mages.get(mageType)
    if (!pair) {
      missingMageArt.push(`mage ${mageType}: 未在 generated-image-imports.ts 的 MAGE_IMAGE_IMPORTS 中注册（需要 Front/Back 两张图）`)
      continue
    }
    const front = await resolveImport(pair.front, existenceCache)
    const back = await resolveImport(pair.back, existenceCache)
    if (!front.exists) missingMageArt.push(`mage ${mageType}: front 图片文件不存在: ${front.relativePath}`)
    if (!back.exists) missingMageArt.push(`mage ${mageType}: back 图片文件不存在: ${back.relativePath}`)
  }

  const missingNemesisArt = []
  for (const nemesisType of sorted(registeredNemeses)) {
    const pair = generated.nemeses.get(nemesisType)
    if (!pair) {
      missingNemesisArt.push(`nemesis ${nemesisType}: 未在 generated-image-imports.ts 的 NEMESIS_MAT_IMAGE_IMPORTS 中注册（需要案板 Front/Back 两张图）`)
      continue
    }
    const front = await resolveImport(pair.front, existenceCache)
    const back = await resolveImport(pair.back, existenceCache)
    if (!front.exists) missingNemesisArt.push(`nemesis ${nemesisType}: 案板 front 图片文件不存在: ${front.relativePath}`)
    if (!back.exists) missingNemesisArt.push(`nemesis ${nemesisType}: 案板 back 图片文件不存在: ${back.relativePath}`)
  }

  // 2. Registered cards without Chinese display names.
  const missingZhNames = sorted(registeredCards).filter((cardId) => !(cardNamesZh.get(cardId) ?? '').trim())

  // 3. Image files that do not correspond to registered content.
  const directImports = await collectDirectImageImports()
  const cardFiles = (await walkFiles(cardsRoot))
    .filter((file) => imageExtensions.has(extname(file).toLowerCase()))

  const unregisteredCardImages = []
  const magePortraitSides = new Map()
  const nemesisMatSides = new Map()

  for (const file of cardFiles) {
    const relativePath = toPosix(relative(cardsRoot, file))
    const segments = relativePath.split('/')
    if (segments.some((segment) => segment.trim().toLowerCase() === 'first edition')) continue
    if (directImports.has(relativePath.toLowerCase())) continue

    const baseName = basename(file)
    const portraitMatch = baseName.match(/^(.+)\s+(Front|Back)\.[^.]+$/i)

    if (relativePath.includes('/mages/') && portraitMatch) {
      const mageType = slug(portraitMatch[1]).replace(/_(?:beyond_the_breach|the_surface|the_returned)$/, '')
      const sides = magePortraitSides.get(mageType) ?? {}
      sides[portraitMatch[2].toLowerCase()] = relativePath
      magePortraitSides.set(mageType, sides)
      continue
    }

    if (relativePath.includes('/nemesis/') && portraitMatch) {
      const normalizedName = slug(portraitMatch[1]).replace(/_(?:beyond_the_breach|the_surface|the_returned)$/, '')
      const directoryName = slug(segments.at(-2) ?? '').replace(/_(?:beyond_the_breach|the_surface|the_returned)$/, '')
      if (normalizedName === directoryName) {
        const sides = nemesisMatSides.get(normalizedName) ?? {}
        sides[portraitMatch[2].toLowerCase()] = relativePath
        nemesisMatSides.set(normalizedName, sides)
        continue
      }
    }

    if (/\s+back\.[^.]+$/i.test(baseName)) continue
    if (isNonCardAsset(baseName)) continue

    const imageSlug = slug(baseName)
    const wave = relativePath.match(/^wave(\d+)\//i)?.[1]
    const candidates = new Set([imageSlug])
    if (imageSlug.endsWith('_beyond_the_breach')) {
      candidates.add(imageSlug.replace(/_beyond_the_breach$/, '_btb'))
    }
    if (wave) candidates.add(`wave${wave}_${imageSlug}`)
    if ([...candidates].some((candidate) => registeredCards.has(candidate))) continue

    unregisteredCardImages.push({ relativePath, slug: imageSlug })
  }

  const unregisteredMages = []
  for (const [mageType, sides] of [...magePortraitSides.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (registeredMages.has(mageType)) continue
    if (!sides.front || !sides.back) continue
    unregisteredMages.push({ type: mageType, front: sides.front, back: sides.back })
  }

  const unregisteredNemeses = []
  for (const [nemesisType, sides] of [...nemesisMatSides.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (registeredNemeses.has(nemesisType)) continue
    if (!sides.front || !sides.back) continue
    unregisteredNemeses.push({ type: nemesisType, front: sides.front, back: sides.back })
  }

  // Output reports.
  const missingImageCount = missingCardArt.length + missingMageArt.length + missingNemesisArt.length
  console.log('[1] 已注册但缺卡图（卡牌 / 法师 / 天罚）')
  console.log(`    卡牌缺图: ${missingCardArt.length}，法师缺图: ${missingMageArt.length}，天罚案板缺图: ${missingNemesisArt.length}`)
  for (const line of [...missingCardArt, ...missingMageArt, ...missingNemesisArt]) console.log(`    - ${line}`)
  if (missingImageCount === 0) console.log('    PASS：所有已注册卡牌、法师和天罚都有可用的图片导入。')
  console.log('')

  console.log('[2] 缺中文名的卡牌（aeons-end-ui/src/i18n/display.ts 的 cardNamesZh）')
  console.log(`    共 ${missingZhNames.length} 张`)
  for (const cardId of missingZhNames) console.log(`    - ${cardId}`)
  if (missingZhNames.length === 0) console.log('    PASS：所有已注册卡牌都有非空中文名。')
  console.log('')

  console.log('[3] 卡图存在但没有注册的数据文件（仅报告，不计入缺漏退出码）')
  console.log(`    未注册卡图: ${unregisteredCardImages.length}，未注册法师立绘: ${unregisteredMages.length}，未注册天罚案板: ${unregisteredNemeses.length}`)
  for (const entry of unregisteredCardImages) console.log(`    - ${entry.relativePath} -> ${entry.slug}`)
  for (const entry of unregisteredMages) console.log(`    - mage ${entry.type}: ${entry.front} / ${entry.back}`)
  for (const entry of unregisteredNemeses) console.log(`    - nemesis ${entry.type}: ${entry.front} / ${entry.back}`)
  if (unregisteredCardImages.length + unregisteredMages.length + unregisteredNemeses.length === 0) {
    console.log('    PASS：image-database/cards 下没有未注册的图片。')
  }
  console.log('')

  console.log(`汇总：注册卡牌 ${registeredCards.size}，法师 ${registeredMages.size}，天罚 ${registeredNemeses.size}；` +
    `缺图 ${missingImageCount}，缺中文名 ${missingZhNames.length}，未注册图片 ${unregisteredCardImages.length + unregisteredMages.length + unregisteredNemeses.length}。`)

  if (allowMissing) {
    console.log('--allow-missing：仅报告，不因缺漏返回失败退出码。')
    return
  }
  if (missingImageCount > 0 || missingZhNames.length > 0) {
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 2
})
