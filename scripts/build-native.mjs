// Builds the native hook binaries (native/) for this machine and copies them
// to dist/bin/<platform>-<arch>/. Optional by design: without cargo the build
// still succeeds and meetUp falls back to hook.js / statusline.js (see
// src/main/hookLaunch.ts). With cargo present, a failed compile fails loudly.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const ext = process.platform === 'win32' ? '.exe' : '';
const out = join('dist', 'bin', `${process.platform}-${process.arch}`);
// Packaging copies one folder per target platform; keep them all present.
for (const dir of ['darwin-arm64', 'darwin-x64', 'win32-x64', `${process.platform}-${process.arch}`]) mkdirSync(join('dist', 'bin', dir), { recursive: true });

if (process.env.MEETUP_NATIVE_HOOKS === '0' || spawnSync('cargo', ['--version'], { stdio: 'ignore' }).status !== 0) {
  console.log('native hooks: skipped (no cargo, or MEETUP_NATIVE_HOOKS=0) — meetUp will use hook.js / statusline.js');
} else {
  execFileSync('cargo', ['build', '--release', '--locked', '--quiet', '--manifest-path', join('native', 'Cargo.toml')], { stdio: 'inherit' });
  for (const name of ['meetup-hook', 'meetup-statusline']) copyFileSync(join('native', 'target', 'release', `${name}${ext}`), join(out, `${name}${ext}`));
  console.log(`native hooks → ${out}`);
}
