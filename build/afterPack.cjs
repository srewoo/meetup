// electron-builder afterPack hook: ad-hoc sign the assembled .app.
// Apple Silicon refuses to launch binaries with no/broken signature, and
// renaming + editing Info.plist invalidates Electron's original one.
// `--sign -` = ad-hoc (no Apple Developer ID needed). Fails the build loudly.

const { execFileSync } = require('node:child_process');
const { join } = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appPath = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
  console.log(`  • ad-hoc signed ${appPath}`);
};
