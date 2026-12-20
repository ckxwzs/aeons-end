import { createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const repositoryRoot = resolve(scriptDirectory, '..')
const generatedImportsFile = resolve(repositoryRoot, 'aeons-end-ui/src/generated-image-imports.ts')
const defaultImageDatabaseRoot = resolve(repositoryRoot, 'image-database')
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif'])
const aspectRatioTolerance = 0.1

const usage = `用法：node scripts/replace-card-images.mjs <汉化卡图目录> [选项]

选项：
  --dry-run                 只检查并列出将替换的卡图，不备份也不修改文件
  --image-database <目录>   使用指定的 image-database 目录（默认：项目根目录下的 image-database）
  -h, --help                显示此说明

先把原图备份到 image-database/.backup/<时间戳>/，再替换原图。
替换完成后运行：cd aeons-end-ui; npm run generate:images`

function parseArguments(argv) {
  const options = {
    inputDirectory: null,
    dryRun: false,
    imageDatabaseRoot: null,
    help: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--dry-run') {
      options.dryRun = true
    } else if (argument === '--help' || argument === '-h') {
      options.help = true
    } else if (argument === '--image-database') {
      const value = argv[index + 1]
      if (!value) throw new Error('--image-database 需要一个目录')
      options.imageDatabaseRoot = resolve(value)
      index += 1
    } else if (argument.startsWith('--')) {
      throw new Error(`未知参数：${argument}`)
    } else if (!options.inputDirectory) {
      options.inputDirectory = resolve(argument)
    } else {
      throw new Error(`多余的参数：${argument}`)
    }
  }
  if (!options.help && !options.inputDirectory) throw new Error('缺少汉化卡图目录')
  return options
}

function rerootToImageDatabase(resolvedPath, imageDatabaseRoot) {
  const normalized = resolvedPath.replaceAll('\\', '/')
  const marker = '/image-database/'
  const markerIndex = normalized.toLowerCase().lastIndexOf(marker)
  if (markerIndex === -1) {
    throw new Error(`图片路径不在 image-database 目录内：${resolvedPath}`)
  }
  return resolve(imageDatabaseRoot, normalized.slice(markerIndex + marker.length))
}

