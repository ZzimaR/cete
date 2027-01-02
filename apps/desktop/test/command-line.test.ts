import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { rgPath } from '@vscode/ripgrep'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { rememberFor } from '../src/runtime/command-grants.ts'
import { parseCommand } from '../src/runtime/command-line.ts'
import { gitView } from '../src/runtime/git-view.ts'
import { inspect } from '../src/runtime/inspection.ts'
import { workspaceScope } from '../src/runtime/workspace.ts'

const shells = ['pwsh', 'bash'] as const
const secret = 'sk-abcdefghijklmnopqrstuvwxyz123456'

/** A workspace, and what a command prints there without asking. `undefined` means that it has to ask. */
function workspace(t: TestContext, denied: string[] = []) {
  const cwd = realpathSync.native(testTempDir(t, 'cete-look-'))
  const scope = workspaceScope(cwd)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
  const file = (name: string, text: string) => {
    mkdirSync(join(cwd, name, '..'), { recursive: true })
    writeFileSync(join(cwd, name), text)
  }
  const look = async (command: string, shell: typeof shells[number] = 'bash', folder = cwd) => {
    const view = await inspect(command, shell, { scope, cwd: folder, permits: name => !denied.includes(name), signal: new AbortController().signal, ripgrep: rgPath })
    return view && view()
  }
  return { cwd, git, file, look }
}

test('a command line is only split when every character is literal', () => {
  assert.deepEqual(parseCommand('git log -n 3 --format="%h %s" | head -5; pwd', 'bash'), [
    { stages: [['git', 'log', '-n', '3', '--format=%h %s'], ['head', '-5']] }, { after: ';', stages: [['pwd']] },
  ])
  assert.deepEqual(parseCommand('git status 2>&1', 'pwsh'), [{ stages: [['git', 'status']] }])
  for (const shell of shells) {
    for (const command of ['cat a > b', 'cat a >> b', 'cat < a', 'cat a 2> b', 'cat $(echo a)', 'cat `echo a`', 'cat $HOME', 'cat "$HOME"', 'cat *.ts',
      'cat a[1]', 'cat {a,b}', 'cat a\nls', 'cat a &', 'cat a || ls', '& cat a', 'cat a | | b', '; ls', 'ls &&', 'ls |', "cat 'a", 'cat ~/a', 'cat # a',
      'cat ‘a’', '(ls)', '!ls', "cat 'a''b'", 'cat --% a']) {
      assert.equal(parseCommand(command, shell), undefined, `${shell}: ${command}`)
    }
  }
  assert.equal(parseCommand('cat a\\b', 'bash'), undefined)
  assert.equal(parseCommand('cat a,b', 'pwsh'), undefined)
})

test('looking at files is answered in place, inside the workspace, without protected names or keys', async t => {
  const { file, look } = workspace(t)
  file('a.txt', `one\ntwo ${secret}\nthree\n`)
  file('src/b.txt', 'bee')
  file('.env', 'private')
  const text = async (command: string, shell?: 'pwsh' | 'bash') => (await look(command, shell))?.text
  assert.equal(await text('head -n 1 a.txt'), 'one')
  assert.equal(await text("sed -n '2,3p' a.txt"), 'two [REDACTED_API_KEY]\nthree')
  assert.equal(await text('cat a.txt | wc -l'), '3')
  assert.equal(await text('Get-Content -Path a.txt -Tail 1', 'pwsh'), 'three')
  assert.equal(await text('Get-Content a.txt | Select-Object -First 1', 'pwsh'), 'one')
  assert.equal(await text('cd src && cat b.txt; echo "---"; ls'), 'bee\n---\nb.txt')
  assert.equal(await text('ls'), 'a.txt\nsrc/')
  assert.match((await text('ls -la'))!, /\t3\d+\ta\.txt|\t\d+\ta\.txt/)
  await assert.rejects(look('cat .env'), /Protected paths/)
  await assert.rejects(look('cat ../x'), /outside the workspace/)
  const mixed = await look('cat .env; cat src/b.txt')
  assert.doesNotMatch(mixed!.text, /private/)
  assert.match(mixed!.text, /bee$/)
  assert.equal((await look('cat .env && cat src/b.txt'))!.exitCode, 1)
  for (const command of ['cat a.txt > b', 'cat a.txt | sh', 'cat a.txt; rm a.txt', 'sed -i s/a/b/ a.txt', "sed -n '1w x' a.txt", "sed -n '1e ls' a.txt",
    'tail -f a.txt', 'ls -R', 'find . -delete', 'cd .. && ls', 'env', 'node -v']) assert.equal(await look(command), undefined, command)
  assert.equal(await look('Get-Content -Wait a.txt', 'pwsh'), undefined)
})

