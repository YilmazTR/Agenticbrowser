// Makes a double-clickable app in dist/. Run with: npm run package
// Add `-- --testable` for a build the tests can control; do not use that one for browsing.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

const root = path.join(__dirname, '..');

async function main() {
  const { packager } = await import('@electron/packager');
  const mac = process.platform === 'darwin';
  const [folder] = await packager({
    dir: root, out: path.join(root, 'dist'), overwrite: true, name: 'Agentic Browser', asar: true,
    appBundleId: 'io.github.yilmaztr.agenticbrowser', appCategoryType: 'public.app-category.productivity',
    ignore: [/^\/(test|build|dist)($|\/)/, /^\/(\.gitignore|eslint\.config\.js)$/], prune: true,
    ...(mac && { icon: path.join(__dirname, 'icon.icns') }),
    extendInfo: {
      NSCameraUsageDescription: 'Websites you allow can use the camera.',
      NSMicrophoneUsageDescription: 'Websites you allow can use the microphone.',
      NSLocationUsageDescription: 'Websites you allow can see your location.',
    },
  });
  const app = path.join(folder, mac ? 'Agentic Browser.app' : process.platform === 'win32' ? 'Agentic Browser.exe' : 'Agentic Browser');
  // Other programs must not be able to start the browser as a plain Node.js or debugging tool.
  await flipFuses(app, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: process.argv.includes('--testable'),
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
  if (mac) {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' }); // for use on this Mac only
    console.log(app);
  } else console.log(folder);
}
main().catch(error => { console.error(error); fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true }); process.exit(1); });
