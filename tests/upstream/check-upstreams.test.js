// tests/upstream/check-upstreams.test.js — 上游巡检脚本单元测试（夹具模式，确定性，不联网）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import {
  checkUpstreams,
  renderReport,
  sha256Hex,
  parseArgs,
  makeFixtureFetch,
  sanitizeUntrusted
} from '../../scripts/check-upstreams.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const REPO_ROOT = resolve(HERE, '..', '..')
const FIXTURES = resolve(HERE, '..', 'fixtures', 'upstream')
const FIXTURES_UNCHANGED = join(FIXTURES, 'unchanged')
const FIXTURES_CHANGED = join(FIXTURES, 'changed')
const LOCK_FIXTURE = JSON.parse(readFileSync(join(FIXTURES, 'lock.json'), 'utf8'))
const NOW = Date.parse('2026-12-30T00:00:00Z')
const noSleep = () => Promise.resolve()

function fixtureLock() {
  return JSON.parse(JSON.stringify(LOCK_FIXTURE))
}

const noOp429 = () => ({
  status: 429,
  ok: false,
  headers: { get: (k) => (String(k).toLowerCase() === 'retry-after' ? '1' : null) },
  text: async () => ''
})

const noOp404 = () => ({ status: 404, ok: false, headers: { get: () => null }, text: async () => 'Not Found' })

function wrapFetch(base, fn) {
  return (url, init) => Promise.resolve(fn(url, init)).then(r => r || base(url, init))
}

async function runFixture(fixtureDir, opts = {}) {
  const { fetch } = makeFixtureFetch(fixtureDir, fixtureLock())
  return checkUpstreams({
    lock: fixtureLock(),
    fetchImpl: opts.fetchImpl ? opts.fetchImpl(fetch) : fetch,
    now: NOW,
    sleep: opts.sleep || noSleep,
    filter: opts.filter
  })
}

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

test('sha256Hex 已知向量', () => {
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(sha256Hex(Buffer.from('abc', 'utf8')), sha256Hex('abc'))
})

test('parseArgs 解析全部参数', () => {
  const a = parseArgs(['--check', '--upstream', 'x', '--out', 'y', '--fixture', 'z', '--json'])
  assert.deepEqual(a, { check: true, mergeParallax: null, upstream: 'x', out: 'y', fixture: 'z', json: true })
  const b = parseArgs([])
  assert.deepEqual(b, { check: false, mergeParallax: null, upstream: null, out: null, fixture: null, json: false })
  assert.throws(() => parseArgs(['--nope']), /unknown argument/)
  assert.throws(() => parseArgs(['--upstream']), /missing value/)
  const c = parseArgs(['--merge-parallax', 'v0.6.0'])
  assert.equal(c.mergeParallax, 'v0.6.0')
})

test('sanitizeUntrusted 去除反引号与尖括号', () => {
  assert.equal(sanitizeUntrusted('<script>alert(1)</script>'), 'scriptalert(1)/script')
  assert.equal(sanitizeUntrusted('a `b` c'), 'a b c')
  assert.equal(sanitizeUntrusted('普通中文 <tag> 文本'), '普通中文 tag 文本')
  assert.equal(sanitizeUntrusted(42), '')
})

// ---------------------------------------------------------------------------
// unchanged 场景：全部等于基线
// ---------------------------------------------------------------------------

test('unchanged 场景：全部条目 behind:false 且许可一致', async () => {
  const r = await runFixture(FIXTURES_UNCHANGED)
  assert.equal(r.generatedAt, '2026-12-30T00:00:00.000Z')
  assert.equal(r.entries.length, 5)
  for (const e of r.entries) {
    assert.equal(e.status, 'ok', e.id)
    assert.equal(e.behind, false, e.id)
    assert.equal(e.licenseCheck.status, 'unchanged', e.id)
    assert.equal(e.compareUrl, null, e.id)
  }
  assert.equal(r.parallaxNewRelease, false)
  assert.equal(r.parallaxNewTag, null)
  assert.equal(r.hasDifferences, false)
})

// ---------------------------------------------------------------------------
// changed 场景：① 新 release、②③④ 路径新 commit、⑤ npm 新版本
// ---------------------------------------------------------------------------

test('changed 场景：① 新 release → compare 链接正确且 parallaxNewRelease 判定为 true', async () => {
  const r = await runFixture(FIXTURES_CHANGED)
  const e = r.entries.find(x => x.id === 'dsh-parallax-wish')
  assert.equal(e.behind, true)
  assert.equal(e.currentTag, 'v0.6.0')
  assert.equal(e.compareUrl, 'https://github.com/misakadengdeng/DSH-ParallaxWish/compare/v0.5.0-beta.1...v0.6.0')
  assert.equal(e.licenseCheck.status, 'unchanged')
  assert.equal(r.parallaxNewRelease, true)
  assert.equal(r.parallaxNewTag, 'v0.6.0')
  assert.equal(r.parallaxCompareUrl, e.compareUrl)
})