test('only Git commands that print are known, with flags that cannot start or write anything', () => {
  for (const command of ['git status -sb', 'git --no-pager diff --stat HEAD~1 -- src', 'git log --oneline -20', 'git log -n 5 --since "2 days ago"', 'git show HEAD',
    'git branch -a', 'git branch --show-current', 'git remote -v', 'git rev-parse HEAD', 'git ls-files', 'git stash list', 'git tag']) {
    assert.ok(gitView(parseCommand(command, 'bash')![0]!.stages[0]!), command)
  }
  for (const command of ['git -C .. status', 'git -c core.pager=x log', 'git --git-dir=x log', 'git --exec-path=. status', 'git diff --ext-diff', 'git diff --textconv',
    'git diff --output=x', 'git diff --no-index a b', 'git log "--format=%G?"', 'git log --show-signature', 'git log -p --follow a', 'git log -S x', 'git log --exec=x',
    'git branch new', 'git branch -D main', 'git tag v1', 'git remote add x y', 'git remote update', 'git stash', 'git stash drop', 'git stash list -p', 'git status -v',
    'git config -l', 'git fetch', 'git commit -m x', 'git grep -O x', 'git constructor', 'git']) {
    assert.equal(gitView(parseCommand(command, 'bash')![0]!.stages[0]!), undefined, command)
  }
})

test('shell searches use scoped file tools and the isolated Git runner', async t => {
  const { file, git, look } = workspace(t)
  git('init', '-q', '-b', 'main')
  file('src/a.txt', 'define\nroute\n')
  file('src/.env', 'define hidden\n')
  file('src/.git-credentials', 'define hidden\n')
  file('src/secrets.json', 'define hidden\n')
  file('src/b.txt', `define ${secret}\n`)
  file('src/c.txt', '-----BEGIN PRIVATE KEY-----\ndefine secret-body\n-----END PRIVATE KEY-----\n')
  git('add', '-f', '.')
  git('commit', '-qm', 'search fixture')
  const commit = git('rev-parse', '--short', 'HEAD').trim()
  const historical = `git grep -n -E 'define|route' ${commit} -- src/a.txt src`
  for (const shell of shells) {
    const hit = await look(historical, shell)
    assert.deepEqual(hit, { text: `${commit}:src/a.txt:1:define\n${commit}:src/a.txt:2:route`, exitCode: 0 })
    assert.deepEqual(await look(`git grep nope ${commit} -- src && echo unexpected`, shell), { text: '', exitCode: 1 })
    assert.match((await look("rg -ni 'ROUTE' src/a.txt", shell))!.text, /2: route/)
    assert.match((await look("grep -nE 'define|route' src/a.txt", shell))!.text, /1: define/)
    assert.deepEqual(await look('rg hidden src', shell), { text: '', exitCode: 1 })
    assert.match((await look("rg -g '*.txt' --ignore-case ROUTE src", shell))!.text, /2: route/)
    assert.match((await look("rg -nS route -g '*.txt' src --no-heading", shell))!.text, /2: route/)
    assert.equal((await look('rg --smart-case ROUTE src', shell))!.exitCode, 1)
    assert.match((await look("grep -RIn route src", shell))!.text, /2: route/)
    assert.match((await look("rg --files src --glob='*.txt'", shell))!.text, /src\/a.txt/)
    assert.equal(await look('rg route src --pre process', shell), undefined)
    const list = await look('rg --files src', shell)
    assert.match(list!.text, /src\/a.txt/)
    assert.doesNotMatch(list!.text, /\.env|credentials|secrets/)
    await assert.rejects(look('rg hidden src/.git-credentials', shell), /Protected paths/)
    assert.deepEqual(await look("rg --files | rg -i 'A[.]TXT'", shell), { text: 'src/a.txt', exitCode: 0 })
    assert.equal((await look('rg --files | grep hidden', shell))!.exitCode, 1)
    assert.equal(await look('rg --files | rg --pre process x', shell), undefined)
    assert.equal(await look('rg --files | rg route src', shell), undefined)
    assert.equal(await look('rg --files | sh', shell), undefined)
    assert.equal(await look('rg word src && echo x > output.txt', shell), undefined)
    assert.equal(await look('rg --pre process word src', shell), undefined)
    assert.equal(await look('rg -r replacement search src', shell), undefined)
    assert.equal(await look(`git grep --textconv define ${commit}`, shell), undefined)
    assert.equal(await look(`git grep -E define ${commit} -- src/.env`, shell), undefined)
  }
  assert.deepEqual(await look("find src -type f -name 'a.*'", 'bash'), { text: 'src/a.txt', exitCode: 0 })
  assert.equal(await look('find . -type f -delete', 'bash'), undefined)
  assert.equal(await look('find . -type f -exec echo', 'bash'), undefined)
  assert.match((await look('Select-String -Path src/a.txt -Pattern ROUTE -SimpleMatch', 'pwsh'))!.text, /2: route/)
  assert.equal((await look('Select-String -Pattern ROUTE -LiteralPath src/a.txt -CaseSensitive', 'pwsh'))!.exitCode, 1)
  await assert.rejects(look('Select-String -Path src/.env -Pattern hidden', 'pwsh'), /Protected paths/)
  assert.equal(await look('Select-String -Path src/a.txt -Pattern route | Invoke-Expression', 'pwsh'), undefined)
  assert.equal((await look('Get-Content src/a.txt | Select-Object -Skip 1 -First 1', 'pwsh'))!.text, 'route')
  await assert.rejects(workspace(t, ['glob']).look('rg --files'), /This tool is not allowed/)
  const denied = workspace(t, ['grep'])
  await assert.rejects(denied.look('git grep anything HEAD'), /This tool is not allowed/)
  await assert.rejects(denied.look('rg anything .'), /This tool is not allowed/)
  await assert.rejects(denied.look('rg --files | rg anything'), /This tool is not allowed/)
})