async function loadCardTargets(imageDatabaseRoot) {
  const source = await readFile(generatedImportsFile, 'utf8')
  const imports = new Map()
  for (const match of source.matchAll(/import\s+(\w+)\s+from\s+(["'])(.+?)\2/g)) {
    imports.set(match[1], match[3])
  }
  const block = source.match(/export\s+const\s+CARD_IMAGE_IMPORTS[^=]*=\s*\{([\s\S]*?)\}/)
  if (!block) throw new Error('generated-image-imports.ts 中没有找到 CARD_IMAGE_IMPORTS')

  const uiSourceRoot = dirname(generatedImportsFile)
  const targets = []
  const seen = new Set()
  for (const match of block[1].matchAll(/(\w+)\s*:\s*(\w+)/g)) {
    const cardId = match[1]
    const identifier = match[2]
    if (seen.has(cardId)) continue
    const importPath = imports.get(identifier)
    if (!importPath) {
      throw new Error(`CARD_IMAGE_IMPORTS.${cardId} 引用了不存在的导入 ${identifier}`)
    }
    const resolved = resolve(uiSourceRoot, importPath)
    const targetPath = imageDatabaseRoot
      ? rerootToImageDatabase(resolved, imageDatabaseRoot)
      : resolved
    seen.add(cardId)
    targets.push({ cardId, targetPath })
  }
  if (targets.length === 0) throw new Error('CARD_IMAGE_IMPORTS 为空')
  return targets
}

function normalizeName(value) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2019']/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
}

function splitSide(stem) {
  const match = stem.match(/^(.*?)[\s_-]+(front|back)$/i)
  if (!match || !match[1].trim()) return { base: stem, side: null }
  return { base: match[1].trim(), side: match[2].toLowerCase() }
}

function stripAeonsEndSuffix(value) {
  return value.replace(/\s*\(\s*aeon['’]?s\s+end\s*\)\s*$/i, '').trim()
}

function addToIndex(index, key, entry) {
  if (!key) return
  const entries = index.get(key)
  if (entries) {
    if (!entries.includes(entry)) entries.push(entry)
  } else {
    index.set(key, [entry])
  }
}

function buildIndexes(targets) {
  const indexes = {
    idIndex: new Map(),
    rawIndex: new Map(),
    nameIndex: new Map(),
  }
  for (const target of targets) {
    const stem = basename(target.targetPath, extname(target.targetPath))
    const sideInfo = splitSide(stem)
    const cleanName = stripAeonsEndSuffix(sideInfo.base)
    const entry = {
      cardId: target.cardId,
      targetPath: target.targetPath,
      stem,
      side: sideInfo.side,
      cleanName,
    }
    indexes.idIndex.set(target.cardId.toLowerCase(), entry)
    addToIndex(indexes.rawIndex, normalizeName(stem), entry)
    addToIndex(indexes.nameIndex, normalizeName(cleanName), entry)
  }
  return indexes
}

function describeCandidates(candidates, imageDatabaseRoot) {
  return candidates
    .map((entry) => `${entry.cardId}（${relative(imageDatabaseRoot, entry.targetPath).replaceAll('\\', '/')}）`)
    .join('、')
}

function resolveInputMatch(fileName, indexes, imageDatabaseRoot) {
  const stem = basename(fileName, extname(fileName))
  const sideInfo = splitSide(stem)
  const fullIdEntry = indexes.idIndex.get(stem.toLowerCase())
  if (fullIdEntry) {
    if (sideInfo.side === 'back') {
      return { kind: 'rejected', reason: '卡牌只替换正面图片，不支持 Back（背面）文件' }
    }
    return { kind: 'matched', entry: fullIdEntry, inputSide: sideInfo.side }
  }

  const baseIdEntry = indexes.idIndex.get(sideInfo.base.toLowerCase())
  if (baseIdEntry) {
    if (sideInfo.side === 'back') {
      return { kind: 'rejected', reason: '卡牌只替换正面图片，不支持 Back（背面）文件' }
    }
    return { kind: 'matched', entry: baseIdEntry, inputSide: sideInfo.side }
  }

  const rawStemName = normalizeName(stem)
  const cleanName = stripAeonsEndSuffix(sideInfo.base)
  const cleanStemName = normalizeName(cleanName)
  if (rawStemName !== cleanStemName) {
    const rawCandidates = indexes.rawIndex.get(rawStemName)
    if (rawCandidates?.length === 1) {
      return checkSide(rawCandidates[0], sideInfo.side, imageDatabaseRoot)
    }
    if (rawCandidates && rawCandidates.length > 1) {
      return { kind: 'ambiguous', candidates: rawCandidates }
    }
  }

  let nameCandidates = indexes.nameIndex.get(cleanStemName) ?? []
  if (nameCandidates.length > 1 && sideInfo.side) {
    const sideFiltered = nameCandidates.filter((entry) => entry.side === sideInfo.side)
    if (sideFiltered.length === 1) nameCandidates = sideFiltered
  }
  if (nameCandidates.length > 1 && /\(\s*aeon['’]?s\s+end\s*\)/i.test(stem)) {
    const decorated = nameCandidates.filter((entry) => /\(\s*aeon['’]?s\s+end\s*\)/i.test(entry.stem))
    if (decorated.length === 1) nameCandidates = decorated
  }
  if (nameCandidates.length === 1) {
    return checkSide(nameCandidates[0], sideInfo.side, imageDatabaseRoot)
  }
  if (nameCandidates.length > 1) {
    return { kind: 'ambiguous', candidates: nameCandidates }
  }

  return { kind: 'unmatched' }
}

function checkSide(entry, inputSide, imageDatabaseRoot) {
  if (inputSide === 'back' || entry.side === 'back') {
    return {
      kind: 'rejected',
      reason: `卡牌只替换正面图片，不支持 Back（背面）文件（匹配到 ${entry.cardId}）`,
    }
  }
  if (entry.side && inputSide !== entry.side) {
    const suggested = `${entry.cleanName} ${entry.side === 'front' ? 'Front' : 'Back'}${extname(entry.targetPath)}`
    return {
      kind: 'rejected',
      reason: `原图文件名带正/背面标记，请在文件名中带上 Front（例如 ${suggested}）或直接用卡牌 ID ${entry.cardId}${extname(entry.targetPath)}`,
    }
  }
  return { kind: 'matched', entry, inputSide }
}

async function walkInputFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  const ignored = []
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const entryPath = resolve(directory, entry.name)
    if (entry.isDirectory()) {
      const nested = await walkInputFiles(entryPath)
      files.push(...nested.files)
      ignored.push(...nested.ignored)
    } else if (imageExtensions.has(extname(entry.name).toLowerCase())) {
      files.push(entryPath)
    } else {
      ignored.push(entryPath)
    }
  }
  return { files, ignored }
}

function readImageSize(buffer) {
  if (
    buffer.length >= 24
    && buffer[0] === 0x89
    && buffer[1] === 0x50
    && buffer[2] === 0x4e
    && buffer[3] === 0x47
  ) {
    return { format: 'png', width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }

  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 3 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1
        continue
      }
      while (offset < buffer.length && buffer[offset] === 0xff) offset += 1
      if (offset >= buffer.length) break
      const marker = buffer[offset]
      offset += 1
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
      if (marker === 0xd9 || marker === 0xda) break
      if (offset + 2 > buffer.length) break
      const segmentLength = buffer.readUInt16BE(offset)
      if (segmentLength < 2) break
      const isStartOfFrame = marker >= 0xc0
        && marker <= 0xcf
        && marker !== 0xc4
        && marker !== 0xc8
        && marker !== 0xcc
      if (isStartOfFrame && offset + 7 <= buffer.length) {
        return {
          format: 'jpeg',
          height: buffer.readUInt16BE(offset + 3),
          width: buffer.readUInt16BE(offset + 5),
        }
      }
      offset += segmentLength
    }
  }

  if (
    buffer.length >= 30
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const fourcc = buffer.toString('ascii', 12, 16)
    if (fourcc === 'VP8X') {
      return {
        format: 'webp',
        width: 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16)),
        height: 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16)),
      }
    }
    if (fourcc === 'VP8 ') {
      const start = buffer.indexOf(Buffer.from([0x9d, 0x01, 0x2a]), 20)
      if (start !== -1 && start + 6 < buffer.length) {
        return {
          format: 'webp',
          width: buffer.readUInt16LE(start + 3) & 0x3fff,
          height: buffer.readUInt16LE(start + 5) & 0x3fff,
        }
      }
    }
    if (fourcc === 'VP8L' && buffer[20] === 0x2f) {
      const bits = buffer.readUInt32LE(21)
      return {
        format: 'webp',
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      }
    }
  }

  if (
    buffer.length >= 10
    && (buffer.toString('ascii', 0, 6) === 'GIF87a' || buffer.toString('ascii', 0, 6) === 'GIF89a')
  ) {
    return {
      format: 'gif',
      width: buffer.readUInt16LE(6),
      height: buffer.readUInt16LE(8),
    }
  }

  const ispeIndex = buffer.indexOf('ispe', 0, 'ascii')
  if (ispeIndex !== -1 && ispeIndex >= 4 && ispeIndex + 16 <= buffer.length) {
    return {
      format: 'avif',
      width: buffer.readUInt32BE(ispeIndex + 8),
      height: buffer.readUInt32BE(ispeIndex + 12),
    }
  }

  return null
}

function formatSize(size) {
  return `${size.width}x${size.height}`
}

function formatRatio(size) {
  if (!size.height) return '?'
  return (size.width / size.height).toFixed(3)
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

function formatTimestamp(date) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

async function chooseBackupDirectory(imageDatabaseRoot) {
  const baseName = formatTimestamp(new Date())
  for (let suffix = 1; ; suffix += 1) {
    const name = suffix === 1 ? baseName : `${baseName}-${suffix}`
    const directory = resolve(imageDatabaseRoot, '.backup', name)
    try {
      await stat(directory)
    } catch (error) {
      if (error?.code === 'ENOENT') return directory
      throw error
    }
  }
}

function printSkipped(label, items, formatter) {
  if (items.length === 0) return
  console.log(`\n${label}（${items.length}）：`)
  for (const item of items) console.log(`  - ${formatter(item)}`)
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  if (options.help) {
    console.log(usage)
    return
  }

  const imageDatabaseRoot = options.imageDatabaseRoot ?? defaultImageDatabaseRoot
  const inputDirectory = options.inputDirectory
  const inputStats = await stat(inputDirectory).catch(() => null)
  if (!inputStats?.isDirectory()) throw new Error(`找不到汉化卡图目录：${inputDirectory}`)

  const targets = await loadCardTargets(options.imageDatabaseRoot ? imageDatabaseRoot : null)
  const indexes = buildIndexes(targets)
  const { files, ignored } = await walkInputFiles(inputDirectory)

  const unmatched = []
  const ambiguous = []
  const rejected = []
  const matched = []

  for (const file of files) {
    const result = resolveInputMatch(file, indexes, imageDatabaseRoot)
    if (result.kind === 'unmatched') {
      unmatched.push(file)
    } else if (result.kind === 'ambiguous') {
      ambiguous.push({
        file,
        candidates: result.candidates,
      })
    } else if (result.kind === 'rejected') {
      rejected.push({ file, reason: result.reason })
    } else {
      matched.push({ file, entry: result.entry })
    }
  }

  const grouped = new Map()
  for (const item of matched) {
    const group = grouped.get(item.entry.cardId)
    if (group) group.push(item)
    else grouped.set(item.entry.cardId, [item])
  }

  const conflicts = []
  const uniqueMatched = []
  for (const [cardId, group] of grouped) {
    if (group.length > 1) {
      conflicts.push({ cardId, files: group.map((item) => item.file) })
    } else {
      uniqueMatched.push(group[0])
    }
  }

  const planned = []
  const unchanged = []
  const anomalies = []

  for (const item of uniqueMatched) {
    const { file, entry } = item
    let targetStats
    try {
      targetStats = await stat(entry.targetPath)
    } catch (error) {
      if (error?.code === 'ENOENT') {
        rejected.push({
          file,
          reason: `目标原图不存在：${relative(imageDatabaseRoot, entry.targetPath).replaceAll('\\', '/')}`,
        })
        continue
      }
      throw error
    }
    if (!targetStats.isFile()) {
      rejected.push({
        file,
        reason: `目标不是文件：${relative(imageDatabaseRoot, entry.targetPath).replaceAll('\\', '/')}`,
      })
      continue
    }

    const [inputBuffer, targetBuffer] = await Promise.all([readFile(file), readFile(entry.targetPath)])
    const inputSize = readImageSize(inputBuffer)
    const targetSize = readImageSize(targetBuffer)
    if (!inputSize) {
      anomalies.push({
        file,
        cardId: entry.cardId,
        reason: '无法识别输入图片的尺寸或格式（支持 jpg/png/webp/avif/gif）',
      })
      continue
    }
    if (!targetSize) {
      anomalies.push({
        file,
        cardId: entry.cardId,
        reason: `无法识别原图尺寸：${basename(entry.targetPath)}`,
      })
      continue
    }

    const ratioDifference = Math.abs(
      (inputSize.width / inputSize.height) / (targetSize.width / targetSize.height) - 1,
    )
    if (ratioDifference > aspectRatioTolerance) {
      anomalies.push({
        file,
        cardId: entry.cardId,
        reason: `尺寸比例异常：输入 ${formatSize(inputSize)}（比例 ${formatRatio(inputSize)}），原图 ${formatSize(targetSize)}（比例 ${formatRatio(targetSize)}）`,
      })
      continue
    }

    const inputHash = sha256(inputBuffer)
    const targetHash = sha256(targetBuffer)
    if (inputHash === targetHash) {
      unchanged.push({ file, cardId: entry.cardId })
      continue
    }

    const relativeTarget = relative(imageDatabaseRoot, entry.targetPath)
    if (relativeTarget.startsWith('..') || relativeTarget.startsWith(sep) || relativeTarget === '') {
      rejected.push({
        file,
        reason: `目标路径不在 image-database 目录内：${entry.targetPath}`,
      })
      continue
    }

    planned.push({
      file,
      entry,
      relativeTarget,
      inputHash,
      targetHash,
      inputSize,
      targetSize,
      extensionMismatch: extname(file).toLowerCase() !== extname(entry.targetPath).toLowerCase(),
    })
  }

  const formatTarget = (item) => `${item.entry.cardId} ← ${item.file} → ${relative(imageDatabaseRoot, item.entry.targetPath).replaceAll('\\', '/')}`

  if (options.dryRun) {
    console.log('模式：--dry-run（不会创建备份，也不会修改任何文件）')
    if (planned.length > 0) {
      console.log(`\n将替换（${planned.length}）：`)
      for (const item of planned) console.log(`  - ${formatTarget(item)}`)
      const mismatched = planned.filter((item) => item.extensionMismatch)
      if (mismatched.length > 0) {
        console.log(`\n注意：以下输入文件扩展名与原图不一致，正式执行时会原样写入并按原扩展名保存：`)
        for (const item of mismatched) {
          console.log(`  - ${item.file}（原图 ${basename(item.entry.targetPath)}）`)
        }
      }
    } else {
      console.log('\n没有可替换的卡图。')
    }
  } else if (planned.length > 0) {
    const backupDirectory = await chooseBackupDirectory(imageDatabaseRoot)
    const manifestEntries = []
    for (const item of planned) {
      const backupPath = resolve(backupDirectory, item.relativeTarget)
      await mkdir(dirname(backupPath), { recursive: true })
      await copyFile(item.entry.targetPath, backupPath, fsConstants.COPYFILE_EXCL)
      manifestEntries.push({
        cardId: item.entry.cardId,
        source: item.file,
        target: item.relativeTarget.replaceAll('\\', '/'),
        backup: relative(backupDirectory, backupPath).replaceAll('\\', '/'),
        sha256Before: item.targetHash,
        sha256After: item.inputHash,
        originalSize: formatSize(item.targetSize),
        newSize: formatSize(item.inputSize),
      })
    }
    await writeFile(
      resolve(backupDirectory, 'manifest.json'),
      `${JSON.stringify({
        createdAt: new Date().toISOString(),
        imageDatabase: imageDatabaseRoot,
        entries: manifestEntries,
      }, null, 2)}\n`,
      'utf8',
    )

    for (const item of planned) {
      const temporaryPath = `${item.entry.targetPath}.replace-tmp-${process.pid}`
      try {
        await copyFile(item.file, temporaryPath)
        await rename(temporaryPath, item.entry.targetPath)
      } catch (error) {
        await rm(temporaryPath, { force: true }).catch(() => {})
        throw error
      }
      const writtenHash = sha256(await readFile(item.entry.targetPath))
      if (writtenHash !== item.inputHash) {
        throw new Error(`替换后校验失败：${item.entry.targetPath}`)
      }
    }

    console.log(`已备份原图到：${backupDirectory}`)
    console.log(`\n已替换（${planned.length}）：`)
    for (const item of planned) console.log(`  - ${formatTarget(item)}`)
    const mismatched = planned.filter((item) => item.extensionMismatch)
    if (mismatched.length > 0) {
      console.log('\n注意：以下输入文件扩展名与原图不一致，已按原扩展名保存：')
      for (const item of mismatched) {
        console.log(`  - ${item.file}（原图 ${basename(item.entry.targetPath)}）`)
      }
    }
  } else {
    console.log('没有可替换的卡图，未创建备份，也未修改任何文件。')
  }

  if (unchanged.length > 0) {
    console.log(`\n内容相同、无需替换（${unchanged.length}）：`)
    for (const item of unchanged) console.log(`  - ${item.cardId} ← ${item.file}`)
  }

  printSkipped('匹配到多张同名卡牌，请改用卡牌 ID 或完整文件名', ambiguous, (item) => {
    return `${item.file} → ${describeCandidates(item.candidates, imageDatabaseRoot)}`
  })
  printSkipped('同名卡图冲突，已全部跳过', conflicts, (item) => {
    return `${item.cardId}：${item.files.join('、')}`
  })
  printSkipped('尺寸比例异常或无法读取，已跳过', anomalies, (item) => {
    return `${item.file}（${item.cardId}）：${item.reason}`
  })
  printSkipped('未匹配到卡牌，已跳过', unmatched, (item) => item)
  printSkipped('其他跳过', rejected, (item) => `${item.file}：${item.reason}`)
  if (ignored.length > 0) {
    printSkipped('忽略的非图片文件', ignored, (item) => item)
  }

  console.log('\n下一步：运行下列命令重建图片导入映射和缩略图（会重新生成 card-thumbs）：')
  console.log('  cd aeons-end-ui')
  console.log('  npm run generate:images')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
