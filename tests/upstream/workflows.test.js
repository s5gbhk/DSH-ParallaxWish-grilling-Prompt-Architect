// tests/upstream/workflows.test.js — workflow 文件静态检查（AC-11/AC-12 护栏断言）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const CI_YML = readFileSync(resolve(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
const WATCH_YML = readFileSync(resolve(REPO_ROOT, '.github', 'workflows', 'upstream-watch.yml'), 'utf8')

const CHECKOUT_SHA = 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262'
const SETUP_NODE_SHA = 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020'
const UPLOAD_ARTIFACT_SHA = 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02'

test('upstream-watch.yml：触发、并发与权限符合规格', () => {
  assert.match(WATCH_YML, /workflow_dispatch/)
  assert.match(WATCH_YML, /cron: '17 20 \* \* 0'/)
  assert.match(WATCH_YML, /group: upstream-watch/)
  assert.match(WATCH_YML, /cancel-in-progress: false/)
})

test('upstream-watch.yml：不出现 statuses: write 与 pull_request_target', () => {
  assert.ok(!WATCH_YML.includes('statuses: write'), 'must not request statuses: write')
  assert.ok(!WATCH_YML.includes('pull_request_target'), 'must not use pull_request_target')
})

test('upstream-watch.yml：第三方 Action 全部用 commit SHA 固定', () => {
  assert.ok(WATCH_YML.includes(CHECKOUT_SHA))
  assert.ok(WATCH_YML.includes(SETUP_NODE_SHA))
  assert.ok(WATCH_YML.includes(UPLOAD_ARTIFACT_SHA))
})

test('upstream-watch.yml：含巡检命令、--merge-parallax、check-licenses 与确定性测试', () => {
  assert.match(WATCH_YML, /node scripts\/check-upstreams\.mjs --check/)
  assert.match(WATCH_YML, /--merge-parallax/)
  assert.match(WATCH_YML, /node scripts\/check-licenses\.mjs/)
  assert.match(WATCH_YML, /node --test/)
  assert.match(WATCH_YML, /git merge --abort|mergeParallax|CONFLICT/)
})

test('upstream-watch.yml：Job1 不写仓库、Job2 基于 parallax-architect', () => {
  assert.match(WATCH_YML, /report-and-issue/)
  assert.match(WATCH_YML, /try-merge-parallax/)
  assert.match(WATCH_YML, /needs: report-and-issue/)
  assert.match(WATCH_YML, /parallax_new_release == 'true'/)
  assert.match(WATCH_YML, /upstream-sync\/parallax-/)
  assert.match(WATCH_YML, /gh pr create --base parallax-architect/)
})

test('ci.yml：保留 checks job、追加 test job（node --test + 矩阵 20/22）', () => {
  assert.match(CI_YML, /checks:/)
  assert.match(CI_YML, /test:/)
  assert.match(CI_YML, /node --test test\.js next\.test\.js tests\//)
  assert.match(CI_YML, /\[20, 22\]/)
  assert.match(CI_YML, /check-licenses\.mjs/)
  assert.match(CI_YML, /check-docs-sanitize\.mjs/)
})

test('ci.yml：Action 用 SHA 固定，且不出现 pull_request_target / statuses: write', () => {
  assert.ok(CI_YML.includes(CHECKOUT_SHA))
  assert.ok(CI_YML.includes(SETUP_NODE_SHA))
  assert.ok(!CI_YML.includes('pull_request_target'))
  assert.ok(!CI_YML.includes('statuses: write'))
})
