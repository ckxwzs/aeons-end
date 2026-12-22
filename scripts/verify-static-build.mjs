import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(scriptDirectory, '..')
const args = process.argv.slice(2)
const pagesMode = args.includes('--pages')
const distRoot = resolve(projectRoot, pagesMode ? 'aeons-end-ui/dist-pages' : 'aeons-end-ui/dist-static')
const positionalVersion = args.find(arg => !arg.startsWith('--'))
const expectedVersion = positionalVersion || process.env.VITE_GAME_VERSION || 'preview-15'
const textExtensions = new Set(['.html', '.js', '.css', '.json', '.mjs', '.cjs', '.txt', '.ts'])
const forbiddenSnippets = [
  'ws://',
  'wss://',
  '127.0.0.1',
  'localhost',
  'sourceMappingURL',
  'card_review',
  'card-review',
  'D:/UserData',
  'D:\\UserData',
  'C:/Users',
  'C:\\Users',
]
const errors = []
const notes = []

function fail(message) {
  errors.push(message)
}

function walk(directory) {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...walk(absolute))
    else if (entry.isFile()) files.push(absolute)
  }
  return files
}

if (!existsSync(distRoot)) {
  console.error(`Missing static build output: ${distRoot}`)
  process.exit(1)
}

const files = walk(distRoot)
const relativeFiles = files.map(file => relative(distRoot, file).split(sep).join('/')).sort()

for (const path of relativeFiles) {
  if (path.endsWith('.map')) fail(`Source map found: ${path}`)
  if (/(^|\/)(DebugPanel|DebugCardPicker|DebugDeckOrderModal|DebugCardToolbar|UiGallery|SubBoardLayoutEditor)-[^/]*\.js$/.test(path)) {
    fail(`Development module bundled: ${path}`)
  }
}

const onlineRoomChunks = relativeFiles.filter(path => /^assets\/OnlineRoom-[^/]+\.js$/.test(path))
const onlineBoardChunks = relativeFiles.filter(path => /^assets\/OnlineBoard-[^/]+\.js$/.test(path))
if (onlineRoomChunks.length === 0) fail('No lazy OnlineRoom chunk found')
if (onlineBoardChunks.length === 0) fail('No lazy OnlineBoard chunk found')

const requiredFiles = pagesMode
  ? ['index.html', 'version.json', '.nojekyll']
  : ['index.html', 'version.json', '_headers', 'vercel.json']
for (const required of requiredFiles) {
  if (!relativeFiles.includes(required)) fail(`Missing required static file: ${required}`)
}

const indexPath = join(distRoot, 'index.html')
const indexHtml = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : ''
if (pagesMode) {
  if (indexHtml && !/(src|href)="\.\/assets\//.test(indexHtml)) fail('Pages index.html does not use relative ./assets/ URLs')
  if (indexHtml && /(src|href)="\/assets\//.test(indexHtml)) fail('Pages index.html uses root-path /assets/ URLs instead of a subpath-safe base')
} else {
  if (indexHtml && !/(src|href)="\/assets\//.test(indexHtml)) fail('index.html does not use root-path /assets/ URLs')
  if (indexHtml && /(src|href)="(?:\.\/)?assets\//.test(indexHtml)) fail('index.html uses relative asset paths instead of root paths')
}
const eagerOnlineChunks = [...onlineRoomChunks, ...onlineBoardChunks]
for (const chunk of eagerOnlineChunks) {
  const name = chunk.split('/').pop()
  if (name && indexHtml.includes(name)) fail(`Online chunk must be lazy-loaded, not preloaded: ${chunk}`)
}

const versionPath = join(distRoot, 'version.json')
if (existsSync(versionPath)) {
  try {
    const manifest = JSON.parse(readFileSync(versionPath, 'utf8'))
    if (manifest.version !== expectedVersion) {
      fail(`version.json version ${JSON.stringify(manifest.version)} does not match expected ${expectedVersion}`)
    }
    if (manifest.mode !== 'static') fail('version.json mode must be "static"')
    notes.push(`version.json version=${manifest.version} builtAt=${manifest.builtAt ?? 'unknown'}`)
  } catch (error) {
    fail(`version.json is not valid JSON: ${error.message}`)
  }
}

if (!pagesMode) {
  const headersPath = join(distRoot, '_headers')
  if (existsSync(headersPath)) {
    const headers = readFileSync(headersPath, 'utf8')
    for (const snippet of ['/index.html', '/version.json', '/assets/*', 'no-cache', 'immutable']) {
      if (!headers.includes(snippet)) fail(`_headers is missing cache rule: ${snippet}`)
    }
  }
  const vercelPath = join(distRoot, 'vercel.json')
  if (existsSync(vercelPath)) {
    try {
      const vercel = JSON.parse(readFileSync(vercelPath, 'utf8'))
      if (!Array.isArray(vercel.headers) || vercel.headers.length < 3) fail('vercel.json is missing cache headers')
    } catch (error) {
      fail(`vercel.json is not valid JSON: ${error.message}`)
    }
  }
}

const assetReferences = new Set()
if (pagesMode) {
  for (const match of indexHtml.matchAll(/(?:src|href)="(?:\.\/)?(assets\/[^"]+)"/g)) {
    assetReferences.add(match[1])
  }
} else {
  for (const match of indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    assetReferences.add(match[1].slice(1))
  }
}
for (const match of indexHtml.matchAll(/(?:src|href)="(?:\/|\.\/)?(version\.json[^"]*)"/g)) {
  assetReferences.add(match[1].split('?')[0])
}
for (const asset of assetReferences) {
  if (!relativeFiles.includes(asset)) fail(`index.html references missing asset: ${asset}`)
}

let scanned = 0
for (const file of files) {
  const extension = extname(file).toLowerCase()
  if (!textExtensions.has(extension)) continue
  scanned += 1
  const text = readFileSync(file, 'utf8')
  for (const snippet of forbiddenSnippets) {
    if (text.includes(snippet)) {
      fail(`Forbidden text "${snippet}" in ${relative(path.dirname(file), file).split(sep).join('/')}`)
    }
  }
  if (/(^|[^0-9])127\.\d{1,3}\.\d{1,3}\.\d{1,3}([^0-9]|$)/.test(text)) {
    fail(`Loopback IPv4 address in ${relative(path.dirname(file), file).split(sep).join('/')}`)
  }
  if (/(^|[^0-9a-f:])::1([^0-9a-f:]|$)/i.test(text)) {
    fail(`Loopback IPv6 address in ${relative(path.dirname(file), file).split(sep).join('/')}`)
  }
}

if (!relativeFiles.some(path => path.startsWith('assets/') && path.endsWith('.js'))) fail('No built JavaScript assets found')

const totalBytes = files.reduce((sum, file) => sum + statSync(file).size, 0)
notes.push(`mode=${pagesMode ? 'pages' : 'static'}`)
notes.push(`lazyOnline=${onlineRoomChunks.length + onlineBoardChunks.length}`)
notes.push(`files=${files.length} scannedText=${scanned} totalMiB=${(totalBytes / 1048576).toFixed(1)}`)

if (errors.length > 0) {
  console.error(`Static release verification failed (${errors.length}):`)
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}

console.log(`Static release verification passed: ${notes.join('; ')}`)
