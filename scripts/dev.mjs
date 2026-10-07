import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const nextCli = join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next')
if (!existsSync(nextCli)) {
  console.error('Next.js is missing. Run pnpm install --frozen-lockfile, then pnpm dev.')
  process.exit(1)
}

const child = spawn(process.execPath, [nextCli, 'dev', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}

child.on('error', (error) => {
  console.error(error)
  process.exitCode = 1
})

child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
