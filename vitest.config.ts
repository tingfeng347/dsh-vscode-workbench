import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    hookTimeout: process.platform === 'win32' ? 30_000 : 10_000,
    testTimeout: process.platform === 'win32' ? 30_000 : 5_000,
  },
})
