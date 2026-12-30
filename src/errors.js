// PluginError — 统一错误模型；code ∈ TOOL-SCHEMA §8 错误码总表。
export const ERROR_CODES = [
  'INVALID_ARGUMENT',
  'NO_TASK',
  'MULTIPLE_TASKS',
  'ACTIVE_TASK_EXISTS',
  'NOT_ELICITING',
  'INVALID_TRANSITION',
  'CONFIRM_REQUIRED',
  'STALE_ANCHOR',
  'INVALID_ANSWER',
  'NO_PROVIDER',
  'DELEGATED_CALLER',
  'CALLER_NOT_LIVE',
  'ASK_ABORTED',
  'ASK_TIMED_OUT',
  'ASK_CANCELLED',
  'STATE_IO',
]

export class PluginError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'PluginError'
    this.code = code
    this.details = details
  }

  // lossless JSON：details 未定义时不得出现 undefined 值（宿主以 INVALID_TOOL_OUTPUT 拒绝含 undefined 的返回值）。
  toJSON() {
    const out = { error: this.code, message: this.message }
    if (this.details !== undefined) out.details = this.details
    return out
  }
}
