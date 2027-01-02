// Makes a double-clickable app in dist/. Run with: npm run package
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');

async function main() {
  const { packager } = await import('@electron/packager');
  const mac = process.platform === 'darwin';
  const [folder] = await packager({
    dir: root, out: path.join(root, 'dist'), overwrite: true, name: 'Agentic Browser',
    appBundleId: 'io.github.yilmaztr.agenticbrowser', appCategoryType: 'public.app-category.productivity',
    ignore: [/^\/(test|build|dist)($|\/)/, /^\/\.gitignore$/], prune: true,
    ...(mac && { icon: path.join(__dirname, 'icon.icns') }),
    extendInfo: {
      NSCameraUsageDescription: 'Websites you allow can use the camera.',
      NSMicrophoneUsageDescription: 'Websites you allow can use the microphone.',
      NSLocationUsageDescription: 'Websites you allow can see your location.',
    },
  });
  if (mac) {
    const app = path.join(folder, 'Agentic Browser.app');
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' }); // for use on this Mac only
    console.log(app);
  } else console.log(folder);
}
main().catch(error => { console.error(error); fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true }); process.exit(1); });
