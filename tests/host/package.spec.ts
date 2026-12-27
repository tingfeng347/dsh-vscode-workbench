import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

describe('published plugin assembly', () => {
  it('includes a static icon that DSH can load from the package root', async () => {
    const root = new URL('../../', import.meta.url)
    const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))

    expect(manifest.icon).toMatch(/^\.\/.*\.svg$/)
    expect(manifest.files).toContain(manifest.icon.slice(2))
    const icon = await readFile(new URL(manifest.icon, root))
    expect(icon.byteLength).toBeLessThanOrEqual(256 * 1024)
    expect(icon.toString()).toMatch(/<svg\b/)
  })

  it('loads the host plugin when installed as a standalone bundle', async () => {
    const manifest = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')) as {
      dsh?: { bundle?: { patch?: string } }
      files?: string[]
    }

    expect(manifest.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(manifest.files).toContain('cordis.patch.yml')
    const dependencies = (manifest as { dependencies?: Record<string, string> }).dependencies
    expect(dependencies).toMatchObject({ '@xterm/xterm': '^5.5.0', '@xterm/addon-fit': '^0.11.0' })
    expect(dependencies).not.toHaveProperty('node-pty')

    const patch = (await readFile(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
    expect(patch).toContain('name: dsh-vscode-workbench')
    expect(patch).toContain('id: ui-sidebar-browser\n  disabled: false')
  })
})
