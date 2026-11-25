import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const normalizeBase = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed || trimmed === '/') return '/'
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`
}

const productionBase = () => {
  const explicit = process.env.VITE_BASE_PATH
  if (explicit?.trim()) return normalizeBase(explicit)

  // GitHub Pages project sites live under /<repo>/. Derive it at build time
  // instead of baking the original repository name into the bundle.
  if (process.env.GITHUB_ACTIONS === 'true') {
    const repository = process.env.GITHUB_REPOSITORY?.split('/').filter(Boolean).at(-1)
    if (repository) return normalizeBase(repository)
  }

  return '/'
}

export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? productionBase() : '/',
  plugins: [react()],
}))
