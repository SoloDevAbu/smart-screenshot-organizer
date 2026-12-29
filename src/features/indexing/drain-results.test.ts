/** @jest-environment node */
const mockNative = {
  readResults: jest.fn(),
  acknowledgeResults: jest.fn(async (_from: number, _to: number) => undefined),
};
jest.mock('expo', () => ({
  requireNativeModule: () => mockNative,
  requireNativeView: () => 'View',
}));

const { drainResults } = jest.requireActual<typeof import('@engine')>('@engine');

const line = (id: number) => JSON.stringify({ id, error: 'x' });

beforeEach(() => {
  mockNative.acknowledgeResults.mockClear();
  mockNative.readResults
    .mockReset()
    .mockResolvedValueOnce({ lines: [line(1), line(2)], from: 0, to: 40 })
    .mockResolvedValue({ lines: [], from: 40, to: 40 });
});

it('removes a page only after it was saved', async () => {
  const save = jest.fn(async () => {
    expect(mockNative.acknowledgeResults).not.toHaveBeenCalled();
  });
  expect(await drainResults(save)).toBe(2);
  expect(save).toHaveBeenCalledWith([
    { id: 1, error: 'x' },
    { id: 2, error: 'x' },
  ]);
  expect(mockNative.acknowledgeResults).toHaveBeenCalledWith(0, 40);
});

it('keeps the page when saving fails', async () => {
  await expect(drainResults(() => Promise.reject(new Error('full')))).rejects.toThrow('full');
  expect(mockNative.acknowledgeResults).not.toHaveBeenCalled();
});
