// git-hook-bypass.test.mjs — прескачането на git куките маха secret-scan-а от .githooks, затова се спира.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { isCatastrophic } from "../../.claude/hooks/guard-dangerous.mjs";

const OURS = fileURLToPath(new URL("../../.githooks", import.meta.url));

const blocked = [
  "git commit --no-verify -m x",
  "git commit -n -m x",
  "git commit -nm x",
  "git commit -anm 'съобщение'",
  "git commit --no-veri -m x",
  "cd repo && git commit -m x --no-verify",
  "git -C /tmp/r push --no-verify origin клон",
  "git merge --no-verify клон",
  "git rebase --no-verify main",
  "git -c core.hooksPath=/dev/null commit -m x",
  "git -c core.hookspath= push origin клон",
  "git config core.hooksPath /dev/null",
  "git config --unset core.hooksPath",
  "bash -c 'git commit --no-verify -m x'",
  "echo $(git commit -n -m x)",
  // Втори преглед на Разбивача (27.12): настройка през средата, --config-env, псевдоними, цял раздел.
  "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x",
  "env GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/tmp git commit -m x",
  "export GIT_CONFIG_KEY_0=core.hooksPath",
  "git --config-env=core.hooksPath=X commit -m x",
  "git --config-env core.hooksPath=X commit -m x",
  "git -c alias.ci='commit --no-verify' ci -m x",
  "git config alias.ci 'commit --no-verify'",
  "git -c alias.x='!git commit -n -m y' x",
  "git config --remove-section core",
  "git config --rename-section core other",
  "git config remove-section core",
  "git pull --no-verify origin main",
  "git am -n patch.mbox",
  "git -c core.hooksPath=/tmp/чужд/.githooks commit -m x",
  // Преглед на PR #714 (Кодаджията, AI-джията): env -S и настройка, внесена от файл.
  'env -S "git commit --no-verify -m x"',
  "env --split-string='git commit -n -m x'",
  'env -S "git commit" --no-verify',
  "git -c include.path=/tmp/x commit -m y",
  "git -c includeIf.onbranch:main.path=/tmp/x push",
  "git config include.path /tmp/x",
  "git config --global includeIf.gitdir:/tmp/r/.path /tmp/x",
  "git config core.hooksPath /tmp/x 2>/dev/null",
  "git config core.hooksPath 2>/dev/null /tmp/x",
];

const allowed = [
  "git commit -m 'поправка'",
  "git commit -m 'защо --no-verify е забранен'",
  "git commit -am x",
  "git commit -uno -m x",
  "git commit -mn",
  "git commit -F msg.txt",
  "git push -n origin клон", // при push -n е пробно пускане, не прескачане
  "git push -u origin клон",
  "git config core.hooksPath .githooks",
  "git config --get core.hooksPath",
  "git config core.hooksPath",
  "git -c core.hooksPath=.githooks commit -m x",
  "git log -n 5",
  "git commit -m x -- -n",
  "grep -rn -- --no-verify tools",
  "echo 'git commit --no-verify'",
  "git config alias.st status",
  "git config alias.lg 'log --oneline -n 5'",
  "git -c alias.st=status st",
  "git config --remove-section alias",
  "git pull -n origin main",
  "GIT_AUTHOR_NAME=x git commit -m y",
  `git -c core.hooksPath=${OURS} commit -m x`,
  "echo GIT_CONFIG_KEY_0=core.hooksPath",
  // Четене с пренасочване не е запис (преглед на PR #714).
  "git config --get core.hooksPath 2>/dev/null",
  "git config core.hooksPath 2>/dev/null",
  "git config core.hooksPath 2> /dev/null",
  "git config core.hooksPath >/tmp/out.txt",
  "git config core.hooksPath 2>&1",
  "git config get core.hooksPath",
  "git config --get-all core.hooksPath",
  "git config --get include.path",
  "git config include.path",
  'env -S "git status"',
];

test("прескачане на git куките се спира", () => {
  assert.deepEqual(blocked.filter((c) => !/куки/.test(isCatastrophic(c) || "")), []);
});

test("обикновените git команди минават", () => {
  assert.deepEqual(allowed.filter((c) => isCatastrophic(c)), []);
});
