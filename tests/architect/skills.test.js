import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerSkill, skillRegistered, bundledSkillDir } from '../../src/skills.js'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO_SKILL_DIR = path.join(REPO_ROOT, 'skills', 'parallax-architect')
const REAL_SKILL_MD = fs.readFileSync(path.join(REPO_SKILL_DIR, 'SKILL.md'), 'utf8')

function makeSkills({ registerImpl, listImpl, listResult } = {}) {
  const calls = []
  const skills = {
    register(def) {
      calls.push(def)
      if (registerImpl) return registerImpl(def)
      return () => {}
    },
    list: listImpl ?? (async () => listResult ?? []),
  }
  return { skills, calls }
}

test('bundledSkillDir 默认参数指向仓库内 skills/parallax-architect 且含 SKILL.md', () => {
  const dir = bundledSkillDir()
  assert.equal(dir, path.resolve(REPO_SKILL_DIR))
  assert.equal(fs.existsSync(path.join(dir, 'SKILL.md')), true)
})

test('bundledSkillDir 接受显式 importMetaUrl 并按 src/ 上一级推导', () => {
  // 显式参数应指向 src/ 内文件（函数按其所在目录的上一级推导）。
  const dir = bundledSkillDir(new URL('../../src/plugin.js', import.meta.url))
  assert.equal(dir, path.resolve(REPO_SKILL_DIR))
})

test('registerSkill 用真实 SKILL.md 注册：source runtime + resourceBase directory', () => {
  const { skills, calls } = makeSkills()
  const ctx = { get: () => skills }
  const result = registerSkill(ctx, { dir: REPO_SKILL_DIR, content: REAL_SKILL_MD })
  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  const def = calls[0]
  assert.equal(def.name, 'parallax-architect')
  assert.equal(def.source, 'runtime')
  assert.equal(def.content, REAL_SKILL_MD)
  assert.equal(def.resourceBase.kind, 'directory')
  assert.equal(path.resolve(def.resourceBase.path), path.resolve(REPO_SKILL_DIR))
  assert.equal(typeof def.description, 'string')
  assert.ok(def.description.length > 0)
})

test('registerSkill 的 description 取自 frontmatter description 行', () => {
  const { skills, calls } = makeSkills()
  registerSkill({ get: () => skills }, { dir: REPO_SKILL_DIR, content: REAL_SKILL_MD })
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(REAL_SKILL_MD)[1]
  const expected = /^description:[ \t]*(.*)$/m.exec(frontmatter)[1].trim()
  assert.equal(calls[0].description, expected)
  assert.ok(calls[0].description.includes('拷问式'))
})

test('registerSkill 显式 description 优先于 frontmatter', () => {
  const { skills, calls } = makeSkills()
  registerSkill({ get: () => skills }, { dir: REPO_SKILL_DIR, content: REAL_SKILL_MD, description: '自定义描述' })
  assert.equal(calls[0].description, '自定义描述')
})

test('registerSkill 超过 8000 字符 → 不注册，reason too-long', () => {
  const { skills, calls } = makeSkills()
  const result = registerSkill({ get: () => skills }, { dir: REPO_SKILL_DIR, content: 'x'.repeat(8001) })
  assert.deepEqual(result, { ok: false, reason: 'too-long' })
  assert.equal(calls.length, 0)
})

test('registerSkill 恰好 8000 字符 → 注册成功', () => {
  const { skills, calls } = makeSkills()
  const result = registerSkill({ get: () => skills }, { dir: REPO_SKILL_DIR, content: 'x'.repeat(8000) })
  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
})

test('registerSkill 无 skills 服务 → no-skills-service，不抛', () => {
  assert.deepEqual(registerSkill({}, { dir: REPO_SKILL_DIR, content: 'x' }), {
    ok: false,
    reason: 'no-skills-service',
  })
  assert.deepEqual(registerSkill({ get: () => undefined }, { dir: REPO_SKILL_DIR, content: 'x' }), {
    ok: false,
    reason: 'no-skills-service',
  })
})

