/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  // Without Jest's cache, the first test of a screen also waits until React Native is compiled: 4
  // seconds here, and more on GitHub's machines.
  testTimeout: 30_000,
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}', '<rootDir>/plugins/**/*.test.js'],
  moduleNameMapper: {
    '^@engine$': '<rootDir>/modules/screenshot-engine',
    '^@vault$': '<rootDir>/modules/private-vault',
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
