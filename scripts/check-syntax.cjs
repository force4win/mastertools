/**
 * Extrae <script> inline de HTML y hace node --check (solo sintaxis).
 * Uso: node scripts/check-syntax.cjs
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const docs = path.join(__dirname, '..', 'docs');
const server = path.join(__dirname, '..', 'server');

let failed = 0;

function checkJsFile(file) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    console.log('OK  ' + path.relative(process.cwd(), file));
  } catch (err) {
    failed++;
    console.error('FAIL ' + path.relative(process.cwd(), file));
    console.error(String(err.stderr || err.message));
  }
}

function checkHtml(file) {
  const html = fs.readFileSync(file, 'utf8');
  const re = /<script(\b[^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  let idx = 0;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const code = m[2];
    if (!code.trim()) continue;
    idx++;
    const tmp = path.join(require('os').tmpdir(), `pt-check-${process.pid}-${Date.now()}-${idx}-${path.basename(file)}.js`);
    fs.writeFileSync(tmp, code, 'utf8');
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
      console.log(`OK  ${path.basename(file)} <script #${idx}>`);
    } catch (err) {
      failed++;
      console.error(`FAIL ${path.basename(file)} <script #${idx}>`);
      console.error(String(err.stderr || err.message));
    } finally {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
  }
}

function walk(dir, exts, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

const jsFiles = walk(server, ['.js'], []);
for (const f of jsFiles) checkJsFile(f);
checkJsFile(path.join(docs, 'storage.js'));

const htmlFiles = walk(docs, ['.html'], []);
for (const f of htmlFiles) checkHtml(f);

if (failed) {
  console.error(`\n${failed} fallo(s)`);
  process.exit(1);
}
console.log('\nTodo compila');
