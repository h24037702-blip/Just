const BUILTIN_PROVIDER_SECRET_NAMES = new Set([
  'OPENROUTER_API_KEY',
  'AIHUBMIX_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'DEEPSEEK_API_KEY',
  'GROQ_API_KEY',
  'MISTRAL_API_KEY',
  'TOGETHER_API_KEY',
  'XAI_API_KEY',
  'COHERE_API_KEY',
  'PERPLEXITY_API_KEY',
  'MOONSHOT_API_KEY',
  'QWEN_API_KEY',
])

const CUSTOM_PROVIDER_SECRET_RE = /^VEYR_PROVIDER_[A-Z0-9_]+_API_KEY$/

const BUILTIN_SECRET_HOSTS: Record<string, string[]> = {
  OPENROUTER_API_KEY: ['openrouter.ai'],
  AIHUBMIX_API_KEY: ['aihubmix.com'],
  OPENAI_API_KEY: ['api.openai.com'],
  ANTHROPIC_API_KEY: ['api.anthropic.com'],
  GEMINI_API_KEY: ['googleapis.com'],
  GOOGLE_API_KEY: ['googleapis.com'],
  DEEPSEEK_API_KEY: ['api.deepseek.com'],
  GROQ_API_KEY: ['api.groq.com'],
  MISTRAL_API_KEY: ['api.mistral.ai'],
  TOGETHER_API_KEY: ['api.together.xyz'],
  XAI_API_KEY: ['api.x.ai'],
  COHERE_API_KEY: ['api.cohere.ai'],
  PERPLEXITY_API_KEY: ['api.perplexity.ai'],
  MOONSHOT_API_KEY: ['api.moonshot.cn', 'api.moonshot.ai'],
  QWEN_API_KEY: ['dashscope.aliyuncs.com'],
}

const readEnv = (key: string): string => {
  const deno = (globalThis as { Deno?: { env?: { get?: (name: string) => string | undefined } } }).Deno
  try {
    return deno?.env?.get?.(key)?.trim() ?? ''
  } catch {
    return ''
  }
}

const configuredAllowlist = () => new Set(
  readEnv('VEYR_PROVIDER_SECRET_ALLOWLIST')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
)

export const isAllowedProviderSecretName = (value: string | null | undefined): boolean => {
  const name = value?.trim() ?? ''
  if (!name) return false
  return BUILTIN_PROVIDER_SECRET_NAMES.has(name)
    || CUSTOM_PROVIDER_SECRET_RE.test(name)
    || configuredAllowlist().has(name)
}

export const resolveProviderApiKey = (secretName: string | null | undefined): string => {
  const name = secretName?.trim() ?? ''
  if (!isAllowedProviderSecretName(name)) return ''
  return readEnv(name)
}

const isPrivateIpv4 = (hostname: string): boolean => {
  const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!match) return false
  const octets = match.slice(1).map(Number)
  if (octets.some((value) => value < 0 || value > 255)) return true
  const [a, b] = octets
  return a === 0
    || a === 10
    || a === 127
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || a >= 224
}

const isPrivateIpv6 = (hostname: string): boolean => {
  const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return normalized === '::1'
    || normalized === '::'
    || normalized.startsWith('fc')
    || normalized.startsWith('fd')
    || /^fe[89ab]/.test(normalized)
}

const hostMatches = (hostname: string, suffix: string) =>
  hostname === suffix || hostname.endsWith(`.${suffix}`)

export const parseSafeProviderBaseUrl = (value: string | null | undefined): URL | null => {
  const raw = value?.trim() ?? ''
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return null
    if (url.username || url.password) return null
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '')
    if (!hostname) return null
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) return null
    if (isPrivateIpv4(hostname) || isPrivateIpv6(hostname)) return null
    return url
  } catch {
    return null
  }
}

export const assertSafeProviderBaseUrl = (value: string | null | undefined): string => {
  const url = parseSafeProviderBaseUrl(value)
  if (!url) throw new Error('Provider base_url 必须是可公开访问的 HTTPS 地址，且不能指向本机或内网。')
  return url.toString().replace(/\/$/, '')
}

/**
 * Built-in secrets are locked to their official API domains. A custom gateway
 * must use a VEYR_PROVIDER_*_API_KEY (or an explicitly operator-allowlisted
 * secret) so a database row can never redirect a valuable built-in key to an
 * arbitrary host.
 */
export const assertProviderCredentialBinding = (
  baseUrl: string | null | undefined,
  secretName: string | null | undefined,
): string => {
  const safeBaseUrl = assertSafeProviderBaseUrl(baseUrl)
  const name = secretName?.trim() ?? ''
  if (!isAllowedProviderSecretName(name)) {
    throw new Error('Provider secret_name 不在允许范围内。')
  }
  const url = new URL(safeBaseUrl)
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '')
  const builtinHosts = BUILTIN_SECRET_HOSTS[name]
  if (builtinHosts && !builtinHosts.some((suffix) => hostMatches(hostname, suffix))) {
    throw new Error(`内置 Secret ${name} 只能发送到对应的官方 Provider 域名；自定义网关请使用 VEYR_PROVIDER_*_API_KEY。`)
  }
  return safeBaseUrl
}

export const isOpenRouterBaseUrl = (value: string | null | undefined): boolean => {
  const url = parseSafeProviderBaseUrl(value)
  if (!url) return false
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '')
  return hostMatches(hostname, 'openrouter.ai')
}
