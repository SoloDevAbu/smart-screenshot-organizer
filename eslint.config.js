const { defineConfig, globalIgnores } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  globalIgnores(['android/', 'ios/', 'dist/', '.expo/', 'expo-env.d.ts']),
  expo,
  {
    files: ['*.js', 'scripts/**/*.js', 'plugins/**/*.js'],
    languageOptions: { globals: { __dirname: 'readonly', Buffer: 'readonly' } },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'modules/**/*.ts'],
    rules: {
      'no-console': 'error',
      // TypeScript allows a type and a value to share a name.
      '@typescript-eslint/no-redeclare': 'off',
      // The app is local-only. Android blocks traffic outright; this covers iOS too.
      'no-restricted-globals': [
        'error',
        ...['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map((name) => ({
          name,
          message: 'The app is offline-only: nothing may use the network.',
        })),
      ],
    },
  },
]);
