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
  return '/'
}

export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? productionBase() : '/',
  plugins: [react()],
}))
