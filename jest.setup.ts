// The native engine does not exist in Jest. Tests that need it replace these functions.
jest.mock('@engine', () => ({
  ONLY_IN_CLOUD: 'Only in iCloud',
  NativeImage: 'NativeImage',
  processImage: jest.fn(),
  getLibraryState: jest.fn(async () => null),
  listScreenshots: jest.fn(async () => ({ items: '[]', volumes: [], index: '' })),
  findExisting: jest.fn(async () => []),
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
