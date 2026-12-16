import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const authPage = readFileSync(new URL('../src/pages/AuthPage.tsx', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const authErrors = readFileSync(new URL('../src/lib/authErrors.ts', import.meta.url), 'utf8')

test('password login is used and OTP login is absent', () => {
  assert.match(authPage, /signInWithPassword\(\{[\s\S]*email:[\s\S]*password/)
  assert.doesNotMatch(authPage, /signInWithOtp\s*\(/)
  assert.doesNotMatch(authPage, /verifyOtp\s*\(/)
})

test('forgot-password email recovery is available', () => {
  assert.match(authPage, /resetPasswordForEmail\(trimmedEmail/)
  assert.match(authPage, /redirectTo/)
  assert.match(authPage, /忘记密码？/)
  assert.match(authPage, /recovery=1/)
})

test('password recovery can save a new password', () => {
  assert.match(authPage, /PASSWORD_RECOVERY/)
  assert.match(authPage, /updateUser\(\{[\s\S]*password:\s*newPassword/)
  assert.match(authPage, /保存新密码/)
  assert.match(authPage, /两次输入的新密码不一致/)
})

test('AuthPage user prop is optional, so either current App route shape compiles', () => {
  assert.match(authPage, /type AuthPageProps\s*=\s*\{[\s\S]*user\?:\s*User\s*\|\s*null/)
  assert.match(authPage, /const AuthPage\s*=\s*\(\{\s*user\s*=\s*null\s*\}:\s*AuthPageProps\)/)
  assert.match(app, /<AuthPage(?:\s+user=\{user\})?\s*\/>/)
})

test('web sign-out only clears the current browser session', () => {
  assert.match(authPage, /signOut\(\{\s*scope:\s*'local'\s*\}\)/)
  assert.doesNotMatch(authPage, /signOut\(\)/)
})

test('auth error helper remains available', () => {
  assert.match(authErrors, /signup_disabled/)
  assert.match(authErrors, /over_email_send_rate_limit/)
})


test('logged-in users can reach password change from Settings without signing out', () => {
  const settingsPage = readFileSync(new URL('../src/pages/SettingsPage.tsx', import.meta.url), 'utf8')
  assert.match(settingsPage, /账户与密码/)
  assert.match(settingsPage, /设置新登录密码/)
  assert.match(settingsPage, /navigate\('\/auth\?recovery=1'\)/)
  assert.match(settingsPage, /不需要先退出，也不需要记得旧密码/)
})
