import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { resolveDshHome } from '../../src/dsh-home.js'

test('config.dshHome 优先级最高（覆盖 env 与默认）', () => {
  const home = resolveDshHome({ dshHome: '/explicit/home' }, { DSH_HOME: '/env/home' })
  assert.equal(home, path.resolve('/explicit/home'))
})

test('env.DSH_HOME 次之', () => {
  const home = resolveDshHome({}, { DSH_HOME: '/env/home' })
  assert.equal(home, path.resolve('/env/home'))
})

test('两者都缺省回退 ~/.dsh', () => {
  const home = resolveDshHome({}, {})
  assert.equal(home, path.resolve(path.join(os.homedir(), '.dsh')))
  const home2 = resolveDshHome(undefined, undefined)
  assert.equal(home2, path.resolve(path.join(os.homedir(), '.dsh')))
})

test('空字符串 config 与 env 视为未设置', () => {
  const home = resolveDshHome({ dshHome: '' }, { DSH_HOME: '' })
  assert.equal(home, path.resolve(path.join(os.homedir(), '.dsh')))
  const home2 = resolveDshHome({ dshHome: '' }, { DSH_HOME: '/env/home' })
  assert.equal(home2, path.resolve('/env/home'))
})

test('~ 与 ~/xxx 展开', () => {
  assert.equal(resolveDshHome({ dshHome: '~' }, {}), path.resolve(os.homedir()))
  assert.equal(
    resolveDshHome({ dshHome: '~/pa' }, {}),
    path.resolve(path.join(os.homedir(), 'pa')),
  )
  assert.equal(
    resolveDshHome({}, { DSH_HOME: '~/pa' }),
    path.resolve(path.join(os.homedir(), 'pa')),
  )
})

test('相对路径经 path.resolve 归一', () => {
  assert.equal(resolveDshHome({ dshHome: 'relative/dir' }, {}), path.resolve('relative/dir'))
})
