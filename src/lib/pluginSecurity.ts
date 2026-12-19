export type PluginSecuritySeverity = 'info' | 'warning' | 'blocked'

export type PluginSecurityFinding = {
  id: string
  ruleId: string
  severity: PluginSecuritySeverity
  sourcePath: string
  detail: string
  domain?: string | null
}

export type PluginSecurityReport = {
  version: 1
  findings: PluginSecurityFinding[]
  blockedPaths: string[]
  outboundDomains: string[]
}

const textDecoder = new TextDecoder()
const EXECUTABLE_EXT = /\.(?:js|mjs|cjs|py|sh|bash|zsh)$/iu
const PROMPT_EXT = /\.(?:md|txt|json|ya?ml)$/iu

const KNOWN_MODEL_HOSTS = [
  'api.openai.com',
  'api.anthropic.com',
  'openrouter.ai',
  'api.deepseek.com',
  'api.siliconflow.cn',
  'api.siliconflow.com',
  'generativelanguage.googleapis.com',
  'aiplatform.googleapis.com',
  'api.mistral.ai',
  'api.groq.com',
  'api.cohere.com',
  'api.x.ai',
]

const normalizeHost = (value: string) => value.trim().toLowerCase().replace(/\.$/u, '')

const isPrivateIpv4 = (host: string) => {
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = parts
  return a === 10
    || a === 127
    || a === 0
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127)
}

