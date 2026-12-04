/* 端到端验证 git 取数逻辑：建临时仓库，造增删改重命名，再跑真实命令 */
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const git = require('../git');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gsd-'));
const sh = (args) => execFileSync('git', args, { cwd: tmp, encoding: 'utf8' });

function write(rel, content) {
  const p = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

(async () => {
  sh(['init', '-q']);
  sh(['config', 'user.email', 'test@example.com']);
  sh(['config', 'user.name', 'Test']);

  // 第 1 次提交：三个文件
  write('src/a.js', 'line1\nline2\nline3\n');
  write('src/b.js', 'export const b = 1;\n');
  write('docs/old.md', '# 文档\n\n第一段内容。\n\n第二段内容。\n\n第三段内容。\n');
  sh(['add', '-A']);
  sh(['commit', '-q', '-m', 'init: 初始提交']);
  const first = sh(['rev-parse', 'HEAD']).trim();

  // 第 2 次提交：改 a、删 b、重命名 old.md
  write('src/a.js', 'line1\nline2 changed\nline3\nline4 added\n');
  fs.unlinkSync(path.join(tmp, 'src/b.js'));
  sh(['mv', 'docs/old.md', 'docs/new.md']);
  write('docs/new.md', '# 文档\n\n第一段内容。\n\n第二段内容。\n\n第三段内容。\n\n补充一段。\n');
  write('src/c.js', 'new file\n');
  sh(['add', '-A']);
  sh(['commit', '-q', '-m', 'feat: 改动 a，删除 b，重命名文档，新增 c']);
  const second = sh(['rev-parse', 'HEAD']).trim();

  // 1. 仓库根
  assert.strictEqual(await git.resolveRepoRoot(path.join(tmp, 'src')), fs.realpathSync(tmp));

  // 2. 提交列表
  const commits = await git.listCommits(tmp, 10);
  assert.strictEqual(commits.length, 2, '应有两个提交');
  assert.strictEqual(commits[0].hash, second);
  assert.ok(commits[0].subject.includes('改动 a'), '提交说明要能解析出来');
  assert.strictEqual(commits[0].author, 'Test');
  assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(commits[0].date), '日期格式正确：' + commits[0].date);

  // 3. 改动文件列表（含状态与增删行）
  const files = await git.listChangedFiles(tmp, second);
  const byPath = Object.fromEntries(files.map((f) => [f.path, f]));
  assert.strictEqual(files.length, 4, '应为 4 项改动，实际 ' + JSON.stringify(files));

  assert.strictEqual(byPath['src/a.js'].status, 'M');
  assert.strictEqual(byPath['src/a.js'].adds, 2);
  assert.strictEqual(byPath['src/a.js'].dels, 1);

  assert.strictEqual(byPath['src/b.js'].status, 'D');
  assert.strictEqual(byPath['src/b.js'].adds, 0);

  assert.strictEqual(byPath['src/c.js'].status, 'A');
  assert.strictEqual(byPath['src/c.js'].dels, 0);

  assert.strictEqual(byPath['docs/new.md'].status, 'R', '重命名应标 R');
  assert.strictEqual(byPath['docs/new.md'].oldPath, 'docs/old.md');

  // 4. 取文件内容（新旧两侧）
  const newA = await git.readBlob(tmp, second, 'src/a.js');
  assert.ok(newA.toString('utf8').includes('line4 added'));
  const oldA = await git.readBlob(tmp, `${second}^`, 'src/a.js');
  assert.ok(!oldA.toString('utf8').includes('line4 added'));
  assert.ok(oldA.toString('utf8').includes('line2'));

  // 5. 不存在的文件返回 null（新增文件的旧版本 / 删除文件的新版本）
  assert.strictEqual(await git.readBlob(tmp, `${second}^`, 'src/c.js'), null);
  assert.strictEqual(await git.readBlob(tmp, second, 'src/b.js'), null);

  // 6. 根提交没有父 → 旧版本为空，不应抛错
  assert.strictEqual(await git.readBlob(tmp, `${first}^`, 'src/a.js'), null);

  // 7. 二进制识别
  write('logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));
  assert.strictEqual(git.isBinary(fs.readFileSync(path.join(tmp, 'logo.png'))), true);
  assert.strictEqual(git.isBinary(Buffer.from('plain text')), false);

  // 8. 空输出的 numstat 不炸
  assert.deepStrictEqual(git.parseNumstat(Buffer.from('')), []);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('git 端到端全部通过 ✅  改动文件：' + files.map((f) => f.status + ':' + f.path).join(', '));
})().catch((e) => {
  console.error('测试失败：', e);
  process.exit(1);
});