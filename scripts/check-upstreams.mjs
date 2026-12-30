#!/usr/bin/env node
/**
 * scripts/check-upstreams.mjs — P1 上游巡检（只读发现与提醒，不写仓库任何文件）
 *
 * 用法：
 *   node scripts/check-upstreams.mjs --check [--upstream <id>] [--out <dir>] [--fixture <dir>] [--json]
 *   node scripts/check-upstreams.mjs --merge-parallax <tag>
 *
 * --check：读 upstream.lock.json（--fixture 时读夹具 lock），对每个条目取"当前最新"并与
 *          lock 基线比较，生成 Markdown 报告（stdout；--out 时另写 <out>/upstream-report.md）。
 *          退出码恒 0（用法错误除外）；429/403 退避后仍失败 → 条目标 not-checked，
 *          报告写明"本次未巡检"，不静默成功。
 * --json：在 stdout 末尾追加一行结构化 JSON；--out 时另写 <out>/upstream-report.md 与 <out>/upstream-report.json。
 * --fixture <dir>：夹具模式，完全不联网；从 <dir>/<id>/{releases,tags,commits-<n>,license,npm}.json 读取。
 * --merge-parallax <tag>：仅供 upstream-watch workflow Job 2：先 `git rev-parse --verify <tag>`，
 *          再 `git merge --no-ff --no-commit <tag>`；输出 CLEAN / CONFLICT <files…> / ERROR <msg>；
 *          退出码 0 / 2 / 1；冲突时 `git merge --abort`。只调用 git，不调用任何上游脚本。
 *
 * 导出：checkUpstreams / renderReport / sha256Hex / parseArgs /
 *       makeFixtureFetch / sanitizeUntrusted（后两个为测试辅助）。
 *
 * Node >= 20；ESM；零第三方依赖（内置 fetch / node:crypto / node:child_process）。
 * 上游 changelog / 标题只作不可信文本处理（sanitizeUntrusted 去除反引号与 < / >），
 * 不 eval、不渲染 HTML、不执行上游脚本。
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const GITHUB_API = 'https://api.github.com'
const NPM_REGISTRY = 'https://registry.npmjs.org'
const GITHUB_API_VERSION = '2022-11-28'
const USER_AGENT = 'upstream-watch-script (dsh-parallax-architect)'

/**
 * 原始字节 sha256（十六进制小写）。
 */
export function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

