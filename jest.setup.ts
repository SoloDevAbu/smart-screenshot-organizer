// The native engine does not exist in Jest. Tests that need it replace these functions.
jest.mock('@engine', () => ({
  ONLY_IN_CLOUD: 'Only in iCloud',
  NativeImage: 'NativeImage',
  processImage: jest.fn(),
  getLibraryState: jest.fn(async () => null),
  listScreenshots: jest.fn(async () => ({ items: '[]', volumes: [], index: '' })),
  findExisting: jest.fn(async () => []),
  listImported: jest.fn(async () => '[]'),
  deleteImported: jest.fn(async () => undefined),
  getImportedFile: jest.fn(async (uri: string) => uri),
  shareImages: jest.fn(async (uris: string[]) => ({ count: uris.length, skipped: 0 })),
  exportImages: jest.fn(async (uris: string[]) => ({ count: uris.length, skipped: 0 })),
  setQueue: jest.fn(async () => undefined),
  hasQueuedWork: jest.fn(async () => false),
  processPending: jest.fn(async () => 0),
  drainResults: jest.fn(async () => 0),
  scheduleBackgroundWork: jest.fn(async () => undefined),
  cancelBackgroundWork: jest.fn(async () => undefined),
  getDatabaseDirectory: jest.fn(async () => '/tmp'),
  getMemoryUsage: jest.fn(async () => 0),
}));

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
