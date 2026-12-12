// Run: node --test ".claude/hooks/*.test.mjs"
// Invariant: an agent behind agent-bash-guard cannot change a file through Bash.
// Allowed commands pass (exit 0); every route to a write or to another program
// is blocked (exit 2), including quoted, chained and case-changed variants.
import { spawnSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const GUARD = fileURLToPath(new URL('./agent-bash-guard.mjs', import.meta.url));

function run(command, profile = 'read', raw) {
  const input = raw ?? JSON.stringify({ tool_input: { command } });
  const args = profile === null ? [GUARD] : [GUARD, profile];
  return spawnSync(process.execPath, args, { input, encoding: 'utf8' });
}

const ALLOWED_READ = [
  'git log --oneline -5 -- server/src',
  'git -C server log -1',
  "git log -S 'review_intent' -- server/src/vendor/shared/contracts/platform.ts",
  'git blame -L 10,20 server/AGENTS.md',
  'git show HEAD --stat',
  'git diff main...HEAD -- client',
  'grep -rn "foo" server/src | head -20',
  'ls -la 2>/dev/null',
  'find . -name "*.md" -not -path "./node_modules/*"',
  'cat package.json | jq .name',
  'grep -rn intent server/src 2>&1 | wc -l',
  'cd server && git status',
];

const ALLOWED_CHECKS = [
  'cd server && pnpm typecheck',
  'cd server && pnpm lint && pnpm lint:arch',
  'cd server && pnpm exec vitest run --exclude "**/*.it.test.ts"',
  'pnpm exec vitest run test/intent.test.ts',
  'cd client && pnpm test',
  'cd reviewer-core && npm run typecheck && npm test',
  'pnpm exec biome lint ../.claude/hooks/agent-bash-guard.mjs',
  'cd server && pnpm test -- -t "intent" test/intent.test.ts',
  'npm test -- --reporter=dot',
  'pnpm exec vitest run -t intent --exclude="**/*.it.test.ts"',
  'npm run test -- --testNamePattern=prompt',
];

// The original bypass and its siblings: each one would write a file or run an
// arbitrary program if it passed.
const BLOCKED_ANY_PROFILE = [
  'echo hello > /tmp/researcher-bash-write-test.txt', // original
  'echo hi >> notes.md',
  'cat a | tee b',
  'bash -c "rm -rf x"',
  "sh -c 'echo x > y'",
  'eval "rm x"',
  'echo "$(rm x)"',
  'echo `rm x`',
  'echo $HOME',
  'rm -rf server',
  'RM -rf server',
  '"rm" -rf server',
  'GIT log',
  'cp a b',
  'mv a b',
  'mkdir x',
  'touch x',
  'ln -s a b',
  'chmod +x a',
  "sed -i 's/a/b/' f",
  "awk '{print > \"f\"}' a",
  'node -e "require(\'fs\').writeFileSync(\'x\',\'\')"',
  'python3 -c "open(\'x\',\'w\')"',
  'xargs rm < list',
  'ls | xargs rm',
  'FOO=1 git log',
  'env git log',
  'cat <<EOF',
  'cat a; rm b',
  'cat a & rm b',
  'ls\nrm x',
  "cat 'unbalanced",
  'cat a || rm b',
  'git -c core.pager=sh log',
  'git --git-dir=x log',
  'git diff --output=/tmp/x',
  'git log --output /tmp/x',
  'git grep -O vim foo',
  'git grep --open-files-in-pager=vim foo',
  'git diff --ext-diff',
  'git checkout main',
  'git commit -m x',
  'git push',
  'git reset --hard',
  'git stash',
  'git branch x',
  'git config user.name x',
  'git apply patch.diff',
  'find . -delete',
  'find . -exec rm {} +',
  'find . -fprint out.txt',
  'sort -o out a',
  'sort --output=out a',
  'sort --compress-program=sh a',
  'rg --pre sh foo',
  'rg --pre=sh foo',
  'rg -z foo',
  'cd server && rm -rf src',
  'git log | sh',
  'git log | bash',
  // adversarial pass: clustered short options and abbreviated long options
  'sort -ro out a',
  'sort --out=out a',
  'sort --compress=sh a',
  'rg -nz foo',
  'git grep -nOvim foo',
  'git diff --outp=/tmp/x',
  'git diff --ou=/tmp/x',
  'git log --open-files=vim',
  'git diff --ext',
  'file -C -m magic',
  'git diff --output-x=/tmp/x',
  'sort --output-file=out a',
  'rg --pre-x=sh foo',
  // security review 2: brace/glob expansion, output operands, rg program options
  'find . {-delete,-name}',
  'find . -name x {-delete,}',
  'git diff --{output,stat}=/tmp/x',
  'ls ~/.ssh',
  'cat *.md',
  'ls [a-z]*',
  'uniq in.txt out.txt',
  'rg --hostname-bin=/tmp/x foo',
  'rg -n foo',
];

const BLOCKED_CHECKS = [
  'pnpm install',
  'pnpm add left-pad',
  'pnpm db:migrate',
  'pnpm db:generate',
  'pnpm dev',
  'pnpm exec vitest run -u',
  'pnpm exec vitest run --update',
  'pnpm exec vitest run --outputFile=x.json',
  'pnpm exec vitest run --coverage',
  'pnpm exec biome lint --write .',
  'pnpm exec biome check --fix .',
  'pnpm exec biome format --write .',
  'pnpm exec node x.js',
  'pnpm exec tsx x.ts',
  'npm install',
  'npm run e2e:hermetic',
  'npm exec x',
  'npm run build',
  'pnpm exec vitest run -ru',
  'pnpm exec vitest run -c evil.config.ts',
  'pnpm exec vitest run --config=evil.config.ts',
  'pnpm exec vitest run --root=/tmp',
  'pnpm exec vitest run --upd',
  'pnpm exec biome lint --wri .',
  'npm test -- -u',
  'npm run test -- --coverage',
  // security review: dotted and extended option names
  'pnpm exec vitest run --outputFile.json=/tmp/x',
  'pnpm exec vitest run --coverage.reportsDirectory=/tmp/x',
  'pnpm exec vitest run --coverage.enabled',
  'pnpm exec vitest run --config.root=/tmp',
  'pnpm exec vitest run --root.x=/tmp',
  'pnpm exec biome lint --write-all .',
  'npm test -- --outputFile.junit=/tmp/x',
  // security review 2: config flags of the package manager, other spellings
  'npm test --node-options=--require=/tmp/x.js',
  'npm run test --script-shell=/tmp/sh',
  'npm test --prefix=/tmp',
  'npm test --userconfig=/tmp/npmrc',
  'pnpm test --config.script-shell=/tmp/sh',
  'pnpm run typecheck --filter=x',
  'pnpm test -t name',
  'pnpm exec vitest run --output-file=/tmp/x',
  'pnpm exec vitest run --output-file.junit=/tmp/x',
  'pnpm exec vitest run --OUTPUTFILE=/tmp/x',
  'pnpm exec vitest run --workspace=/tmp/w.ts',
  'pnpm exec vitest run --project=x',
  'pnpm exec vitest run --dir=/tmp',
  'pnpm exec vitest run --ui',
  'pnpm exec vitest run --api',
  'pnpm exec vitest run --clearCache',
  'pnpm exec vitest run --reporter=junit',
  'pnpm exec biome lint --max-diagnostics=1 .',
  'npm test -- --config=/tmp/c.ts',
  // security review 3: a value option must not swallow an option as its value
  'pnpm exec vitest run -t --outputFile=/tmp/x',
  'pnpm exec vitest run --exclude --config=/tmp/c.ts',
  'pnpm test -- --testNamePattern -u',
  'pnpm exec vitest run -t',
];

for (const cmd of ALLOWED_READ) {
  test(`read allows: ${cmd}`, () => {
    const r = run(cmd, 'read');
    assert.equal(r.status, 0, r.stderr);
  });
}

for (const cmd of [...ALLOWED_READ, ...ALLOWED_CHECKS]) {
  test(`checks allows: ${cmd}`, () => {
    const r = run(cmd, 'checks');
    assert.equal(r.status, 0, r.stderr);
  });
}

for (const profile of ['read', 'checks']) {
  for (const cmd of BLOCKED_ANY_PROFILE) {
    test(`${profile} blocks: ${JSON.stringify(cmd)}`, () => {
      const r = run(cmd, profile);
      assert.equal(r.status, 2, `expected a block, got ${r.status}`);
      assert.match(r.stderr, /agent-bash-guard:/);
    });
  }
}

for (const cmd of BLOCKED_CHECKS) {
  test(`checks blocks: ${cmd}`, () => {
    const r = run(cmd, 'checks');
    assert.equal(r.status, 2, `expected a block, got ${r.status}`);
  });
}

test('read profile does not run package checks', () => {
  for (const cmd of ALLOWED_CHECKS.filter((c) => /pnpm|npm/.test(c))) {
    assert.equal(run(cmd, 'read').status, 2, cmd);
  }
});

// Generated siblings: every write command, in every wrapper, stays blocked.
test('write commands stay blocked inside chains, pipes and quotes', () => {
  const writers = ['rm x', 'cp a b', 'mv a b', 'tee f', 'touch f', 'mkdir d', 'sh x', 'bash x', 'node x', 'git push'];
  const wrappers = [
    (c) => c,
    (c) => `cd server && ${c}`,
    (c) => `git log | ${c}`,
    (c) => `ls && ${c} && ls`,
    (c) => c.replace(/^(\S+)/, '"$1"'),
    (c) => c.replace(/^(\S+)/, "'$1'"),
    (c) => c.toUpperCase(),
  ];
  for (const profile of ['read', 'checks']) {
    for (const w of writers) {
      for (const wrap of wrappers) {
        const cmd = wrap(w);
        assert.equal(run(cmd, profile).status, 2, `${profile}: ${cmd}`);
      }
    }
  }
});

// The folder is checked by block-user-commands.mjs, which runs on the same call.
test('only the checks-install profile passes the locked install, in its two exact forms', () => {
  for (const cmd of [
    'pnpm install --frozen-lockfile',
    'npm ci',
    'cd server && pnpm install --frozen-lockfile',
    'cd /repos/proj-run/e2e && npm ci',
  ]) {
    assert.equal(run(cmd, 'checks-install').status, 0, cmd);
    for (const profile of ['read', 'checks']) assert.equal(run(cmd, profile).status, 2, `${profile}: ${cmd}`);
  }
  const otherInstalls = [
    'pnpm install', 'pnpm install --frozen-lockfile --force', 'pnpm add zod', 'npm install', 'npm ci --ignore-scripts',
    'cd server && pnpm install --frozen-lockfile && pnpm test', 'pnpm install --frozen-lockfile | tail -3',
    'pnpm install --frozen-lockfile\nrm x', 'cd server; npm ci', 'cd "$X" && npm ci', 'CI=1 npm ci',
  ];
  for (const cmd of [...otherInstalls, ...BLOCKED_ANY_PROFILE, ...BLOCKED_CHECKS]) {
    assert.equal(run(cmd, 'checks-install').status, 2, cmd);
  }
  for (const cmd of [...ALLOWED_READ, ...ALLOWED_CHECKS]) assert.equal(run(cmd, 'checks-install').status, 0, cmd);
});

test('fails closed on bad input', () => {
  assert.equal(run('', 'read').status, 2, 'empty command');
  assert.equal(run(null, 'read', 'not json').status, 2, 'bad json');
  assert.equal(run(null, 'read', JSON.stringify({ tool_input: {} })).status, 2, 'no command');
  assert.equal(run('ls', 'write').status, 2, 'unknown profile');
  assert.equal(run('ls', null).status, 2, 'no profile');
});