test('changed 场景：②③④ 路径新 commit → compare old...new', async () => {
  const r = await runFixture(FIXTURES_CHANGED)
  const pa = r.entries.find(x => x.id === 'prompt-architect')
  assert.equal(pa.behind, true)
  assert.equal(pa.compareUrl,
    'https://github.com/misakadengdeng/Prompt-Architect/compare/' +
    'c9a891cda71f2e2859e0a08e612c74e2dd5202ce...bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222')
  const mp = r.entries.find(x => x.id === 'mattpocock-skills')
  assert.equal(mp.behind, true)
  assert.equal(mp.compareUrl,
    'https://github.com/mattpocock/skills/compare/' +
    '5f1b898d6bba14deb58e3055ae5333753333b245...dddd1111dddd1111dddd1111dddd1111dddd1111')
  const hood = r.entries.find(x => x.id === 'hoodoos-grill-me')
  assert.equal(hood.behind, true)
  assert.equal(hood.compareUrl,
    'https://github.com/hoodoos/grill-me/compare/' +
    '7b758046a5b1fc9ee6f5033e16c7eeef2b32d720...dddd4444dddd4444dddd4444dddd4444dddd4444')
})

test('changed 场景：④ LICENSE 404 → LICENSE-UNAVAILABLE；⑤ npm 新版本且 LICENSE 变化', async () => {
  const r = await runFixture(FIXTURES_CHANGED)
  const hood = r.entries.find(x => x.id === 'hoodoos-grill-me')
  assert.equal(hood.licenseCheck.status, 'LICENSE-UNAVAILABLE')
  const bc = r.entries.find(x => x.id === 'billion-context')
  assert.equal(bc.behind, true)
  assert.equal(bc.currentVersion, '0.2.0')
  assert.equal(bc.licenseCheck.status, 'LICENSE-CHANGED')
  assert.match(bc.licenseCheck.detail, /与 lock licenseSha256 不一致/)
  assert.equal(r.hasDifferences, true)
})

// ---------------------------------------------------------------------------
// 退避与 not-checked
// ---------------------------------------------------------------------------

test('429 两次后成功 → 按 retry-after 退避两次，条目正常', async () => {
  const state = { count: 0, sleeps: [] }
  const r = await runFixture(FIXTURES_UNCHANGED, {
    fetchImpl: (base) => wrapFetch(base, (url) => {
      if (String(url).includes('/repos/misakadengdeng/DSH-ParallaxWish/releases')) {
        state.count++
        if (state.count <= 2) return noOp429()
      }
      return null
    }),
    sleep: (ms) => { state.sleeps.push(ms); return Promise.resolve() }
  })
  const e = r.entries.find(x => x.id === 'dsh-parallax-wish')
  assert.equal(e.status, 'ok')
  assert.equal(e.behind, false)
  assert.equal(state.count, 3)
  assert.deepEqual(state.sleeps, [1000, 1000])
})

test('429 三次仍失败 → not-checked、报告写明本次未巡检', async () => {
  const r = await runFixture(FIXTURES_UNCHANGED, {
    fetchImpl: () => async () => noOp429(),
    sleep: () => Promise.resolve()
  })
  const e = r.entries.find(x => x.id === 'dsh-parallax-wish')
  assert.equal(e.status, 'not-checked')
  assert.match(e.note, /本次未巡检/)
  assert.equal(e.licenseCheck.status, 'LICENSE-UNAVAILABLE')
  const md = renderReport(r)
  assert.match(md, /本次未巡检/)
  assert.equal(r.hasDifferences, true)
})

test('上游 404 → 条目标 upstream-unavailable，许可 LICENSE-UNAVAILABLE', async () => {
  const r = await runFixture(FIXTURES_UNCHANGED, {
    fetchImpl: () => async () => noOp404()
  })
  const e = r.entries.find(x => x.id === 'dsh-parallax-wish')
  assert.equal(e.status, 'upstream-unavailable')
  assert.equal(e.behind, false)
  assert.equal(e.licenseCheck.status, 'LICENSE-UNAVAILABLE')
})

// ---------------------------------------------------------------------------
// 过滤
// ---------------------------------------------------------------------------

test('--upstream 过滤只巡检指定条目；未知 id 报错', async () => {
  const r = await runFixture(FIXTURES_CHANGED, { filter: 'billion-context' })
  assert.equal(r.entries.length, 1)
  assert.equal(r.entries[0].id, 'billion-context')
  assert.equal(r.entries[0].behind, true)
  await assert.rejects(() => runFixture(FIXTURES_CHANGED, { filter: 'nope' }), /unknown upstream id/)
})

// ---------------------------------------------------------------------------
// 报告渲染
// ---------------------------------------------------------------------------

