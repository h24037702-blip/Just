import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(path, 'utf8')

test('VPS security scripts keep valid bash syntax', () => {
  execFileSync('bash', ['-n', 'scripts/vps-security-baseline.sh'], { stdio: 'pipe' })
  execFileSync('bash', ['-n', 'scripts/vps-security-audit.sh'], { stdio: 'pipe' })
  execFileSync('bash', ['-n', 'scripts/vps-crowdsec-stage.sh'], { stdio: 'pipe' })
})

test('VPS baseline is deny-by-default without breaking current SSH or reverse tunnels', () => {
  const baseline = read('scripts/vps-security-baseline.sh')
  assert.match(baseline, /ufw default deny incoming/u)
  assert.match(baseline, /ufw allow "\$\{SSH_PORT\}\/tcp"/u)
  assert.match(baseline, /VEYR_ALLOW_WEB="\$\{VEYR_ALLOW_WEB:-auto\}"/u)
  assert.match(baseline, /ALLOW_WEB="\$\(detect_web_need\)"/u)
  assert.match(baseline, /if \[\[ "\$ALLOW_WEB" == "1" \]\]; then/u)
  assert.doesNotMatch(baseline, /PasswordAuthentication\s+no/u)
  assert.doesNotMatch(baseline, /PermitRootLogin\s+no/u)
  assert.doesNotMatch(baseline, /AllowTcpForwarding\s+no/u)
})

test('VPS audit checks Veyr loopback services and unexpected public TCP listeners', () => {
  const audit = read('scripts/vps-security-audit.sh')
  for (const port of ['8000', '8787', '8788', '9879', '18060', '18061', '18062']) {
    assert.match(audit, new RegExp(`\\b${port}\\b`, 'u'))
  }
  assert.match(audit, /Unexpected public TCP listeners/u)
  assert.match(audit, /WARNING: public TCP port/u)
})


test('CrowdSec rollout is observation-first and preserves existing SSH access', () => {
  const crowdsec = read('scripts/vps-crowdsec-stage.sh')
  assert.match(crowdsec, /VEYR_CROWDSEC_MODE:-observe/u)
  assert.match(crowdsec, /VEYR_CROWDSEC_CONFIRM_ENFORCE:-NO/u)
  assert.match(crowdsec, /crowdsecurity\/sshd/u)
  assert.match(crowdsec, /veyr-ssh-journal\.yaml/u)
  assert.match(crowdsec, /_SYSTEMD_UNIT=\$SSH_UNIT/u)
  assert.match(crowdsec, /_COMM=sshd-session/u)
  assert.match(crowdsec, /\/var\/log\/auth\.log/u)
  assert.match(crowdsec, /crowdsec-firewall-bouncer-nftables/u)
  assert.match(crowdsec, /CrowdSec 已进入观察阶段/u)
  assert.doesNotMatch(crowdsec, /PasswordAuthentication\s+no/u)
  assert.doesNotMatch(crowdsec, /PermitRootLogin\s+no/u)
  assert.doesNotMatch(crowdsec, /AllowTcpForwarding\s+no/u)
})

test('VPS audit reports nftables and CrowdSec without mutating them', () => {
  const audit = read('scripts/vps-security-audit.sh')
  assert.match(audit, /nftables: installed/u)
  assert.match(audit, /-- CrowdSec --/u)
  assert.match(audit, /cscli metrics show acquisition/u)
  assert.match(audit, /cscli decisions list/u)
  assert.match(audit, /crowdsec-firewall-bouncer/u)
})
