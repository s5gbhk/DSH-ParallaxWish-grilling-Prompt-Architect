import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILL_NAME = 'parallax-architect'
export const SKILL_CONTENT_MAX = 8000

// 插件包内 skills/parallax-architect/ 的绝对路径（由 import.meta.url 推导，TOOL-SCHEMA §7）。
export function bundledSkillDir(importMetaUrl = import.meta.url) {
  const here = path.dirname(fileURLToPath(importMetaUrl))
  return path.resolve(here, '..', 'skills', SKILL_NAME)
}

// frontmatter 单行 description: 取值；剥首尾成对引号。
function frontmatterDescription(content) {
  const matched = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)
  if (!matched) return ''
  for (const line of matched[1].split(/\r?\n/)) {
    const d = /^description:[ \t]*(.*)$/.exec(line)
    if (d) return d[1].trim().replace(/^['"]/, '').replace(/['"]$/, '')
  }
  return ''
}

// 宿主 Cordis 对未在 inject 中声明的服务属性访问会抛
// `cannot get property "skills" without inject`；ctx.get(name) 按名查找、缺失返回 undefined。
// 本插件不把 skills 列为必需依赖（缺失时只是不注册内嵌技能），所以一律先走 ctx.get，再兜底属性访问。
function skillsServiceOf(ctx) {
  let skills
  try {
    skills = typeof ctx?.get === 'function' ? ctx.get('skills') : undefined
  } catch {
    skills = undefined
  }
  if (skills === undefined) {
    try {
      skills = ctx?.skills
    } catch {
      skills = undefined
    }
  }
  return skills && typeof skills.register === 'function' ? skills : null
}

// 注册内嵌技能（TOOL-SCHEMA §7）：source 'runtime' + resourceBase directory。
// 宿主同名已存在时静默 no-op、返回值无法区分成败，检测走 skillRegistered()。
// 无 skills 服务 → { ok:false, reason:'no-skills-service' }；content >8,000 字符 → reason 'too-long'。
export function registerSkill(ctx, { dir, content, description } = {}) {
  const skills = skillsServiceOf(ctx)
  if (skills === null) return { ok: false, reason: 'no-skills-service' }
  const text = typeof content === 'string' ? content : ''
  if (text.length > SKILL_CONTENT_MAX) return { ok: false, reason: 'too-long' }
  const desc =
    typeof description === 'string' && description !== '' ? description : frontmatterDescription(text)
  let disposer
  try {
    disposer = skills.register({
      name: SKILL_NAME,
      description: desc,
      source: 'runtime',
      content: text,
      resourceBase: { kind: 'directory', path: dir },
    })
  } catch {
    return { ok: false, reason: 'register-failed' }
  }
  return typeof disposer === 'function' ? { ok: true, dispose: disposer } : { ok: true }
}

// §7 检测：list({ scope: exec.agent, cwd }) 中 name 命中的胜出项须同时满足
// source==='runtime' 且 resourceBase.kind==='directory' 且 path.resolve 后等于本包目录；
// 任一不满足（含服务缺失、list 抛错、路径不一致）→ false。
export async function skillRegistered(ctx, exec, { dir } = {}) {
  let skills
  try {
    skills = typeof ctx?.get === 'function' ? ctx.get('skills') : undefined
  } catch {
    skills = undefined
  }
  if (skills === undefined) {
    try {
      skills = ctx?.skills
    } catch {
      skills = undefined
    }
  }
  if (!skills || typeof skills.list !== 'function') return false
  let items
  try {
    items = await skills.list({ scope: exec?.agent, cwd: exec?.agent?.cwd })
  } catch {
    return false
  }
  if (!Array.isArray(items)) return false
  const winner = items.find((s) => s?.name === SKILL_NAME)
  if (!winner || winner.source !== 'runtime') return false
  const base = winner.resourceBase
  if (!base || base.kind !== 'directory' || typeof base.path !== 'string') return false
  if (typeof dir !== 'string' || dir === '') return false
  try {
    return path.resolve(base.path) === path.resolve(dir)
  } catch {
    return false
  }
}
