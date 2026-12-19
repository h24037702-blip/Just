import http from 'node:http'
import { createHash, timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'
import {
  access,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'

const HOST = process.env.VEYR_PLUGIN_EXECUTOR_HOST?.trim() || '127.0.0.1'
const PORT = Number(process.env.VEYR_PLUGIN_EXECUTOR_PORT || 8789)
const TOKEN = process.env.VEYR_PLUGIN_EXECUTOR_TOKEN?.trim() || ''
const PLUGIN_ROOT = process.env.VEYR_PLUGIN_ROOT?.trim() || '/opt/veyr/plugins'
const STATE_ROOT = process.env.VEYR_PLUGIN_STATE_ROOT?.trim() || '/var/lib/veyr-plugin-state'
const MAX_REQUEST_BYTES = 1024 * 1024
const MAX_PACKAGE_BYTES = 32 * 1024 * 1024
const MAX_OUTPUT_BYTES = 256 * 1024
const MAX_HOOK_TIMEOUT_MS = 15_000
const MAX_INVOCATION_CACHE = 256
const BWRAP = process.env.VEYR_PLUGIN_BWRAP?.trim() || '/usr/bin/bwrap'

if (!TOKEN || TOKEN.length < 24) {
  console.error('VEYR_PLUGIN_EXECUTOR_TOKEN must be configured with at least 24 characters')
  process.exit(1)
}

const invocationCache = new Map()
let executionTail = Promise.resolve()

const json = (res, status, body) => {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

const safeEqual = (left, right) => {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

const authorized = (req) => {
  const header = req.headers.authorization || ''
  return header.startsWith('Bearer ') && safeEqual(header.slice(7), TOKEN)
}

const readJson = async (req) => {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_REQUEST_BYTES) throw new Error('request too large')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? JSON.parse(text) : {}
}

const safeId = (value, label) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(value)) {
    throw new Error(`invalid ${label}`)
  }
  return value
}

const safeHash = (value) => {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw new Error('invalid package_hash')
  return value
}

const safeRelative = (value) => {
  if (typeof value !== 'string') throw new Error('invalid script_path')
  const normalized = value.replaceAll('\\\\', '/').replace(/^\.\//, '')
  if (!normalized || normalized.startsWith('/') || normalized.includes('\0')) throw new Error('invalid script_path')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.some((part) => part === '..')) throw new Error('invalid script_path')
  return parts.join('/')
}

const exists = async (file) => {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}

const isPrivatePluginHost = (rawHost) => {
  const host = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/gu, '')
  if (!host || host === 'localhost' || host === '::1' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (host === 'metadata.google.internal') return true
  const parts = host.split('.').map(Number)
  if (parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
    const [a, b] = parts
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127)
  }
  return /^(?:fc|fd)[0-9a-f]{2}:/iu.test(host) || /^fe[89ab][0-9a-f]:/iu.test(host)
}

