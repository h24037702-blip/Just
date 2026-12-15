export type RelayShieldMode = 'off' | 'lite'

export const RELAY_SHIELD_LITE_HEADER = 'Session compatibility header.'

export const normalizeRelayShieldMode = (value: unknown): RelayShieldMode =>
  value === 'lite' ? 'lite' : 'off'

export const relayShieldAppliesToModule = (module: string | null | undefined) =>
  !module?.trim()

export const applyRelayShieldLiteMessages = <
  T extends { role: string; content: unknown },
>(
  messages: T[],
  mode: RelayShieldMode,
  module: string | null | undefined,
): { messages: T[]; applied: boolean } => {
  if (mode !== 'lite' || !relayShieldAppliesToModule(module)) {
    return { messages, applied: false }
  }

  const first = messages[0]
  if (
    first?.role === 'system'
    && first.content === RELAY_SHIELD_LITE_HEADER
  ) {
    return { messages, applied: true }
  }

  const header = {
    role: 'system',
    content: RELAY_SHIELD_LITE_HEADER,
  } as unknown as T

  return {
    messages: [header, ...messages],
    applied: true,
  }
}
