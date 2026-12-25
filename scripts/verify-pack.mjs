import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packagesDir = path.join(root, 'packages');
const failures = [];

for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const pkg = JSON.parse(readFileSync(path.join(packagesDir, entry.name, 'package.json'), 'utf8'));
  const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--workspace=' + pkg.name], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const result = JSON.parse(output)[0];
  const files = new Set(result.files.map((item) => item.path));
  const targets = [];
  if (pkg.main) targets.push(['main', pkg.main]);
  if (pkg.types) targets.push(['types', pkg.types]);
  for (const [subpath, value] of Object.entries(pkg.exports ?? {})) {
    if (typeof value === 'string') {
      targets.push(['exports.' + subpath, value]);
    } else if (value && typeof value === 'object') {
      for (const [condition, target] of Object.entries(value)) {
        if (typeof target === 'string' && (condition === 'import' || condition === 'types' || condition === 'default')) {
          targets.push(['exports.' + subpath + '.' + condition, target]);
        }
      }
    }
  }
  for (const [label, target] of targets) {
    const relative = target.replace(/^\.\//, '');
    if (!files.has(relative)) failures.push(`${pkg.name}: ${label} -> ${relative} missing from npm tarball`);
  }
}

if (failures.length) {
  console.error('Package tarball verification failed:\n' + failures.join('\n'));
  process.exit(1);
}
console.log('All workspace package export targets verified in npm pack dry-run.');
