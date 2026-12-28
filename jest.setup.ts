// The native engine does not exist in Jest. Tests that need it replace these functions.
jest.mock('@engine', () => ({
  processImage: jest.fn(),
  enqueue: jest.fn(async () => undefined),
  processPending: jest.fn(async () => 0),
  drainResults: jest.fn(async () => 0),
  scheduleBackgroundWork: jest.fn(async () => undefined),
  cancelBackgroundWork: jest.fn(async () => undefined),
  getDatabaseDirectory: jest.fn(async () => '/tmp'),
  getMemoryUsage: jest.fn(async () => 0),
}));
