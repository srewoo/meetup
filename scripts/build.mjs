// Bundles every entry point with esbuild. Main/hook/scripts target Node (CJS),
// the renderer is a browser IIFE. Static renderer assets are copied as-is.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });

const node = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', sourcemap: true, logLevel: 'warning' };

await Promise.all([
  build({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.js', external: ['electron'] }),
  build({ ...node, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload/preload.js', external: ['electron'] }),
  build({ ...node, entryPoints: ['src/hook/hook.ts'], outfile: 'dist/hook/hook.js' }),
  build({ ...node, entryPoints: ['src/hook/statusline.ts'], outfile: 'dist/hook/statusline.js' }),
  build({ ...node, entryPoints: ['src/scripts/hooks-install.ts'], outfile: 'dist/scripts/hooks-install.js' }),
  build({ ...node, entryPoints: ['src/supervisor/supervisor.ts'], outfile: 'dist/supervisor/supervisor.js' }),
  build({
    bundle: true, platform: 'browser', target: 'chrome120', format: 'iife', sourcemap: true, logLevel: 'warning',
    entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer/app.js',
  }),
]);

mkdirSync('dist/renderer', { recursive: true });
cpSync('src/renderer/index.html', 'dist/renderer/index.html');
cpSync('src/renderer/styles.css', 'dist/renderer/styles.css');
cpSync('src/renderer/robot.css', 'dist/renderer/robot.css');
cpSync('src/renderer/facts.css', 'dist/renderer/facts.css');
// Windows tray icon (macOS uses a text-only menu-bar item).
mkdirSync('dist/assets', { recursive: true });
cpSync('build/icon.png', 'dist/assets/tray.png');
await import('./build-native.mjs');
console.log('meetUp built → dist/');
