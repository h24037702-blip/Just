const readDenoEnv = (key: string): string => {
  const deno = (globalThis as { Deno?: { env?: { get?: (name: string) => string | undefined } } }).Deno
  try {
    return deno?.env?.get?.(key)?.trim() ?? ''
  } catch {
    return ''
  }
}

// Veyr's current GitHub Pages owner. Deployments can override this without
// editing source by setting VEYR_PRIMARY_BROWSER_ORIGIN.
export const PRIMARY_BROWSER_ORIGIN = (
  readDenoEnv('VEYR_PRIMARY_BROWSER_ORIGIN') || 'https://h24037702-blip.github.io'
).replace(/\/+$/u, '')

const DEFAULT_ALLOWED_ORIGINS: ReadonlyArray<string | RegExp> = [
  PRIMARY_BROWSER_ORIGIN,
  // Cloudflare production and version-preview Worker hosts owned by the same
  // h24037702 workers.dev account. Preview hostnames may prepend a version
  // label before the worker name, so a single exact "just" hostname is brittle.
  /^https:\/\/[a-z0-9-]+(?:-[a-z0-9-]+)*\.h24037702\.workers\.dev$/u,
  /^http:\/\/localhost:\d+$/u,
  /^http:\/\/127\.0\.0\.1:\d+$/u,
]

export const parseAllowedOrigins = (raw: string | null | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map((value) => value.trim().replace(/\/+$/u, ''))
    .filter((value) => value.length > 0)

const readExtraOrigins = (): string[] => {
  // Keep HAMSTER_ALLOWED_ORIGINS as a compatibility alias so existing Edge
  // deployments do not break during migration.
  return [
    ...parseAllowedOrigins(readDenoEnv('VEYR_ALLOWED_ORIGINS')),
    ...parseAllowedOrigins(readDenoEnv('HAMSTER_ALLOWED_ORIGINS')),
  ]
}

export const isAllowedBrowserOrigin = (
  origin: string,
  extraOrigins: readonly string[] = readExtraOrigins(),
) =>
  extraOrigins.includes(origin) ||
  DEFAULT_ALLOWED_ORIGINS.some((candidate) =>
    typeof candidate === 'string' ? candidate === origin : candidate.test(origin)
  )