test('registerSkill 宿主 register 抛错 → register-failed，不抛出', () => {
  const { skills } = makeSkills({ registerImpl: () => { throw new Error('boom') } })
  const result = registerSkill({ get: () => skills }, { dir: REPO_SKILL_DIR, content: 'x' })
  assert.deepEqual(result, { ok: false, reason: 'register-failed' })
})

test('registerSkill 返回宿主 disposer（若有）', () => {
  let disposed = 0
  const { skills } = makeSkills({ registerImpl: () => () => { disposed += 1 } })
  const result = registerSkill({ get: () => skills }, { dir: REPO_SKILL_DIR, content: 'x' })
  result.dispose()
  assert.equal(disposed, 1)
})

test('skillRegistered 全部条件满足 → true', async () => {
  const winner = { name: 'parallax-architect', source: 'runtime', resourceBase: { kind: 'directory', path: REPO_SKILL_DIR } }
  const { skills } = makeSkills({ listResult: [{ name: 'other', source: 'project' }, winner] })
  const exec = { agent: { cwd: '/w' } }
  assert.equal(await skillRegistered({ get: () => skills }, exec, { dir: REPO_SKILL_DIR }), true)
})

test('skillRegistered 路径 resolve 归一化（末尾分隔符/相对段）→ true', async () => {
  const messy = path.join(REPO_SKILL_DIR, 'sub', '..')
  const winner = { name: 'parallax-architect', source: 'runtime', resourceBase: { kind: 'directory', path: messy } }
  const { skills } = makeSkills({ listResult: [winner] })
  const exec = { agent: { cwd: '/w' } }
  assert.equal(await skillRegistered({ get: () => skills }, exec, { dir: bundledSkillDir() }), true)
})

test('skillRegistered 条件不满足 → false（source/路径/kind/未命中）', async () => {
  const exec = { agent: { cwd: '/w' } }
  const cases = [
    [{ name: 'parallax-architect', source: 'project', resourceBase: { kind: 'directory', path: REPO_SKILL_DIR } }],
    [{ name: 'parallax-architect', source: 'runtime', resourceBase: { kind: 'file', path: REPO_SKILL_DIR } }],
    [{ name: 'parallax-architect', source: 'runtime', resourceBase: { kind: 'directory', path: path.join(REPO_SKILL_DIR, 'other') } }],
    [{ name: 'other-thing', source: 'runtime', resourceBase: { kind: 'directory', path: REPO_SKILL_DIR } }],
    [],
  ]
  for (const listResult of cases) {
    const { skills } = makeSkills({ listResult })
    assert.equal(await skillRegistered({ get: () => skills }, exec, { dir: REPO_SKILL_DIR }), false)
  }
})

test('skillRegistered 服务缺失/list 抛错/list 非数组 → false 不抛', async () => {
  const exec = { agent: { cwd: '/w' } }
  assert.equal(await skillRegistered({}, exec, { dir: REPO_SKILL_DIR }), false)
  const throwing = { list: async () => { throw new Error('boom') } }
  assert.equal(await skillRegistered({ get: () => throwing }, exec, { dir: REPO_SKILL_DIR }), false)
  const weird = { list: async () => 'not-an-array' }
  assert.equal(await skillRegistered({ get: () => weird }, exec, { dir: REPO_SKILL_DIR }), false)
})

test('skillRegistered 以 { scope: exec.agent, cwd: agent.cwd } 调 list', async () => {
  const seen = []
  const skills = { list: async (arg) => { seen.push(arg); return [] } }
  const agent = { cwd: '/workspace' }
  await skillRegistered({ get: () => skills }, { agent }, { dir: REPO_SKILL_DIR })
  assert.deepEqual(seen, [{ scope: agent, cwd: '/workspace' }])
})
