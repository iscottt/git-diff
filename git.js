const { execFile } = require('child_process');

function runGit(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      { cwd, maxBuffer: 128 * 1024 * 1024, encoding: 'buffer' },
      (err, stdout, stderr) => {
        if (err) {
          const msg = stderr && stderr.length ? stderr.toString('utf8').trim() : err.message;
          reject(new Error(msg || 'git 执行失败'));
          return;
        }
        resolve(stdout);
      }
    );
  });
}

async function resolveRepoRoot(startDir) {
  const out = await runGit(['rev-parse', '--show-toplevel'], startDir);
  return out.toString('utf8').trim();
}

async function currentBranch(repo) {
  try {
    const out = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repo);
    return out.toString('utf8').trim();
  } catch (e) {
    return '';
  }
}

async function listCommits(repo, limit) {
  const out = await runGit(
    ['log', `-n${limit}`, '--date=format:%Y-%m-%d %H:%M', '--pretty=format:%H%x1f%an%x1f%ad%x1f%s%x1e'],
    repo
  );
  return out
    .toString('utf8')
    .split('\x1e')
    .map((s) => s.replace(/^\n+/, ''))
    .filter(Boolean)
    .map((rec) => {
      const [hash, author, date, subject] = rec.split('\x1f');
      return { hash, author, date, subject: subject || '(无提交说明)' };
    });
}

/**
 * 解析 `git show --numstat -z --format= -M`：
 * 普通文件： "12\t3\tpath\0"
 * 重命名：  "12\t3\t\0old\0new\0"
 */
function parseNumstat(buf) {
  const parts = buf.toString('utf8').split('\0');
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const piece = parts[i];
    if (!piece) continue;
    const m = piece.match(/^(-|\d+)\t(-|\d+)\t([\s\S]*)$/);
    if (!m) continue;
    const adds = m[1] === '-' ? null : Number(m[1]);
    const dels = m[2] === '-' ? null : Number(m[2]);
    let filePath = m[3];
    let oldPath = null;
    let status = 'M';
    if (filePath === '') {
      oldPath = parts[i + 1] || '';
      filePath = parts[i + 2] || '';
      i += 2;
      status = 'R';
    }
    if (!filePath) continue;
    files.push({ path: filePath, oldPath, status, adds, dels });
  }
  return files;
}

function withStatus(f) {
  if (f.status === 'R') return f;
  if (f.adds === null || f.dels === null) return f; // 二进制
  if (f.adds === 0 && f.dels === 0) return f;
  if (f.dels === 0) return { ...f, status: 'A' };
  if (f.adds === 0) return { ...f, status: 'D' };
  return f;
}

async function listChangedFiles(repo, sha) {
  const out = await runGit(['show', '--numstat', '-z', '--format=', '--find-renames', sha], repo);
  return parseNumstat(out).map(withStatus);
}

async function readBlob(repo, ref, filePath) {
  try {
    return await runGit(['show', `${ref}:${filePath}`], repo);
  } catch (e) {
    return null; // 该版本不存在此文件（新增或删除）
  }
}

function isBinary(buf) {
  if (!buf) return false;
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

module.exports = {
  runGit,
  resolveRepoRoot,
  currentBranch,
  listCommits,
  parseNumstat,
  listChangedFiles,
  readBlob,
  isBinary
};