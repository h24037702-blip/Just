type XhsRiskState = {
  calls: number[]
  lastByTool: Record<string, number>
  blockedUntil: number
  lastRiskReason: string
  armedUntil: number
}

export type XhsRiskGate = {
  allowed: boolean
  message?: string
}

const STORAGE_KEY = 'veyr.xhs-read-guard.v1'
const HOUR_MS = 60 * 60 * 1000
const RISK_BLOCK_MS = 12 * HOUR_MS
const GLOBAL_MIN_INTERVAL_MS = 20 * 1000
const MAX_CALLS_PER_HOUR = 8
const DEFAULT_ARM_MS = 30 * 60 * 1000

const TOOL_COOLDOWN_MS: Record<string, number> = {
  check_login_status: 5 * 60 * 1000,
  list_feeds: 60 * 1000,
  search_feeds: 3 * 60 * 1000,
  get_feed_detail: 30 * 1000,
  user_profile: 2 * 60 * 1000,
  get_unread_count: 3 * 60 * 1000,
  list_notifications: 3 * 60 * 1000,
}

const RISK_SIGNAL = /(?:安全验证|安全验证页|当前会话被判定可疑|账号异常|Account abnormal|300011|疑似使用第三方工具|脚本操作|违规预警|风控|安全限制)/iu
const RATE_LIMIT_SIGNAL = /(?:429|too many requests|操作频繁|请求频繁|访问频繁|搜索过于频繁)/iu

const emptyState = (): XhsRiskState => ({
  calls: [],
  lastByTool: {},
  blockedUntil: 0,
  lastRiskReason: '',
  armedUntil: 0,
})

let memoryFallback = emptyState()

const normalizeState = (value: unknown): XhsRiskState => {
  if (!value || typeof value !== 'object') return emptyState()
  const raw = value as Partial<XhsRiskState>
  return {
    calls: Array.isArray(raw.calls) ? raw.calls.filter((item): item is number => Number.isFinite(item)) : [],
    lastByTool: raw.lastByTool && typeof raw.lastByTool === 'object'
      ? Object.fromEntries(Object.entries(raw.lastByTool).filter(([, item]) => Number.isFinite(item)))
      : {},
    blockedUntil: Number.isFinite(raw.blockedUntil) ? Number(raw.blockedUntil) : 0,
    lastRiskReason: typeof raw.lastRiskReason === 'string' ? raw.lastRiskReason : '',
    armedUntil: Number.isFinite(raw.armedUntil) ? Number(raw.armedUntil) : 0,
  }
}

const readState = (): XhsRiskState => {
  if (typeof window === 'undefined') return normalizeState(memoryFallback)
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw ? normalizeState(JSON.parse(raw)) : emptyState()
  } catch {
    return normalizeState(memoryFallback)
  }
}

const writeState = (state: XhsRiskState) => {
  memoryFallback = normalizeState(state)
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Private mode / storage denial should not disable the in-memory guard.
  }
}

const cleanState = (state: XhsRiskState, now: number) => ({
  ...state,
  calls: state.calls.filter((item) => item > now - HOUR_MS && item <= now + 60_000),
})

const humanWait = (ms: number) => {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟`
  return `${Math.ceil(minutes / 60)} 小时`
}


export type XhsAutoReadStatus = {
  armed: boolean
  armedUntil: number
  blockedUntil: number
  lastRiskReason: string
}

export const getXhsAutoReadStatus = (now = Date.now()): XhsAutoReadStatus => {
  const state = cleanState(readState(), now)
  writeState(state)
  return {
    armed: state.armedUntil > now && state.blockedUntil <= now,
    armedUntil: state.armedUntil,
    blockedUntil: state.blockedUntil,
    lastRiskReason: state.lastRiskReason,
  }
}

export const isXhsAutoReadArmed = (now = Date.now()) => getXhsAutoReadStatus(now).armed

export const armXhsAutoRead = (
  durationMs = DEFAULT_ARM_MS,
  now = Date.now(),
): XhsRiskGate => {
  const state = cleanState(readState(), now)
  if (state.blockedUntil > now) {
    return {
      allowed: false,
      message: `小红书仍处于账号保护冻结期，还需等待约 ${humanWait(state.blockedUntil - now)}。`,
    }
  }
  state.armedUntil = now + Math.max(60_000, Math.min(durationMs, DEFAULT_ARM_MS))
  writeState(state)
  return {
    allowed: true,
    message: `小红书自动读取已临时允许 30 分钟；到时会自动重新锁定。`,
  }
}

export const disarmXhsAutoRead = () => {
  const state = readState()
  state.armedUntil = 0
  writeState(state)
}

export const checkXhsRiskGate = (toolName: string, now = Date.now()): XhsRiskGate => {
  const state = cleanState(readState(), now)
  writeState(state)

  if (state.blockedUntil > now) {
    return {
      allowed: false,
      message: `小红书账号保护已暂停自动读取，还需等待约 ${humanWait(state.blockedUntil - now)}。最近风险信号：${state.lastRiskReason || '平台异常'}。这段时间不要自动重试。`,
    }
  }

  if (state.armedUntil <= now) {
    return {
      allowed: false,
      message: '小红书自动读取默认锁定。只有在设置里手动临时允许 30 分钟后才会开放，且不会自动续期。',
    }
  }

  if (state.calls.length >= MAX_CALLS_PER_HOUR) {
    const nextAt = state.calls[0] + HOUR_MS
    return {
      allowed: false,
      message: `小红书账号保护：本小时已达到 ${MAX_CALLS_PER_HOUR} 次读取上限，约 ${humanWait(nextAt - now)} 后再试。`,
    }
  }

  const lastAny = state.calls.at(-1) ?? 0
  if (lastAny && now - lastAny < GLOBAL_MIN_INTERVAL_MS) {
    return {
      allowed: false,
      message: `小红书账号保护：两次读取至少间隔 20 秒，约 ${humanWait(GLOBAL_MIN_INTERVAL_MS - (now - lastAny))} 后再试。`,
    }
  }

  const cooldown = TOOL_COOLDOWN_MS[toolName] ?? 60_000
  const lastTool = state.lastByTool[toolName] ?? 0
  if (lastTool && now - lastTool < cooldown) {
    return {
      allowed: false,
      message: `小红书账号保护：${toolName} 当前处于冷却期，约 ${humanWait(cooldown - (now - lastTool))} 后再试。`,
    }
  }

  return { allowed: true }
}

export const recordXhsCallStarted = (toolName: string, now = Date.now()) => {
  const state = cleanState(readState(), now)
  state.calls.push(now)
  state.lastByTool[toolName] = now
  writeState(state)
}

export const recordXhsOutcome = (
  text: string,
  isError: boolean,
  now = Date.now(),
): XhsRiskGate => {
  if (!isError) return { allowed: true }
  const normalized = text.trim()
  const risk = RISK_SIGNAL.test(normalized)
  const rateLimited = RATE_LIMIT_SIGNAL.test(normalized)
  if (!risk && !rateLimited) return { allowed: true }

  const state = cleanState(readState(), now)
  const blockMs = risk ? RISK_BLOCK_MS : HOUR_MS
  state.blockedUntil = Math.max(state.blockedUntil, now + blockMs)
  state.lastRiskReason = normalized.slice(0, 180) || (risk ? '平台安全验证' : '平台限流')
  writeState(state)

  return {
    allowed: false,
    message: `小红书返回了账号风险/限流信号，Veyr 已自动停止继续读取 ${risk ? '12 小时' : '1 小时'}，并且不会自动重试。原始提示：${state.lastRiskReason}`,
  }
}
