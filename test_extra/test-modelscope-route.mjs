import { config } from 'dotenv'

config({ path: '.env.local', quiet: true })

const baseUrl = process.env.LOCAL_APP_ORIGIN ?? 'http://127.0.0.1:3000'
const password = process.env.AUTH_PASSWORD_VIEWER

function localOrigin(value) {
  const url = new URL(value)
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error('LOCAL_APP_ORIGIN must use localhost or 127.0.0.1')
  }
  return url.origin
}

async function requestJson(path, init) {
  const response = await fetch(`${localOrigin(baseUrl)}${path}`, init)
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const safeMessage = body && typeof body.error === 'string' ? body.error : 'Request failed'
    throw new Error(`${path} returned HTTP ${response.status}: ${safeMessage}`)
  }
  return { response, body }
}

async function main() {
  if (!password) throw new Error('AUTH_PASSWORD_VIEWER is required in .env.local')

  const origin = localOrigin(baseUrl)
  const login = await requestJson('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ password }),
  })
  const cookie = login.response.headers.get('set-cookie')?.split(';', 1)[0]
  if (!cookie) throw new Error('Login response did not include a session cookie')

  const translated = await requestJson('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: origin },
    body: JSON.stringify({ content: '今天天气很好。' }),
  })
  if (!translated.body || typeof translated.body.translation !== 'string') {
    throw new Error('Translation response did not match the expected contract')
  }

  console.log('ModelScope route test passed:', translated.body.translation)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'ModelScope route test failed')
  process.exitCode = 1
})
