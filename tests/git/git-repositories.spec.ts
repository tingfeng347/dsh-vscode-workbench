import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { gitAction, gitBlameLine, gitCommitContext, gitPreviewFile, gitRepositories, gitStatus, readDocument } from '../../src/host/host.ts'

const fixtures: string[] = []

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

async function fixture() {
  const path = await mkdtemp(join(tmpdir(), 'dvw-git-repositories-'))
  fixtures.push(path)
  return path
}

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf8' }).trim()
}

it('scopes nested repository staging, commit context, previews and blame to the selected worktree', async () => {
  const workspace = await fixture()
  const path = 'modules/child'
  const child = join(workspace, path)
  await mkdir(child, { recursive: true })
  git(workspace, 'init', '-q', '-b', 'parent')
  git(child, 'init', '-q', '-b', 'child')
  await writeFile(join(workspace, 'note.md'), 'parent\n')
  await writeFile(join(child, 'note.md'), 'child\n')
  await writeFile(join(child, 'diagram.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')

  expect(await gitRepositories(workspace)).toMatchObject([{ path: '.' }, { path, name: 'child' }])
  expect(await gitStatus(workspace, '.')).toMatchObject({ branch: 'parent', changes: [{ path: 'note.md' }] })
  expect(await gitAction(workspace, 'diff', 'note.md', 'untracked', path)).toMatchObject({ modified: 'child\n' })
  await gitAction(workspace, 'stage.all', undefined, undefined, '.')
  expect(git(workspace, 'ls-files')).toBe('note.md')
  expect(git(child, 'ls-files')).toBe('')
  await gitAction(workspace, 'stage.all', undefined, undefined, path)
  expect(await gitCommitContext(workspace, undefined, path)).toMatchObject({ branch: 'child', files: ['diagram.svg', 'note.md'] })
  git(child, 'config', 'user.name', 'Test')
  git(child, 'config', 'user.email', 'test@example.com')
  await gitAction(workspace, 'commit', undefined, 'Commit in child', path)
  const commit = git(child, 'rev-parse', 'HEAD')
  expect(git(child, 'log', '-1', '--format=%s')).toBe('Commit in child')
  expect((await gitStatus(workspace, '.')).changes).toMatchObject([{ path: 'note.md', staged: true }])
  expect((await gitPreviewFile(workspace, commit, 'diagram.svg', path)).data.toString()).toContain('<svg')
  const document = await readDocument(workspace, `${path}/note.md`)
  expect(await gitBlameLine(workspace, { kind: 'document', path: document.path, revision: document.revision }, 1)).toMatchObject({ kind: 'commit', hash: commit })
  expect(await gitBlameLine(workspace, { kind: 'commit', repository: path, path: 'note.md', revision: commit }, 1)).toMatchObject({ kind: 'commit', hash: commit })

  await rename(join(child, '.git'), join(child, 'former-gitdir'))
  await expect(gitAction(workspace, 'unstage.all', undefined, undefined, path)).rejects.toMatchObject({ code: 'not-repository' })
  expect((await gitStatus(workspace, '.')).changes[0]).toMatchObject({ staged: true })
})

it('discovers Git-file worktrees in a container and rejects symlinks to outside repositories', async () => {
  const workspace = await fixture()
  const source = await fixture()
  git(source, 'init', '-q')
  await writeFile(join(source, 'note.md'), 'tracked\n')
  git(source, 'add', '.')
  git(source, 'commit', '-qm', 'Initial')
  const path = 'nested/linked'
  const nested = join(workspace, path)
  await mkdir(join(workspace, 'nested'))
  git(source, 'worktree', 'add', '-qb', 'linked', nested)
  await mkdir(join(nested, 'src'))
  await symlink(source, join(workspace, 'outside'), process.platform === 'win32' ? 'junction' : 'dir')

  expect(await gitRepositories(workspace)).toEqual([{ path, name: 'linked' }])
  expect(await gitRepositories(join(nested, 'src'))).toEqual([{ path: '..', name: 'linked' }])
  expect(await gitStatus(join(nested, 'src'), '..')).toMatchObject({ branch: 'linked', changes: [] })
  expect(await gitStatus(workspace, path)).toMatchObject({ branch: 'linked', changes: [] })
  await expect(gitStatus(workspace, 'outside')).rejects.toMatchObject({ code: 'path-outside' })
})
