import os from 'node:os'
import path from 'node:path'

// 解析顺序与官方 resolveDshHome() 一致（TOOL-SCHEMA §5）：
// 插件 config.dshHome（非空，展开 ~）> 非空 $DSH_HOME（展开 ~）> ~/.dsh。
function expandTilde(value) {
  if (value === '~') return os.homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2))
  return value
}

function nonEmpty(value) {
  return typeof value === 'string' && value !== ''
}

export function resolveDshHome(config = {}, env = process.env) {
  if (nonEmpty(config?.dshHome)) return path.resolve(expandTilde(config.dshHome))
  if (nonEmpty(env?.DSH_HOME)) return path.resolve(expandTilde(env.DSH_HOME))
  return path.resolve(path.join(os.homedir(), '.dsh'))
}
