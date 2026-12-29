const preset = require('jest-expo/jest-preset');

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  setupFiles: ['@shopify/flash-list/jestSetup'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  // FlashList is published as ES modules only, which Jest cannot load as they are.
  transformIgnorePatterns: preset.transformIgnorePatterns.map((pattern) =>
    pattern.replace('(?!', '(?!@shopify/flash-list|'),
  ),
  // Without Jest's cache, the first test of a screen also waits until React Native is compiled: 4
  // seconds here, and more on GitHub's machines.
  testTimeout: 30_000,
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}', '<rootDir>/plugins/**/*.test.js'],
  moduleNameMapper: {
    '^@engine$': '<rootDir>/modules/screenshot-engine',
    '^@vault$': '<rootDir>/modules/private-vault',
    '^@phone$': '<rootDir>/modules/phone-actions',
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
