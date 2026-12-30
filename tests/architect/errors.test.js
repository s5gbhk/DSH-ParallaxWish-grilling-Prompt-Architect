import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PluginError, ERROR_CODES } from '../../src/errors.js'

test('PluginError 基本字段与继承', () => {
  const e = new PluginError('NO_TASK', '任务不存在')
  assert.equal(e.name, 'PluginError')
  assert.equal(e.code, 'NO_TASK')
  assert.equal(e.message, '任务不存在')
  assert.equal(e.details, undefined)
  assert.ok(e instanceof Error)
  assert.ok(e instanceof PluginError)
})

test('toJSON 无 details 时只含 error 与 message（无 undefined 值）', () => {
  const e = new PluginError('STALE_ANCHOR', '锚点过期')
  const json = e.toJSON()
  assert.deepEqual(json, { error: 'STALE_ANCHOR', message: '锚点过期' })
  assert.ok(!('details' in json))
  assert.ok(!JSON.stringify(json).includes('undefined'))
  assert.deepEqual(JSON.parse(JSON.stringify(json)), json)
})

test('toJSON 含 details 时保留 details', () => {
  const e = new PluginError('INVALID_ARGUMENT', 'x', [{ path: 'a.b', rule: 'required' }])
  assert.deepEqual(e.toJSON(), {
    error: 'INVALID_ARGUMENT',
    message: 'x',
    details: [{ path: 'a.b', rule: 'required' }],
  })
})

test('ERROR_CODES 覆盖 §8 全部 16 个错误码', () => {
  assert.equal(ERROR_CODES.length, 16)
  for (const code of [
    'INVALID_ARGUMENT', 'NO_TASK', 'MULTIPLE_TASKS', 'ACTIVE_TASK_EXISTS', 'NOT_ELICITING',
    'INVALID_TRANSITION', 'CONFIRM_REQUIRED', 'STALE_ANCHOR', 'INVALID_ANSWER', 'NO_PROVIDER',
    'DELEGATED_CALLER', 'CALLER_NOT_LIVE', 'ASK_ABORTED', 'ASK_TIMED_OUT', 'ASK_CANCELLED', 'STATE_IO',
  ]) {
    assert.ok(ERROR_CODES.includes(code), `缺少 ${code}`)
  }
})