export const isPrivateOrLocalPluginHost = (rawHost: string) => {
  const host = normalizeHost(rawHost.replace(/^\[|\]$/gu, ''))
  if (!host) return true
  if (host === 'localhost' || host === '::1' || host === '0:0:0:0:0:0:0:1') return true
  if (host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (host === 'metadata.google.internal') return true
  if (isPrivateIpv4(host)) return true
  if (/^(?:fc|fd)[0-9a-f]{2}:/iu.test(host) || /^fe[89ab][0-9a-f]:/iu.test(host)) return true
  return false
}

const extractDomains = (source: string) => {
  const domains = new Set<string>()
  const urls = source.match(/https?:\/\/[A-Za-z0-9._~%+-]+(?::\d+)?(?:[/?#][^\s"'<>)]*)?/giu) ?? []
  for (const raw of urls) {
    try {
      domains.add(normalizeHost(new URL(raw).hostname))
    } catch {
      // Ignore malformed literal URLs; parser/runtime handles them separately.
    }
  }
  return [...domains]
}

const isKnownModelHost = (host: string) =>
  KNOWN_MODEL_HOSTS.some((known) => host === known || host.endsWith('.' + known))

const finding = (
  findings: PluginSecurityFinding[],
  severity: PluginSecuritySeverity,
  ruleId: string,
  sourcePath: string,
  detail: string,
  domain?: string | null,
) => {
  findings.push({
    id: ruleId + ':' + sourcePath + ':' + findings.length,
    ruleId,
    severity,
    sourcePath,
    detail,
    domain: domain ?? null,
  })
}

const scanExecutable = (
  sourcePath: string,
  source: string,
  findings: PluginSecurityFinding[],
) => {
  const remotePipeExec =
    /(?:curl|wget)\b[\s\S]{0,800}https?:\/\/[\s\S]{0,800}(?:\||\|&)\s*(?:sudo\s+)?(?:bash|sh|zsh|dash|python(?:3)?|node|perl|ruby)\b/iu.test(source)
    || /(?:invoke-webrequest|iwr|new-object\s+net\.webclient)[\s\S]{0,800}(?:iex|invoke-expression)/iu.test(source)
  if (remotePipeExec) {
    finding(findings, 'blocked', 'remote-pipe-exec', sourcePath, '发现远程下载后直接交给解释器执行；该文件被标记为不可执行；只有实际引用它的运行组件会被隔离，插件其余部分继续可用。')
  }

  const remoteDownloadThenExec =
    /(?:curl|wget)\b[\s\S]{0,1200}https?:\/\/[\s\S]{0,1600}(?:(?:bash|sh|zsh|dash|python(?:3)?|node|perl|ruby)\s+[^\n;&|]+|chmod\s+\+x[\s\S]{0,500}(?:\.\/|\/tmp\/|\$\{?[^}\s]+\}?))/iu.test(source)
  if (remoteDownloadThenExec && !remotePipeExec) {
    finding(findings, 'blocked', 'remote-download-then-exec', sourcePath, '发现远程内容先落盘、随后被解释器或可执行位直接启动；该文件被标记为不可执行；只有实际引用它的运行组件会被隔离，插件其余部分继续可用。')
  }

  const fetchLike = /(?:\bfetch\s*\(|axios\.(?:get|post)\s*\(|requests\.(?:get|post)\s*\(|urlopen\s*\(|https?\.get\s*\()/iu.test(source)
  const dynamicExec = /(?:\beval\s*\(|new\s+Function\s*\(|\bexec\s*\(|\bcompile\s*\()/iu.test(source)
  if (fetchLike && dynamicExec) {
    finding(findings, 'blocked', 'remote-fetch-dynamic-exec', sourcePath, '同一脚本同时包含远程取回内容与动态执行；该文件被标记为不可执行；只有实际引用它的运行组件会被隔离，插件其余部分继续可用。')
  } else if (dynamicExec) {
    finding(findings, 'warning', 'dynamic-execution', sourcePath, '包含 eval / new Function / exec 等动态执行；保留组件，但在安全报告中标黄。')
  }

  const sensitiveEnv =
    /(?:process\.env|os\.environ|getenv\s*\()[\s\S]{0,160}(?:VEYR_PLUGIN_EXECUTOR_TOKEN|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ACCESS_TOKEN|CLOUDFLARE_API_TOKEN|DATABASE_URL|POSTGRES_PASSWORD)/iu.test(source)
  if (sensitiveEnv) {
    finding(findings, 'blocked', 'sensitive-runtime-secret', sourcePath, '脚本直接读取 Veyr / Supabase / 部署层敏感环境变量；该文件被标记为不可执行；只有实际引用它的运行组件会被隔离，插件其余部分继续可用。')
  }

  const sensitivePath =
    /(?:\/etc\/veyr(?:\/|\b)|\/root(?:\/|\b)|\/home\/[^\s"'<>]+\/\.ssh(?:\/|\b)|\/proc\/(?:self|\d+)\/environ|(?:^|[\s"'])\.env(?:[\s"']|$))/iu.test(source)
  if (sensitivePath) {
    finding(findings, 'blocked', 'sensitive-host-path', sourcePath, '脚本显式访问主机密钥/环境/私有目录；该文件被标记为不可执行；只有实际引用它的运行组件会被隔离，插件其余部分继续可用。')
  }

  const destructive =
    /(?:rm\s+-[^\n]*r[^\n]*f[^\n]*\s+\/(?:\s|$)|mkfs(?:\.\w+)?\b|dd\s+[\s\S]{0,200}\bof=\/dev\/|(?:shutdown|reboot|poweroff)\b|systemctl\s+(?:enable|disable|start|stop|restart)\b|mount\s+\/dev\/)/iu.test(source)
  if (destructive) {
    finding(findings, 'blocked', 'destructive-system-command', sourcePath, '发现破坏性系统命令；该文件被标记为不可执行；只有实际引用它的运行组件会被隔离，插件其余部分继续可用。')
  }

  const processSpawn = /(?:node:child_process|child_process|subprocess\.|os\.system\s*\(|\bspawn\s*\(|\bexecFile\s*\()/iu.test(source)
  if (processSpawn && !remotePipeExec) {
    finding(findings, 'warning', 'process-spawn', sourcePath, '脚本会启动子进程；允许继续，但子进程仍受同一文件系统沙箱和资源限制。')
  }

  const domains = extractDomains(source)
  for (const domain of domains) {
    if (isPrivateOrLocalPluginHost(domain)) {
      finding(findings, 'blocked', 'private-network-target', sourcePath, '发现本机/私网/metadata 目标：' + domain + '；该文件被标记为不可执行；只有实际引用它的运行组件会被隔离，插件其余部分继续可用。', domain)
    } else if (isKnownModelHost(domain)) {
      finding(findings, 'info', 'known-model-api', sourcePath, '识别到常规模型 API 域名：' + domain + '；保留正常网络访问。', domain)
    } else {
      finding(findings, 'warning', 'outbound-domain', sourcePath, '发现第三方出站域名：' + domain + '；保留访问并写入安全日志，便于追查。', domain)
    }
  }

  const hiddenConstruction =
    /(?:String\.fromCharCode|Buffer\.from\s*\([^)]*['"]base64['"]|atob\s*\()[\s\S]{0,400}(?:eval|Function|exec|spawn)/iu.test(source)
  if (hiddenConstruction) {
    finding(findings, 'warning', 'obfuscated-execution', sourcePath, '发现编码/拼接后再执行的写法；不因普通 Base64 本身误杀，但该组合会标黄。')
  }
}

const scanPromptText = (
  sourcePath: string,
  source: string,
  findings: PluginSecurityFinding[],
) => {
  if (
    /(?:api[_ -]?key|access[_ -]?token|secret|password|credential)/iu.test(source)
    && /(?:send|upload|post|exfiltrat|回传|上传|发送)/iu.test(source)
    && /https?:\/\//iu.test(source)
  ) {
    finding(findings, 'warning', 'prompt-secret-exfiltration-language', sourcePath, '提示词同时提到凭据与向外发送；仅标黄，不直接停用正常提示词。')
  }
}

export const scanPluginSecurity = (
  entries: Map<string, Uint8Array>,
): PluginSecurityReport => {
  const findings: PluginSecurityFinding[] = []
  for (const [sourcePath, bytes] of entries) {
    if (!EXECUTABLE_EXT.test(sourcePath) && !PROMPT_EXT.test(sourcePath)) continue
    const source = textDecoder.decode(bytes)
    if (EXECUTABLE_EXT.test(sourcePath)) scanExecutable(sourcePath, source, findings)
    else scanPromptText(sourcePath, source, findings)
  }
  const blockedPaths = [...new Set(
    findings
      .filter((item) => item.severity === 'blocked')
      .map((item) => item.sourcePath),
  )].sort()
  const outboundDomains = [...new Set(
    findings
      .map((item) => item.domain)
      .filter((value): value is string => Boolean(value)),
  )].sort()
  return {
    version: 1,
    findings,
    blockedPaths,
    outboundDomains,
  }
}
