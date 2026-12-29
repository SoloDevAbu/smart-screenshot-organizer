// The native engine does not exist in Jest. Tests that need it replace these functions.
jest.mock('@engine', () => ({
  ONLY_IN_CLOUD: 'Only in iCloud',
  NativeImage: 'NativeImage',
  processImage: jest.fn(),
  getLibraryState: jest.fn(async () => null),
  listScreenshots: jest.fn(async () => ({ items: '[]', volumes: [], index: '' })),
  findExisting: jest.fn(async () => []),
  digestFile: jest.fn(async (uri: string) => uri),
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

jest.mock('@phone', () => ({
  NO_APP: 'ERR_NO_APP',
  CALENDAR_OFF: 'ERR_CALENDAR_OFF',
  setReminders: jest.fn(async () => undefined),
  getReminderAccess: jest.fn(async () => ({ notifications: 'on', isExact: true })),
  requestNotifications: jest.fn(async () => ({ notifications: 'on', isExact: true })),
  openExactAlarmSettings: jest.fn(async () => undefined),
  takeOpenedReminder: jest.fn(async () => null),
  onOpenReminder: jest.fn(() => () => undefined),
  addCalendarEvent: jest.fn(async () => undefined),
}));

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

// Everything that a component test leaves on the screen has to be usable for everybody. Loaded only
// here, because the other tests run without React Native.
if (expect.getState().testPath?.endsWith('.tsx')) {
  afterEach(async () => {
    const { expectAccessible } =
      jest.requireActual<typeof import('@/test/accessibility')>('@/test/accessibility');
    await expectAccessible();
  });
}
