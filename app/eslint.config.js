const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['dist/'] },
  js.configs.recommended,
  { languageOptions: { sourceType: 'commonjs', globals: globals.node }, rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
  { files: ['ui/**', 'src/tab-preload.js', 'test/app.test.js'], languageOptions: { globals: globals.browser } },
  { files: ['test/app.test.js'], languageOptions: { globals: { state: 'readonly', busy: 'readonly', ready: 'readonly', current: 'readonly' } } },
];