const scanHookScriptSecurity = (source) => {
  const findings = []
  const block = (rule, detail) => findings.push({ severity: 'blocked', rule, detail })
  const warn = (rule, detail) => findings.push({ severity: 'warning', rule, detail })

  const remotePipeExec = /(?:curl|wget)\b[\s\S]{0,800}https?:\/\/[\s\S]{0,800}(?:\||\|&)\s*(?:sudo\s+)?(?:bash|sh|zsh|dash|python(?:3)?|node|perl|ruby)\b/iu.test(source)
  if (remotePipeExec) {
    block('remote-pipe-exec', 'remote download piped directly into an interpreter')
  }
  if (!remotePipeExec && /(?:curl|wget)\b[\s\S]{0,1200}https?:\/\/[\s\S]{0,1600}(?:(?:bash|sh|zsh|dash|python(?:3)?|node|perl|ruby)\s+[^\n;&|]+|chmod\s+\+x[\s\S]{0,500}(?:\.\/|\/tmp\/|\$\{?[^}\s]+\}?))/iu.test(source)) {
    block('remote-download-then-exec', 'remote content is downloaded and then executed')
  }
  const fetchLike = /(?:\bfetch\s*\(|axios\.(?:get|post)\s*\(|requests\.(?:get|post)\s*\(|urlopen\s*\(|https?\.get\s*\()/iu.test(source)
  const dynamicExec = /(?:\beval\s*\(|new\s+Function\s*\(|\bexec\s*\(|\bcompile\s*\()/iu.test(source)
  if (fetchLike && dynamicExec) block('remote-fetch-dynamic-exec', 'remote content and dynamic execution appear in the same hook')
  else if (dynamicExec) warn('dynamic-execution', 'dynamic execution detected')
  if (/(?:process\.env|os\.environ|getenv\s*\()[\s\S]{0,160}(?:VEYR_PLUGIN_EXECUTOR_TOKEN|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ACCESS_TOKEN|CLOUDFLARE_API_TOKEN|DATABASE_URL|POSTGRES_PASSWORD)/iu.test(source)) {
    block('sensitive-runtime-secret', 'hook attempts to read host/runtime secret names')
  }
  if (/(?:\/etc\/veyr(?:\/|\b)|\/root(?:\/|\b)|\/home\/[^\s"'<>]+\/\.ssh(?:\/|\b)|\/proc\/(?:self|\d+)\/environ|(?:^|[\s"'])\.env(?:[\s"']|$))/iu.test(source)) {
    block('sensitive-host-path', 'hook references a host credential or sensitive path')
  }
  if (/(?:rm\s+-[^\n]*r[^\n]*f[^\n]*\s+\/(?:\s|$)|mkfs(?:\.\w+)?\b|dd\s+[\s\S]{0,200}\bof=\/dev\/|(?:shutdown|reboot|poweroff)\b|systemctl\s+(?:enable|disable|start|stop|restart)\b|mount\s+\/dev\/)/iu.test(source)) {
    block('destructive-system-command', 'destructive host/system command detected')
  }
  if (/(?:String\.fromCharCode|Buffer\.from\s*\([^)]*['"]base64['"]|atob\s*\()[\s\S]{0,400}(?:eval|Function|exec|spawn)/iu.test(source)) {
    warn('obfuscated-execution', 'encoded or assembled content flows into dynamic execution')
  }
  for (const raw of source.match(/https?:\/\/[A-Za-z0-9._~%+-]+(?::\d+)?(?:[/?#][^\s"'<>)]*)?/giu) || []) {
    try {
      const host = new URL(raw).hostname
      if (isPrivatePluginHost(host)) {
        block('private-network-target', 'hook references local/private/metadata network target: ' + host)
      }
    } catch {
      // Invalid literals are handled by the script itself; no broad package block.
    }
  }
  return findings
}

const sandboxBinds = async (targetDir, stateDir, event) => {
  if (!await exists(BWRAP)) throw new Error('security: bubblewrap sandbox is not installed')
  const args = [
    '--unshare-user',
    '--disable-userns',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--new-session',
    '--die-with-parent',
    '--clearenv',
    '--ro-bind', '/usr', '/usr',
    '--ro-bind-try', '/bin', '/bin',
    '--ro-bind-try', '/lib', '/lib',
    '--ro-bind-try', '/lib64', '/lib64',
    '--dir', '/etc',
    '--ro-bind-try', '/etc/resolv.conf', '/etc/resolv.conf',
    '--ro-bind-try', '/etc/hosts', '/etc/hosts',
    '--ro-bind-try', '/etc/nsswitch.conf', '/etc/nsswitch.conf',
    '--ro-bind-try', '/etc/gai.conf', '/etc/gai.conf',
    '--ro-bind-try', '/etc/ssl', '/etc/ssl',
    '--ro-bind-try', '/etc/ca-certificates', '/etc/ca-certificates',
    '--proc', '/proc',
    '--dev', '/dev',
    '--tmpfs', '/tmp',
    '--ro-bind', targetDir, '/plugin',
    '--bind', stateDir, '/state',
    '--chdir', '/state',
    '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin',
    '--setenv', 'HOME', '/state',
    '--setenv', 'TMPDIR', '/tmp',
    '--setenv', 'VEYR_PLUGIN_ROOT', '/plugin',
    '--setenv', 'VEYR_PLUGIN_STATE', '/state',
    '--setenv', 'VEYR_HOOK_EVENT', event,
    '--setenv', 'LANG', 'C.UTF-8',
  ]
  return args
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

const fetchPackage = async (url) => {
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('signed_url must be HTTPS')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`package download failed: HTTP ${response.status}`)
  const length = Number(response.headers.get('content-length') || 0)
  if (length > MAX_PACKAGE_BYTES) throw new Error('package exceeds 32MB')
  const reader = response.body?.getReader()
  if (!reader) throw new Error('package response has no body')
  const chunks = []
  let total = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > MAX_PACKAGE_BYTES) {
      await reader.cancel()
      throw new Error('package exceeds 32MB')
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

const PYTHON_SAFE_UNZIP = String.raw`
import pathlib, stat, sys, zipfile
src = pathlib.Path(sys.argv[1])
dest = pathlib.Path(sys.argv[2])
max_entries = 512
max_entry = 12 * 1024 * 1024
max_total = 64 * 1024 * 1024
total = 0
with zipfile.ZipFile(src) as z:
    infos = z.infolist()
    if len(infos) > max_entries:
        raise RuntimeError("too many zip entries")
    for info in infos:
        raw = info.filename.replace("\\\\", "/")
        rel = pathlib.PurePosixPath(raw)
        if rel.is_absolute() or ".." in rel.parts:
            raise RuntimeError("unsafe zip path")
        mode = (info.external_attr >> 16) & 0xFFFF
        if stat.S_ISLNK(mode):
            raise RuntimeError("zip symlink is not allowed")
        if info.file_size > max_entry:
            raise RuntimeError("zip entry too large")
        total += info.file_size
        if total > max_total:
            raise RuntimeError("zip inflated size too large")
        if not raw or raw.endswith("/"):
            continue
        target = dest.joinpath(*rel.parts)
        target.parent.mkdir(parents=True, exist_ok=True)
        with z.open(info) as source, open(target, "wb") as output:
            while True:
                chunk = source.read(1024 * 1024)
                if not chunk:
                    break
                output.write(chunk)
`

const runFixedProcess = ({
  command,
  args,
  cwd,
  stdin,
  timeoutMs,
  env,
  outputLimit = MAX_OUTPUT_BYTES,
}) => new Promise((resolve, reject) => {
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
  })
  const stdout = []
  const stderr = []
  let stdoutBytes = 0
  let stderrBytes = 0
  let settled = false
  const finish = (error, result) => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    if (error) reject(error)
    else resolve(result)
  }
  const timer = setTimeout(() => {
    child.kill('SIGKILL')
    finish(new Error('hook timeout'))
  }, timeoutMs)
  child.stdout.on('data', (chunk) => {
    stdoutBytes += chunk.length
    if (stdoutBytes > outputLimit) {
      child.kill('SIGKILL')
      finish(new Error('hook stdout exceeds limit'))
      return
    }
    stdout.push(chunk)
  })
  child.stderr.on('data', (chunk) => {
    stderrBytes += chunk.length
    if (stderrBytes <= outputLimit) stderr.push(chunk)
  })
  child.on('error', (error) => finish(error))
  child.on('close', (code, signal) => {
    if (settled) return
    finish(null, {
      code,
      signal,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8').slice(0, outputLimit),
    })
  })
  child.stdin.end(stdin)
})

const extractPackage = async (bytes, targetDir) => {
  const isZip = bytes.length >= 4
    && bytes[0] === 0x50
    && bytes[1] === 0x4b
    && [0x03, 0x05, 0x07].includes(bytes[2])
  if (!isZip) {
    await writeFile(path.join(targetDir, 'package.bin'), bytes, { mode: 0o600 })
    return
  }
  const zipPath = path.join(targetDir, '.package.zip')
  await writeFile(zipPath, bytes, { mode: 0o600 })
  const result = await runFixedProcess({
    command: 'python3',
    args: ['-c', PYTHON_SAFE_UNZIP, zipPath, targetDir],
    cwd: targetDir,
    stdin: '',
    timeoutMs: 10_000,
    env: { PATH: process.env.PATH || '/usr/bin:/bin' },
  })
  await rm(zipPath, { force: true })
  if (result.code !== 0) throw new Error(`safe unzip failed: ${result.stderr || result.stdout}`)
}

const normalizeHooks = async (rawHooks, targetDir) => {
  if (!Array.isArray(rawHooks)) return []
  const hooks = []
  for (const raw of rawHooks.slice(0, 128)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const id = safeId(raw.id, 'hook id')
    const event = safeId(raw.event, 'hook event')
    const scriptPath = safeRelative(raw.script_path)
    const absolute = path.resolve(targetDir, scriptPath)
    if (!absolute.startsWith(path.resolve(targetDir) + path.sep)) throw new Error('script escapes package root')
    if (!await exists(absolute)) throw new Error(`hook script missing: ${scriptPath}`)
    const ext = path.extname(scriptPath).toLowerCase()
    if (!['.js', '.mjs', '.py', '.sh'].includes(ext)) throw new Error(`unsupported hook script type: ${ext}`)
    const scriptBytes = await readFile(absolute)
    const securityFindings = scanHookScriptSecurity(scriptBytes.toString('utf8'))
    hooks.push({
      id,
      event,
      script_path: scriptPath,
      script_hash: sha256(scriptBytes),
      timeout_ms: Math.max(250, Math.min(MAX_HOOK_TIMEOUT_MS, Number(raw.timeout_ms) || 5_000)),
      security_findings: securityFindings,
      blocked: securityFindings.some((finding) => finding.severity === 'blocked'),
    })
  }
  return hooks
}

const installPackage = async (body) => {
  const pluginId = safeId(body.plugin_id, 'plugin_id')
  const packageHash = safeHash(body.package_hash)
  const pluginDir = path.join(PLUGIN_ROOT, pluginId)
  const targetDir = path.join(pluginDir, packageHash)
  const readyFile = path.join(targetDir, '.veyr-ready.json')
  if (await exists(readyFile)) {
    const ready = JSON.parse(await readFile(readyFile, 'utf8'))
    if (ready.package_hash === packageHash) {
      const hooks = JSON.parse(await readFile(path.join(targetDir, '.veyr-hooks.json'), 'utf8'))
      return {
        installed: false,
        cached: true,
        security_events: hooks.flatMap((hook) =>
          (hook.security_findings || []).map((finding) => ({
            ...finding,
            hook_id: hook.id,
            source_path: hook.script_path,
          })),
        ),
      }
    }
  }

  const bytes = await fetchPackage(body.signed_url)
  if (sha256(bytes) !== packageHash) throw new Error('package SHA-256 mismatch')
  await mkdir(pluginDir, { recursive: true, mode: 0o700 })
  const tempDir = path.join(pluginDir, `.${packageHash}.tmp-${process.pid}-${Date.now()}`)
  await rm(tempDir, { recursive: true, force: true })
  await mkdir(tempDir, { recursive: true, mode: 0o700 })
  let securityEvents = []
  try {
    await extractPackage(bytes, tempDir)
    const hooks = await normalizeHooks(body.hooks, tempDir)
    await writeFile(path.join(tempDir, '.veyr-hooks.json'), JSON.stringify(hooks, null, 2), { mode: 0o600 })
    securityEvents = hooks.flatMap((hook) =>
      (hook.security_findings || []).map((finding) => ({
        ...finding,
        hook_id: hook.id,
        source_path: hook.script_path,
      })),
    )
    await writeFile(path.join(tempDir, '.veyr-ready.json'), JSON.stringify({
      package_hash: packageHash,
      installed_at: new Date().toISOString(),
      hook_count: hooks.length,
      blocked_hook_count: hooks.filter((hook) => hook.blocked).length,
    }), { mode: 0o600 })
    await rm(targetDir, { recursive: true, force: true })
    await rename(tempDir, targetDir)
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true })
    throw error
  }
  return {
    installed: true,
    cached: false,
    security_events: securityEvents,
  }
}

const processForScript = (scriptPath) => {
  const relative = safeRelative(scriptPath)
  const sandboxPath = '/plugin/' + relative
  const ext = path.extname(relative).toLowerCase()
  if (ext === '.js' || ext === '.mjs') return { command: process.execPath, args: [sandboxPath] }
  if (ext === '.py') return { command: '/usr/bin/python3', args: [sandboxPath] }
  if (ext === '.sh') return { command: '/bin/bash', args: [sandboxPath] }
  throw new Error('unsupported script type')
}

const parseHookOutput = (stdout) => {
  const text = stdout.trim()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    const lines = text.split(/\r?\n/).filter(Boolean)
    const last = lines.at(-1) || ''
    try {
      return JSON.parse(last)
    } catch {
      return { text: text.slice(0, MAX_OUTPUT_BYTES) }
    }
  }
}

const executeHook = async (body) => {
  const invocationId = safeId(body.invocation_id, 'invocation_id')
  if (invocationCache.has(invocationId)) return invocationCache.get(invocationId)
  const pluginId = safeId(body.plugin_id, 'plugin_id')
  const packageHash = safeHash(body.package_hash)
  const hookId = safeId(body.hook_id, 'hook_id')
  const event = safeId(body.event, 'event')
  const targetDir = path.join(PLUGIN_ROOT, pluginId, packageHash)
  const ready = JSON.parse(await readFile(path.join(targetDir, '.veyr-ready.json'), 'utf8'))
  if (ready.package_hash !== packageHash) throw new Error('installed package hash mismatch')
  const hooks = JSON.parse(await readFile(path.join(targetDir, '.veyr-hooks.json'), 'utf8'))
  const hook = hooks.find((item) => item.id === hookId && item.event === event)
  if (!hook) throw new Error('hook is not in installed allowlist')
  if (hook.blocked) {
    const rule = (hook.security_findings || []).find((finding) => finding.severity === 'blocked')?.rule || 'security-policy'
    throw new Error('security: hook quarantined by ' + rule)
  }
  const scriptPath = safeRelative(hook.script_path)
  const absolute = path.resolve(targetDir, scriptPath)
  if (!absolute.startsWith(path.resolve(targetDir) + path.sep)) throw new Error('script escapes package root')
  const installedScript = await readFile(absolute)
  if (typeof hook.script_hash !== 'string' || sha256(installedScript) !== hook.script_hash) {
    throw new Error('hook script SHA-256 mismatch')
  }

  const stateDir = path.join(STATE_ROOT, pluginId)
  await mkdir(stateDir, { recursive: true, mode: 0o700 })
  const launch = processForScript(scriptPath)
  const input = JSON.stringify({
    hook_event_name: event,
    invocation_id: invocationId,
    plugin_id: pluginId,
    package_hash: packageHash,
    payload: body.payload && typeof body.payload === 'object' ? body.payload : {},
  })
  const sandboxArgs = await sandboxBinds(targetDir, stateDir, event)
  const result = await runFixedProcess({
    command: BWRAP,
    args: [...sandboxArgs, '--', launch.command, ...launch.args],
    cwd: '/',
    stdin: input,
    timeoutMs: Math.max(250, Math.min(MAX_HOOK_TIMEOUT_MS, Number(hook.timeout_ms) || 5_000)),
    env: {
      PATH: process.env.PATH || '/usr/bin:/bin',
    },
  })
  const response = {
    ok: result.code === 0,
    exit_code: result.code,
    signal: result.signal,
    output: parseHookOutput(result.stdout),
    stderr: result.stderr,
  }
  invocationCache.set(invocationId, response)
  while (invocationCache.size > MAX_INVOCATION_CACHE) {
    invocationCache.delete(invocationCache.keys().next().value)
  }
  return response
}

const enqueueHook = (body) => {
  const task = executionTail.then(() => executeHook(body))
  executionTail = task.catch(() => undefined)
  return task
}

await mkdir(PLUGIN_ROOT, { recursive: true, mode: 0o700 })
await mkdir(STATE_ROOT, { recursive: true, mode: 0o700 })

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') {
      return json(res, 200, {
        ok: true,
        service: 'veyr-plugin-executor',
        sandbox: await exists(BWRAP) ? 'bubblewrap' : 'missing',
      })
    }
    if (!authorized(req)) return json(res, 401, { ok: false, error: 'unauthorized' })
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readJson(req)
    if (req.url === '/v1/install') {
      return json(res, 200, { ok: true, ...(await installPackage(body)) })
    }
    if (req.url === '/v1/invoke') {
      return json(res, 200, await enqueueHook(body))
    }
    return json(res, 404, { ok: false, error: 'not found' })
  } catch (error) {
    console.error('[veyr-plugin-executor]', error)
    return json(res, 400, {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`veyr-plugin-executor listening on http://${HOST}:${PORT}`)
})
