// Local unsigned arm64 test installer only. No signing credentials or uploads.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { getCurrentFuseWire, FuseV1Options: option, FuseState } = require('@electron/fuses');
const { version, productName } = require('../package.json');

const dist = path.resolve(__dirname, '../dist');
const bundle = productName + '.app';
const id = 'io.github.yilmaztr.agenticbrowser';
const run = (tool, ...args) => execFileSync(tool, args, { encoding: 'utf8' }).trim();

async function verify(app) {
  run('codesign', '--verify', '--deep', '--strict', app);
  const plist = path.join(app, 'Contents/Info.plist');
  for (const [key, value] of Object.entries({ CFBundleIdentifier: id, CFBundleShortVersionString: version })) {
    if (run('plutil', '-extract', key, 'raw', '-o', '-', plist) !== value) throw Error('Unexpected ' + key);
  }
  if (run('lipo', '-archs', path.join(app, 'Contents/MacOS', productName)) !== 'arm64') throw Error('Expected arm64');
  const wire = await getCurrentFuseWire(app);
  const disabled = [option.RunAsNode, option.EnableNodeOptionsEnvironmentVariable, option.EnableNodeCliInspectArguments];
  if (disabled.some(key => wire[key] !== FuseState.DISABLE) || wire[option.OnlyLoadAppFromAsar] !== FuseState.ENABLE)
    throw Error('Refusing to package a testable or unexpected build');
}

async function main() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('Requires an Apple silicon Mac');
  const app = path.join(dist, productName + '-darwin-arm64', bundle);
  await verify(app);
  const work = fs.mkdtempSync(path.join(dist, 'preview-'));
  const root = path.join(work, 'root'), components = path.join(work, 'components.plist');
  fs.mkdirSync(root);
  run('ditto', app, path.join(root, bundle));
  run('pkgbuild', '--analyze', '--root', root, components);
  const list = JSON.parse(run('plutil', '-convert', 'json', '-o', '-', components));
  if (list.length !== 1 || list[0].RootRelativeBundlePath !== bundle) throw Error('Unexpected installer contents');
  run('plutil', '-replace', '0.BundleIsRelocatable', '-bool', 'false', components);
  const part = path.join(work, 'Browser.pkg');
  run('pkgbuild', '--root', root, '--component-plist', components, '--identifier', id + '.pkg',
    '--version', version, '--install-location', '/Applications', '--ownership', 'recommended', part);
  const name = 'Agentic-Browser-' + version + '-arm64-UNSIGNED.pkg';
  const pkg = path.join(work, name);
  run('productbuild', '--package', part, pkg);
  const expanded = path.join(work, 'expanded');
  run('pkgutil', '--expand-full', pkg, expanded);
  const shipped = path.join(expanded, 'Browser.pkg/Payload', bundle);
  await verify(shipped);
  for (const file of ['Contents/Resources/app.asar', 'Contents/MacOS/' + productName])
    run('cmp', path.join(app, file), path.join(shipped, file));
  const digest = run('shasum', '-a', '256', pkg).split(' ')[0];
  fs.writeFileSync(path.join(work, 'SHA256SUMS.txt'), digest + '  ' + name + '\n', { flag: 'wx' });
  console.log('Verified unsigned local preview:', pkg);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