test('renderReport 含每个条目 id、Compare 与 LICENSE 结论', async () => {
  const r = await runFixture(FIXTURES_CHANGED)
  const md = renderReport(r)
  assert.match(md, /# 上游巡检报告/)
  assert.match(md, /生成时间：2026-12-30T00:00:00\.000Z/)
  for (const id of ['dsh-parallax-wish', 'prompt-architect', 'mattpocock-skills', 'hoodoos-grill-me', 'billion-context']) {
    assert.match(md, new RegExp('## ' + id))
  }
  assert.match(md, /compare\/v0\.5\.0-beta\.1\.\.\.v0\.6\.0/)
  assert.match(md, /LICENSE-CHANGED/)
  assert.match(md, /LICENSE-UNAVAILABLE/)
  assert.match(md, /unchanged/)
  assert.match(md, /受影响路径/)
})

test('renderReport 不包含尖括号与反引号（上游不可信文本被消毒）', async () => {
  const { fetch } = makeFixtureFetch(FIXTURES_CHANGED, fixtureLock())
  const r = await checkUpstreams({
    lock: fixtureLock(),
    fetchImpl: wrapFetch(fetch, (url) => {
      if (String(url).includes('/repos/misakadengdeng/DSH-ParallaxWish/releases')) {
        return {
          status: 200, ok: true, headers: { get: () => null },
          text: async () => JSON.stringify([{
            tag_name: 'v0.9.0',
            name: '<script>alert(1)</script> `evil` v0.9.0',
            prerelease: false, draft: false,
            published_at: '2026-12-29T08:00:00Z',
            html_url: 'https://github.com/misakadengdeng/DSH-ParallaxWish/releases/tag/v0.9.0',
            target_commitish: 'main'
          }])
        }
      }
      return null
    }),
    now: NOW,
    sleep: noSleep
  })
  const md = renderReport(r)
  assert.ok(!md.includes('<'), 'report must not contain <')
  assert.ok(!md.includes('`'), 'report must not contain backtick')
  assert.ok(!md.toLowerCase().includes('<script'), 'report must not contain script tag')
})

test('renderReport：全部等于基线时写明本周无新差异', async () => {
  const r = await runFixture(FIXTURES_UNCHANGED)
  const md = renderReport(r)
  assert.match(md, /本周无新差异/)
})

// ---------------------------------------------------------------------------
// CLI 冒烟（spawn 子进程，夹具模式，不联网）
// ---------------------------------------------------------------------------

test('CLI：--check --fixture --json 退出码 0，末尾输出单行 JSON', () => {
  const script = resolve(REPO_ROOT, 'scripts', 'check-upstreams.mjs')
  const res = spawnSync(process.execPath, [script, '--check', '--fixture', FIXTURES_CHANGED, '--json'], {
    cwd: REPO_ROOT, encoding: 'utf8'
  })
  assert.equal(res.status, 0, res.stderr)
  const lastLine = res.stdout.trim().split('\n').pop()
  const data = JSON.parse(lastLine)
  assert.equal(data.entries.length, 5)
  assert.equal(data.parallaxNewRelease, true)
  assert.equal(data.parallaxNewTag, 'v0.6.0')
  assert.equal(data.hasDifferences, true)
})

test('CLI：--out 写 upstream-report.md 与 upstream-report.json', () => {
  const script = resolve(REPO_ROOT, 'scripts', 'check-upstreams.mjs')
  const outDir = mkdtempSync(join(tmpdir(), 'upstream-watch-test-'))
  try {
    const res = spawnSync(process.execPath, [script, '--check', '--fixture', FIXTURES_UNCHANGED, '--out', outDir], {
      cwd: REPO_ROOT, encoding: 'utf8'
    })
    assert.equal(res.status, 0, res.stderr)
    const md = readFileSync(join(outDir, 'upstream-report.md'), 'utf8')
    assert.match(md, /本周无新差异/)
    const json = JSON.parse(readFileSync(join(outDir, 'upstream-report.json'), 'utf8'))
    assert.equal(json.entries.length, 5)
    assert.equal(json.hasDifferences, false)
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
})

test('CLI：无参数 → 用法错误退出码 2', () => {
  const script = resolve(REPO_ROOT, 'scripts', 'check-upstreams.mjs')
  const res = spawnSync(process.execPath, [script], { cwd: REPO_ROOT, encoding: 'utf8' })
  assert.equal(res.status, 2)
  assert.match(res.stdout, /用法/)
})

test('CLI：--upstream 过滤未知 id → 退出码 2', () => {
  const script = resolve(REPO_ROOT, 'scripts', 'check-upstreams.mjs')
  const res = spawnSync(process.execPath, [script, '--check', '--fixture', FIXTURES_UNCHANGED, '--upstream', 'nope'], {
    cwd: REPO_ROOT, encoding: 'utf8'
  })
  assert.equal(res.status, 2)
})