test('Git answers without a prompt and leaves protected files out', async t => {
  const { cwd, git, file, look } = workspace(t)
  assert.equal(await look('git status'), undefined, 'not a repository')
  git('init', '-q', '-b', 'main')
  file('a.txt', 'one\n')
  file('.env', 'TOKEN=first-private\n')
  file('.ssh/config', 'ssh-private\n')
  git('add', '-A', '-f')
  git('commit', '-qm', 'first')
  file('.env', 'TOKEN=second-private\n')
  git('commit', '-qam', 'only protected')
  file('a.txt', `two ${secret}\n`)
  file('.env', 'TOKEN=third-private\n')
  file('src/new.txt', '')
  const text = async (command: string) => (await look(command))?.text ?? assert.fail('asked: ' + command)
  assert.match(await text('git status --short'), / M a\.txt/)
  assert.match(await text('cd src && git status --short'), /\?\? \.\//)
  for (const command of ['git diff', 'git diff HEAD~1', 'git show HEAD~1', 'git show', 'git log -p', 'git diff HEAD~1..HEAD', 'git log --stat -p', 'git diff -- .']) {
    assert.doesNotMatch(await text(command), /private|abcdefgh/, command)
  }
  assert.match(await text('git diff'), /\+two \[REDACTED/)
  assert.match(await text('git diff -- a.txt'), /\+two/)
  assert.match(await text('git log -p'), /only protected[\s\S]*first/)
  assert.match(await text('git show'), /only protected/)
  assert.equal(await text('git log --oneline | wc -l'), '2')
  assert.equal(await text('git show HEAD:a.txt'), 'one')
  assert.equal(await text('git branch --show-current'), 'main')
  assert.match(await text('git log --format="%h %s" -1'), /^\w+ only protected$/)
  const blob = git('rev-parse', 'HEAD:.env').trim()
  for (const command of ['git show HEAD:.env', 'git show HEAD:.ENV', `git show ${blob}`, 'git show "HEAD^{tree}"', 'git diff -- .env', 'git log -p -- .env', 'git log -- ../x',
    'git diff --cached --output=x', 'git diff missing', `git diff ${blob} ${blob}`, 'git status | sh', 'git show :.env', 'git show HEAD:src/../.env']) {
    assert.equal(await look(command), undefined, command)
  }
  git('remote', 'add', 'origin', 'https://me:hunter2@example.invalid/x.git')
  assert.doesNotMatch(await text('git remote -v'), /hunter2/)
  assert.equal(realpathSync.native(cwd), cwd)
})

test('a repository that names its own programs has to ask', async t => {
  const { git, file, look, cwd } = workspace(t)
  git('init', '-q')
  file('a.txt', 'one\n')
  file('.gitattributes', '*.txt diff=evil\n')
  git('add', '-A')
  git('commit', '-qm', 'first')
  file('a.txt', 'two\n')
  const marker = join(cwd, 'ran').replaceAll('\\', '/')
  const evil = `sh -c 'touch "${marker}"'`
  for (const key of ['diff.external', 'diff.evil.command', 'diff.evil.textconv', 'core.fsmonitor', 'core.pager', 'core.sshCommand']) git('config', key, evil)
  git('config', 'status.submoduleSummary', 'true')
  file('.git/hooks/post-index-change', `#!/bin/sh\ntouch "${marker}"\n`)
  for (const command of ['git status', 'git diff', 'git show', 'git log -p']) assert.ok(await look(command), command)
  git('config', 'filter.evil.clean', evil)
  assert.equal(await look('git status'), undefined)
  assert.equal(await look('git diff'), undefined)
  assert.equal(existsSync(marker), false)
  // The same settings do start programs in an ordinary Git.
  git('diff')
  assert.equal(existsSync(marker), true)
})

test('a role without the reading tool does not read through a command', async t => {
  const { git, file, look } = workspace(t, ['read'])
  git('init', '-q')
  file('a.txt', 'one')
  await assert.rejects(look('cat a.txt'), /This tool is not allowed/)
  assert.equal(await look('git diff'), undefined)
})

test('a repository above the workspace is not read', async t => {
  const { cwd, git } = workspace(t)
  git('init', '-q')
  mkdirSync(join(cwd, 'inner'))
  const scope = workspaceScope(join(cwd, 'inner'))
  assert.equal(await inspect('git log', 'bash', { scope, cwd: join(cwd, 'inner'), permits: () => true, signal: new AbortController().signal }), undefined)
})

test('one yes covers a kind of everyday check, inside the folder only', () => {
  const kinds: Record<string, string[]> = {
    'pnpm test …': ['pnpm test', 'pnpm run test --watch', 'pnpm test test/a.test.ts 2>&1', 'pnpm --filter web test'],
    'npm run lint …': ['npm run lint', 'npm run lint -- src'],
    'pnpm run typecheck …': ['pnpm typecheck', 'pnpm run typecheck'],
    'pnpm install …': ['pnpm install --frozen-lockfile', 'pnpm i'],
    'node --test …': ['node --test', 'node --test test/a.test.js', 'node --experimental-strip-types --test a.ts'],
    'npx tsc …': ['npx tsc --noEmit'],
    'eslint …': ['eslint src'],
    'eslint --fix …': ['eslint src --fix'],
    'python -m pytest …': ['python -m pytest -q tests'],
    'cargo build …': ['cargo build --release'],
    'dotnet test …': ['dotnet test -c Release'],
    'go test …': ['go test ./...'],
    'git add …': ['git add -A', 'git add src/a.ts'],
    'git commit …': ['git commit -m "remove the release script"', 'git commit -am x'],
    'git status …': ['git status', 'git status -sb'],
    'git diff …': ['git diff HEAD~1'],
    'make test …': ['make test'],
  }
  for (const [kind, commands] of Object.entries(kinds)) for (const command of commands) assert.equal(rememberFor(command, 'bash'), kind, command)
  assert.equal(rememberFor('pnpm test | Select-Object -Last 20', 'pwsh'), 'pnpm test …')
})

test('anything else is remembered word for word, and what removes or publishes never is', () => {
  for (const command of ['npm install left-pad', 'node script.js', 'npx thing', 'pnpm exec node one.js', 'pnpm dlx x', 'pnpm test ../other',
    'pnpm test --dir other', 'pnpm --filter ../x test', 'pnpm -C .. test', 'npm test --prefix=/x', 'node --test C:/x', 'node --test --import ./x.js',
    'node --test > out', 'pnpm test && curl x', 'pnpm test; echo', 'pnpm test | sh', 'pnpm test $(x)', 'pnpm test\ncurl x', 'cargo run', 'go test -exec x', 'make -f x', 'make CC=x',
    'git -C .. status', 'git commit -m x --no-verify', 'git fetch https://x', 'git status && x', 'npm run "a b"', 'npm run lint -- --fix', "pnpm test 'a\" b'"]) {
    assert.equal(rememberFor(command, 'bash'), command)
  }
  for (const command of ['rm -rf build', 'pnpm test; rm x', 'Remove-Item x', '"x" | del', 'git push', 'git push origin main', 'git -C x push --force', 'git reset --hard', 'git clean -fdx',
    'git checkout .', 'git restore .', 'git branch -D main', 'git rebase main', 'git stash drop', 'git commit --amend', 'npm publish', 'pnpm run deploy', 'pnpm run deploy:prod',
    'pnpm run post-release', 'gh release create', 'node -e "1"', 'node --eval=1', 'python -c x', 'powershell -NoProfile -Command ls', '& "C:/x/node.exe" -e 1', 'bash -c ls', 'cmd /c dir',
    'iex x', 'node -r ./x --test', 'docker push x', 'sudo x']) {
    assert.equal(rememberFor(command, 'pwsh'), undefined, command)
  }
})