/** 去除 BOM 与 \r，再算 sha256（与 check-licenses 的规范化口径一致）。 */
function sha256Normalized(text) {
  return sha256Hex(text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'))
}

/**
 * 不可信文本消毒：去除反引号与 < / >，并把行首/空白后的 @ 换成全角（上游 changelog /
 * 标题只作纯文本引用；Issue 正文里的 @xxx 会触发 GitHub 用户提及）。
 */
export function sanitizeUntrusted(text) {
  if (typeof text !== 'string') return ''
  return text.replace(/[<>`]/g, '').replace(/(^|\s)@/g, '$1＠')
}

function shortSha(sha) {
  return typeof sha === 'string' && sha.length > 12 ? sha.slice(0, 12) : sha
}

function compareUrl(repo, oldRef, newRef) {
  if (!repo || !oldRef || !newRef) return null
  return 'https://github.com/' + repo + '/compare/' + oldRef + '...' + newRef
}

function earliestCommit(list) {
  if (!Array.isArray(list) || list.length === 0) return null
  return list.reduce((a, b) => {
    const ta = a && a.commit && a.commit.author ? Date.parse(a.commit.author.date) : 0
    const tb = b && b.commit && b.commit.author ? Date.parse(b.commit.author.date) : 0
    return tb > ta ? b : a
  })
}

function latestReleaseIncludingPrerelease(list) {
  if (!Array.isArray(list)) return null
  return list.find(r => r && (r.prerelease || !r.draft)) || list[0] || null
}

// ---------------------------------------------------------------------------
// 请求封装：GitHub 头、429/403 退避（最多 2 次）、夹具模式
// ---------------------------------------------------------------------------

function githubHeaders() {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
    'User-Agent': USER_AGENT
  }
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  if (token) headers.Authorization = 'Bearer ' + token
  return headers
}

/**
 * 带退避的 fetch：429/403 按 retry-after（缺省 30s）重试至多 2 次；
 * 仍失败返回 null（调用方标 not-checked，不静默成功）。
 */
async function fetchWithRetry(url, headers, fetchImpl, sleep) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let res
    try {
      res = await fetchImpl(url, { headers })
    } catch {
      return null
    }
    if (res.status !== 429 && res.status !== 403) return res
    if (attempt === 2) return res
    const ra = res.headers && res.headers.get ? res.headers.get('retry-after') : null
    const delay = ra && Number.isFinite(Number(ra)) && Number(ra) >= 0 ? Number(ra) * 1000 : 30000
    await sleep(delay)
  }
  return null
}

/**
 * 夹具模式 fetch 工厂：从 <dir>/<id>/<name>.json 读取预置响应。
 * URL → 文件的映射按 lock 反查：GitHub URL 用 /repos/<owner>/<repo>/... 与 lock 的
 * `repo` 匹配；npm URL 用包名与 `track.npmPackage` 匹配；commits 请求按 `track.paths`
 * 下标取 commits-<i>.json。文件内容为 {"__status":200,"__text":"...","__headers":{...}}
 * （或直接是上游 JSON，视为 200）。缺文件视为 404。
 * 返回 { fetch, calls }（calls 记录 URL 便于测试断言）。
 */
export function makeFixtureFetch(fixtureDir, lock) {
  const upstreams = (lock && lock.upstreams ? lock.upstreams : []).slice()
  const byRepo = new Map(upstreams.filter(u => u.repo).map(u => [u.repo, u]))
  const calls = []
  const fetch = async (url) => {
    calls.push(String(url))
    let parsed
    try {
      parsed = new URL(String(url))
    } catch {
      return fixtureResponse(404, '')
    }
    const sp = parsed.searchParams
    let u = null
    let name = null
    if (parsed.origin === GITHUB_API) {
      const segs = parsed.pathname.split('/').filter(Boolean)
      if (segs[0] === 'repos' && segs.length >= 3) {
        u = byRepo.get(decodeURIComponent(segs[1]) + '/' + decodeURIComponent(segs[2])) || null
        const last = segs[segs.length - 1]
        if (last === 'releases') name = 'releases.json'
        else if (last === 'tags') name = 'tags.json'
        else if (last === 'commits') {
          const path = sp.get('path') || ''
          const paths = (u && u.track && u.track.paths) || []
          const idx = paths.indexOf(path)
          name = 'commits-' + (idx >= 0 ? idx : 0) + '.json'
        } else if (last === 'LICENSE') name = 'license.json'
      }
    } else if (parsed.origin === NPM_REGISTRY) {
      const segs = parsed.pathname.split('/').filter(Boolean)
      const pkg = decodeURIComponent(segs[0] || '')
      u = upstreams.find(x => x.track && x.track.npmPackage === pkg) || null
      name = 'npm.json'
    }
    if (!u || !name) return fixtureResponse(404, '')
    const file = join(fixtureDir, u.id, name)
    let raw
    try {
      raw = readFileSync(file, 'utf8')
    } catch {
      return fixtureResponse(404, '')
    }
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      return fixtureResponse(500, '')
    }
    if (body && typeof body === 'object' && !Array.isArray(body) && '__status' in body) {
      const headers = {}
      if (body.__headers) for (const [k, v] of Object.entries(body.__headers)) headers[k] = v
      return { status: body.__status, ok: body.__status < 400, headers: { get: k => headers[k] ?? null }, text: async () => body.__text ?? '' }
    }
    return fixtureResponse(200, raw)
  }
  return { fetch, calls }
}

function fixtureResponse(status, text) {
  return { status, ok: status < 400, headers: { get: () => null }, text: async () => text }
}

// ---------------------------------------------------------------------------
// lock 读取与单条目巡检
// ---------------------------------------------------------------------------

function readLock(lockPath) {
  let raw
  try {
    raw = readFileSync(lockPath, 'utf8')
  } catch (err) {
    throw new Error('cannot read lock file ' + lockPath + ': ' + err.message)
  }
  const lock = JSON.parse(raw)
  if (!lock || !Array.isArray(lock.upstreams)) {
    throw new Error('invalid lock file: missing upstreams array')
  }
  return lock
}

function markNotChecked(e, why) {
  e.status = 'not-checked'
  e.note = (e.note ? e.note + ' ' : '') + '本次未巡检：' + why
  e.licenseCheck = { status: 'LICENSE-UNAVAILABLE', detail: '本次未巡检（' + why + '），未取得 LICENSE 原文' }
}

function normalizeLicenseBody(res) {
  return res.text()
}

async function checkLicense(e, repo, fetchFn, headers, sleep) {
  const url = GITHUB_API + '/repos/' + repo + '/contents/LICENSE'
  const res = await fetchWithRetry(url, { ...headers, Accept: 'application/vnd.github.raw' }, fetchFn, sleep)
  if (!res) {
    markNotChecked(e, '上游请求持续失败（429/403）')
    return
  }
  if (res.status === 404) {
    e.licenseCheck = { status: 'LICENSE-UNAVAILABLE', detail: '上游 LICENSE 404（私有仓库或无此文件）' }
    e.licenseRemoteSha256 = null
    return
  }
  if (res.status !== 200) {
    e.licenseCheck = { status: 'LICENSE-UNAVAILABLE', detail: '上游 LICENSE 请求失败（HTTP ' + res.status + '）' }
    e.licenseRemoteSha256 = null
    return
  }
  const body = await normalizeLicenseBody(res)
  const rawSha = sha256Hex(body)
  const normSha = sha256Normalized(body)
  e.licenseRemoteSha256 = rawSha
  const expected = e.licenseSha256
  if (rawSha === expected || normSha === expected) {
    e.licenseCheck = { status: 'unchanged', detail: '与 lock licenseSha256 一致' }
  } else {
    e.licenseCheck = {
      status: 'LICENSE-CHANGED',
      detail: '与 lock licenseSha256 不一致（remote sha256=' + rawSha + '，lock=' + expected + '）'
    }
  }
  if (e.licenseFile) {
    try {
      const local = readFileSync(resolve(process.cwd(), 'LICENSES', e.licenseFile), 'utf8')
      const localSha = sha256Normalized(local)
      e.licenseLocalSha256 = localSha
      if (localSha !== expected) {
        e.licenseCheck = {
          ...e.licenseCheck,
          status: 'LICENSE-CHANGED',
          detail: e.licenseCheck.detail + '；本地 LICENSES/' + e.licenseFile + ' 与 lock 哈希不一致'
        }
      } else if (e.licenseCheck.status === 'LICENSE-CHANGED') {
        e.licenseCheck.detail += '；本地 LICENSES/' + e.licenseFile + ' 仍与 lock 一致'
      }
    } catch {
      e.licenseCheck = {
        ...e.licenseCheck,
        detail: e.licenseCheck.detail + '；本地 LICENSES/' + e.licenseFile + ' 缺失，无法比对'
      }
    }
  }
}

async function checkEntry(e, u, fetchFn, headers, sleep) {
  const track = u.track
  const kind = track.kind
  const repo = u.repo || track.repo
  const ref = track.ref || 'main'

  if (kind === 'releases' || kind === 'releases+path-commits') {
    const res = await fetchWithRetry(GITHUB_API + '/repos/' + repo + '/releases?per_page=5', headers, fetchFn, sleep)
    if (!res) return markNotChecked(e, '上游请求持续失败（429/403）')
    const releases = res.status === 200 ? await safeJson(res) : null
    if (!releases) {
      if (res.status === 404) {
        e.status = 'upstream-unavailable'
        e.note = (e.note ? e.note + ' ' : '') + '上游 releases API 404'
        e.licenseCheck = { status: 'LICENSE-UNAVAILABLE', detail: '上游不可用（releases API 404），未巡检 LICENSE' }
        return
      }
      return markNotChecked(e, 'releases API 返回 HTTP ' + res.status)
    }
    const rel = latestReleaseIncludingPrerelease(releases)
    if (rel) {
      e.release = { tag: rel.tag_name, name: rel.name || rel.tag_name, publishedAt: rel.published_at, prerelease: !!rel.prerelease, url: rel.html_url }
      e.currentTag = rel.tag_name
      e.currentCommit = rel.target_commitish || null
    }
    const resTags = await fetchWithRetry(GITHUB_API + '/repos/' + repo + '/tags?per_page=5', headers, fetchFn, sleep)
    if (!resTags) return markNotChecked(e, '上游请求持续失败（429/403）')
    const tags = resTags.status === 200 ? await safeJson(resTags) : null
    if (!tags) {
      if (resTags.status === 404) {
        e.status = 'upstream-unavailable'
        e.note = (e.note ? e.note + ' ' : '') + '上游 tags API 404'
        e.licenseCheck = { status: 'LICENSE-UNAVAILABLE', detail: '上游不可用（tags API 404），未巡检 LICENSE' }
        return
      }
      return markNotChecked(e, 'tags API 返回 HTTP ' + resTags.status)
    }
    if (tags.length > 0) {
      e.latestTag = tags[0].name
      e.latestTagCommit = tags[0].commit && tags[0].commit.sha
      if (rel && rel.tag_name && tags.find(t => t.name === rel.tag_name)) {
        e.currentCommit = tags.find(t => t.name === rel.tag_name).commit.sha
      }
      const baseTag = track.baselineTag
      const tag0 = tags[0]
      if (relTag(rel, tags) && baseTag && relTag(rel, tags) !== baseTag) {
        e.behind = true
        e.compareUrl = compareUrl(repo, baseTag, relTag(rel, tags))
        e.suggestedAction = '人工确认新 release，复核协议与适配层后更新 lock 基线'
      } else if (!relTag(rel, tags) && tag0 && baseTag && tag0.name !== baseTag) {
        e.behind = true
        e.note = (e.note ? e.note + ' ' : '') + 'releases 列表为空，tags 显示有新 tag ' + tag0.name
        e.compareUrl = compareUrl(repo, baseTag, tag0.name)
        e.suggestedAction = '人工确认新 tag，复核协议与适配层后更新 lock 基线'
      }
      if (rel && rel.tag_name === baseTag && e.currentCommit && track.baselineCommit && e.currentCommit !== track.baselineCommit) {
        e.behind = true
        e.note = (e.note ? e.note + ' ' : '') + '上游历史变化：基线 tag 指向的 commit 与 lock 不一致（tag 被 force-update），人工裁决'
        e.compareUrl = compareUrl(repo, track.baselineCommit, e.currentCommit)
        e.suggestedAction = '人工裁决：基线 tag 被移动，核实后更新 lock baselineCommit'
      }
    }
  }

  if (kind === 'path-commits' || kind === 'releases+path-commits') {
    const perPath = []
    for (const p of track.paths || []) {
      const url = GITHUB_API + '/repos/' + repo + '/commits?sha=' + encodeURIComponent(ref) +
        '&path=' + encodeURIComponent(p) + '&per_page=1'
      const res = await fetchWithRetry(url, headers, fetchFn, sleep)
      if (!res) return markNotChecked(e, '上游请求持续失败（429/403）')
      const list = res.status === 200 ? await safeJson(res) : null
      if (!list) {
        if (res.status === 404) {
          e.status = 'upstream-unavailable'
          e.note = (e.note ? e.note + ' ' : '') + 'commits API 404（path=' + p + '）'
          e.licenseCheck = { status: 'LICENSE-UNAVAILABLE', detail: '上游不可用（commits API 404），未巡检 LICENSE' }
          return
        }
        return markNotChecked(e, 'commits API 返回 HTTP ' + res.status + '（path=' + p + '）')
      }
      const c = earliestCommit(list)
      perPath.push({
        path: p,
        sha: c ? c.sha : null,
        date: c && c.commit && c.commit.author ? c.commit.author.date : null
      })
    }
    e.pathCommits = perPath
    const dated = perPath.filter(p => p.sha && p.date).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
    const newest = dated.length > 0 ? dated[dated.length - 1] : null
    if (newest) e.currentCommit = newest.sha
    const baseCommit = track.baselineCommit || track.baselineRef
    const changed = perPath.filter(p => p.sha && baseCommit && p.sha !== baseCommit)
    if (changed.length > 0) {
      e.behind = true
      if (!e.compareUrl) {
        const newRef = newest ? newest.sha : baseCommit
        e.compareUrl = compareUrl(repo, baseCommit, newRef)
      }
      e.suggestedAction = '人工复核受影响路径的变更，评估是否需要更新 lock 基线'
    }
  }

  if (kind === 'releases+npm') {
    const pkg = track.npmPackage
    const url = NPM_REGISTRY + '/' + encodeURIComponent(pkg) + '/latest'
    const res = await fetchWithRetry(url, { Accept: 'application/json', 'User-Agent': USER_AGENT }, fetchFn, sleep)
    if (!res) return markNotChecked(e, '上游请求持续失败（429/403）')
    const doc = res.status === 200 ? await safeJson(res) : null
    if (!doc || !doc.version) {
      e.licenseCheck = { status: 'LICENSE-UNAVAILABLE', detail: '上游不可用（npm API HTTP ' + res.status + '），未巡检 LICENSE' }
      e.status = res.status === 404 ? 'upstream-unavailable' : e.status
      if (res.status === 404) e.note = (e.note ? e.note + ' ' : '') + 'npm 包 404'
      return
    }
    e.npmLatest = { version: doc.version, publishedAt: doc.time || null, distTag: 'latest' }
    e.currentVersion = doc.version
    const baseVersion = track.baselineVersion ? String(track.baselineVersion).replace(/^npm:/, '') : null
    if (baseVersion && doc.version !== baseVersion) {
      e.behind = true
      e.suggestedAction = '人工确认 npm 新版本，评估兼容性后更新 lock 基线版本'
    }
  }

  await checkLicense(e, repo, fetchFn, headers, sleep)
}

function relTag(rel, tags) {
  if (rel && rel.tag_name) return rel.tag_name
  return tags && tags[0] ? tags[0].name : null
}

async function safeJson(res) {
  try {
    return JSON.parse(await res.text())
  } catch {
    return null
  }
}

/**
 * 巡检核心（可注入 fetchImpl / now / sleep / filter 供测试）。
 * 返回 { generatedAt, lock: {path, updatedAt}, entries, parallaxNewRelease,
 *        parallaxNewTag, parallaxCompareUrl, hasDifferences, summary }。
 */
export async function checkUpstreams({ lock, lockPath, fetchImpl, now, sleep, filter } = {}) {
  if (!lock) {
    if (!lockPath) lockPath = resolve(process.cwd(), 'upstream.lock.json')
    lock = readLock(lockPath)
  }
  if (filter && !lock.upstreams.some(u => u.id === filter)) {
    throw new Error('unknown upstream id: ' + filter)
  }
  const entries = []
  for (const u of lock.upstreams) {
    if (filter && u.id !== filter) continue
    const e = {
      id: u.id,
      role: u.role,
      track: u.track,
      kind: u.track.kind,
      repo: u.track.repo,
      status: 'ok',
      behind: false,
      compareUrl: null,
      note: '',
      licenseCheck: null,
      suggestedAction: '保持现状'
    }
    if (u.track.baselineTag) e.baselineTag = u.track.baselineTag
    if (u.track.baselineCommit) e.baselineCommit = u.track.baselineCommit
    if (u.track.baselineRef) e.baselineRef = u.track.baselineRef
    if (u.track.baselineVersion) e.baselineVersion = u.track.baselineVersion
    if (u.licenseSha256) e.licenseSha256 = u.licenseSha256
    if (u.licenseFile) e.licenseFile = u.licenseFile
    if (u.track.baselineNote) e.note = (e.note ? e.note + ' ' : '') + String(u.track.baselineNote)
    try {
      await checkEntry(e, u, fetchImpl || globalThis.fetch, githubHeaders(), sleep || (ms => new Promise(r => setTimeout(r, ms))))
    } catch (err) {
      markNotChecked(e, '巡检异常：' + (err && err.message ? err.message : String(err)))
    }
    entries.push(e)
  }
  const parallax = entries.find(e => e.kind === 'releases' || e.kind === 'releases+path-commits')
    ? entries.find(e => e.id === 'dsh-parallax-wish') || entries.find(e => e.kind === 'releases')
    : null
  const parallaxNewRelease = !!(parallax && parallax.behind && parallax.currentTag && parallax.baselineTag && parallax.currentTag !== parallax.baselineTag)
  const result = {
    generatedAt: (now ? new Date(now) : new Date()).toISOString(),
    lock: { path: lockPath || '(fixture)', updatedAt: lock.updatedAt || null },
    entries,
    parallaxNewRelease,
    parallaxNewTag: parallaxNewRelease ? parallax.currentTag : null,
    parallaxCompareUrl: parallaxNewRelease ? parallax.compareUrl : null,
    hasDifferences: entries.some(e => e.behind || e.status !== 'ok' || (e.licenseCheck && e.licenseCheck.status !== 'unchanged')),
    summary: null
  }
  const behind = entries.filter(e => e.behind)
  const licenseChanged = entries.filter(e => e.licenseCheck && e.licenseCheck.status === 'LICENSE-CHANGED')
  const licenseUnavailable = entries.filter(e => e.licenseCheck && e.licenseCheck.status === 'LICENSE-UNAVAILABLE')
  const notChecked = entries.filter(e => e.status === 'not-checked')
  const unavailable = entries.filter(e => e.status === 'upstream-unavailable')
  result.summary = {
    entries: entries.length,
    behind: behind.length,
    licenseChanged: licenseChanged.length,
    licenseUnavailable: licenseUnavailable.length,
    notChecked: notChecked.length,
    upstreamUnavailable: unavailable.length
  }
  return result
}

// ---------------------------------------------------------------------------
// 报告渲染（Markdown 纯文本；上游文本一律 sanitizeUntrusted）
// ---------------------------------------------------------------------------

/**
 * 渲染 Markdown 报告（只输出纯文本，无 HTML）。
 */
export function renderReport(result) {
  const lines = []
  lines.push('# 上游巡检报告')
  lines.push('')
  lines.push('- 生成时间：' + sanitizeUntrusted(String(result.generatedAt)))
  lines.push('- lock 更新时间：' + sanitizeUntrusted(String(result.lock && result.lock.updatedAt || '(未提供)')))
  lines.push('- 本次共巡检条目：' + String(result.entries.length))
  if (!result.hasDifferences) {
    lines.push('- 结论：全部条目与基线一致，本周无新差异。')
  } else {
    const s = result.summary
    lines.push('- 结论：有差异。落后条目 ' + s.behind + '；LICENSE 变化 ' + s.licenseChanged +
      '；LICENSE 不可巡检 ' + s.licenseUnavailable + '；本次未巡检 ' + s.notChecked +
      '；上游不可用 ' + s.upstreamUnavailable + '。')
  }
  lines.push('')
  for (const e of result.entries) {
    lines.push('## ' + sanitizeUntrusted(e.id) + '（' + sanitizeUntrusted(String(e.role || '')) + '，' + sanitizeUntrusted(String(e.kind)) + '）')
    lines.push('')
    let base = '基线：'
    if (e.baselineTag) base += 'tag ' + sanitizeUntrusted(e.baselineTag)
    if (e.baselineCommit) base += (base.endsWith('基线：') ? '' : '，') + 'commit ' + shortSha(e.baselineCommit)
    if (e.baselineRef) base += (base.endsWith('基线：') ? '' : '，') + 'ref ' + shortSha(e.baselineRef)
    if (e.baselineVersion) base += (base.endsWith('基线：') ? '' : '，') + '版本 ' + sanitizeUntrusted(e.baselineVersion)
    lines.push('- ' + base)
    let cur = '当前：'
    if (e.currentTag) cur += 'tag ' + sanitizeUntrusted(e.currentTag)
    if (e.currentCommit) cur += (cur.endsWith('当前：') ? '' : '，') + 'commit ' + shortSha(e.currentCommit)
    if (e.currentVersion) cur += (cur.endsWith('当前：') ? '' : '，') + '版本 ' + sanitizeUntrusted(e.currentVersion)
    if (cur === '当前：') cur += '（未能取得）'
    lines.push('- ' + cur)
    if (e.release) {
      lines.push('- 最新 release：' + sanitizeUntrusted(e.release.tag) + '（' + sanitizeUntrusted(e.release.name) + '，发布于 ' + sanitizeUntrusted(String(e.release.publishedAt || '(未提供)')) + '）')
    }
    if (e.latestTag && e.latestTag !== (e.currentTag || '')) {
      lines.push('- 最新 tag：' + sanitizeUntrusted(e.latestTag))
    }
    if (e.npmLatest) {
      lines.push('- npm dist-tag latest：' + sanitizeUntrusted(e.npmLatest.version))
    }
    if (e.pathCommits && e.pathCommits.length > 0) {
      lines.push('- 受影响路径（最新 commit）：')
      for (const p of e.pathCommits) {
        lines.push('  - ' + sanitizeUntrusted(p.path) + '：' + (p.sha ? shortSha(p.sha) : '(不可得)') + (p.date ? '（' + sanitizeUntrusted(p.date) + '）' : ''))
      }
    } else if (e.track && Array.isArray(e.track.paths) && e.track.paths.length > 0) {
      lines.push('- 受影响路径：' + e.track.paths.map(p => sanitizeUntrusted(p)).join(', ') +
        (e.kind === 'releases+npm' ? '（releases+npm 条目按巡检口径不轮询路径）' : ''))
    }
    lines.push('- 是否落后：' + (e.behind ? '是' : '否'))
    if (e.compareUrl) {
      lines.push('- Compare：' + sanitizeUntrusted(e.compareUrl))
    }
    const lic = e.licenseCheck
    lines.push('- LICENSE 结论：' + (lic ? lic.status : '未巡检') + (lic && lic.detail ? '（' + sanitizeUntrusted(lic.detail) + '）' : ''))
    if (e.status !== 'ok') {
      lines.push('- 条目状态：' + sanitizeUntrusted(e.status))
    }
    if (e.note) {
      lines.push('- 备注：' + sanitizeUntrusted(e.note))
    }
    lines.push('- 建议动作：' + sanitizeUntrusted(e.suggestedAction))
    lines.push('')
  }
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// 参数解析与 main
// ---------------------------------------------------------------------------

/**
 * 解析 CLI 参数。未知参数抛 Error；缺参数值抛 Error。
 */
export function parseArgs(argv) {
  const out = { check: false, mergeParallax: null, upstream: null, out: null, fixture: null, json: false }
  const needValue = i => {
    if (i + 1 >= argv.length) throw new Error('missing value for ' + argv[i])
    return argv[i + 1]
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--check') out.check = true
    else if (a === '--merge-parallax') { out.mergeParallax = needValue(i); i++ }
    else if (a === '--upstream') { out.upstream = needValue(i); i++ }
    else if (a === '--out') { out.out = needValue(i); i++ }
    else if (a === '--fixture') { out.fixture = needValue(i); i++ }
    else if (a === '--json') out.json = true
    else throw new Error('unknown argument: ' + a)
  }
  return out
}

function usage() {
  process.stdout.write([
    '用法：',
    '  node scripts/check-upstreams.mjs --check [--upstream <id>] [--out <dir>] [--fixture <dir>] [--json]',
    '  node scripts/check-upstreams.mjs --merge-parallax <tag>',
    '',
    '  --check            对 upstream.lock.json 每个条目做只读巡检并输出 Markdown 报告',
    '  --upstream <id>    只巡检指定条目',
    '  --out <dir>        另写 <dir>/upstream-report.md 与 <dir>/upstream-report.json',
    '  --fixture <dir>    夹具模式：完全不联网，从 <dir>/<id>/*.json 读取响应',
    '  --json             在 stdout 末尾追加一行结构化 JSON',
    '  --merge-parallax   workflow Job 2：git merge --no-ff --no-commit <tag> 试合并',
    ''
  ].join('\n'))
}

function runMergeParallax(tag) {
  const rev = spawnSync('git', ['rev-parse', '--verify', tag], { encoding: 'utf8' })
  if (rev.status !== 0) {
    process.stdout.write('ERROR tag not found: ' + tag + '\n')
    process.exit(1)
  }
  const shortShaOut = (rev.stdout || '').trim().slice(0, 12)
  const merge = spawnSync('git', ['merge', '--no-ff', '--no-commit', tag], { encoding: 'utf8' })
  if (merge.status === 0) {
    process.stdout.write('CLEAN merged ' + shortShaOut + '\n')
    process.exit(0)
  }
  const check = spawnSync('git', ['diff', '--name-only', '--diff-filter=U'], { encoding: 'utf8' })
  const conflicted = (check.stdout || '').trim()
  if (conflicted) {
    spawnSync('git', ['merge', '--abort'])
    process.stdout.write('CONFLICT ' + conflicted.split('\n').join(' ') + '\n')
    process.exit(2)
  }
  const msg = ((merge.stderr || '') + (merge.stdout || '')).trim()
  process.stdout.write('ERROR ' + (msg || 'git merge failed (exit ' + merge.status + ')') + '\n')
  process.exit(1)
}

async function main(argv) {
  const args = parseArgs(argv)
  if (args.mergeParallax) return runMergeParallax(args.mergeParallax)
  if (!args.check) {
    usage()
    process.exit(2)
  }
  const fetchImpl = args.fixture ? makeFixtureFetch(resolve(args.fixture), readLock(resolve(args.fixture, 'lock.json'))).fetch : globalThis.fetch
  const result = await checkUpstreams({
    lockPath: args.fixture ? resolve(args.fixture, 'lock.json') : resolve(process.cwd(), 'upstream.lock.json'),
    fetchImpl,
    filter: args.upstream
  })
  const md = renderReport(result)
  process.stdout.write(md + '\n')
  if (args.json) {
    process.stdout.write(JSON.stringify(result) + '\n')
  }
  if (args.out) {
    const outDir = resolve(args.out)
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'upstream-report.md'), md + '\n', 'utf8')
    writeFileSync(join(outDir, 'upstream-report.json'), JSON.stringify(result, null, 2) + '\n', 'utf8')
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  main(process.argv.slice(2)).catch(err => {
    const msg = err && err.message ? err.message : String(err)
    process.stderr.write('ERROR ' + msg + '\n')
    if (msg.startsWith('unknown upstream id')) {
      usage()
      process.exit(2)
    }
    process.exit(1)
  })
}
