import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { getDatabase } from '@/db/database';
import type { Database } from '@/db/types';
import { useIndexProgress } from '@/features/indexing/progress';

import { EMPTY_REQUEST, search } from './search';
import { useSearch } from './search-store';
import { SearchView } from './search-view';

jest.mock('@/db/database', () => ({ getDatabase: jest.fn() }));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: (effect: () => void) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
jest.mock('expo-media-library', () => ({}));
jest.mock('@/features/indexing/catch-up', () => ({ catchUp: jest.fn(async () => undefined) }));
jest.mock('./search', () => ({
  ...jest.requireActual<typeof import('./search')>('./search'),
  search: jest.fn(),
  countByCategory: async () => ({ payments: 3, travel: 1 }),
  listTags: async () => [{ id: 4, name: 'Work' }],
}));

const mockSearch = jest.mocked(search);
const item = (id: number) => ({
  id,
  asset_id: null,
  uri: `file:///${id}.png`,
  taken_at: id,
  modified_at: 0,
  width: 1,
  height: 2,
  byte_size: 1,
  category: 'payments' as const,
  is_favorite: 0 as const,
  status: 1 as const,
});
const page = (ids: number[], hasMore = false, understood: string[] = []) => ({
  items: ids.map(item),
  hasMore,
  understood,
});

beforeEach(() => {
  jest.mocked(getDatabase).mockResolvedValue({} as Database);
  mockSearch.mockReset().mockResolvedValue(page([]));
  useSearch.setState({ request: EMPTY_REQUEST, answered: EMPTY_REQUEST, items: [], failed: false });
});

const type = (text: string) => fireEvent.changeText(screen.getByTestId('search-field'), text);

it('starts with the categories in use, and opens one', async () => {
  mockSearch.mockResolvedValue(page([1, 2, 3]));
  await render(<SearchView />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Payments, 3 screenshots' }));
  expect(await screen.findByText('3 results')).toBeTruthy();
  expect(mockSearch.mock.lastCall?.[1]).toEqual({ ...EMPTY_REQUEST, category: 'payments' });

  await fireEvent.press(screen.getByRole('button', { name: 'Payments' }));
  expect(await screen.findByText('Find any screenshot')).toBeTruthy();
});

it('gives each category the full width when the text of the phone is very large', async () => {
  const size = { width: 390, height: 844, scale: 3 };
  const useSize = jest.spyOn(jest.requireActual('react-native'), 'useWindowDimensions');
  useSize.mockReturnValue({ ...size, fontScale: 1 });
  await render(<SearchView />);
  const tile = await screen.findByTestId('category-payments');
  expect(tile.props.className).toContain('min-w-[45%]');
  useSize.mockReturnValue({ ...size, fontScale: 3.1 });
  await screen.rerender(<SearchView />);
  expect(screen.getByTestId('category-payments').props.className).toContain('min-w-full');
  useSize.mockRestore();
});

it('searches once after typing and says what was understood', async () => {
  mockSearch.mockResolvedValue(page([1], false, ['last week']));
  await render(<SearchView />);
  await type('las');
  await type('last week');
  expect(await screen.findByText('1 result · also matching last week')).toBeTruthy();
  expect(mockSearch).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Clear search' }));
  expect(await screen.findByText('Find any screenshot')).toBeTruthy();
});

it('drops a late answer to an older search', async () => {
  let answerOld = (_: ReturnType<typeof page>) => {};
  mockSearch
    .mockImplementationOnce(() => new Promise((resolve) => (answerOld = resolve)))
    .mockResolvedValue(page([1, 2]));
  await render(<SearchView />);
  await fireEvent.press(screen.getByRole('button', { name: 'This year' }));
  await waitFor(() => expect(mockSearch).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByRole('button', { name: 'Last 7 days' }));
  expect(await screen.findByText('2 results')).toBeTruthy();
  await act(async () => answerOld(page([9])));
  expect(screen.getByText('2 results')).toBeTruthy();
});

it('adds the next page without repeats', async () => {
  mockSearch.mockResolvedValueOnce(page([5, 4], true)).mockResolvedValueOnce(page([4, 3]));
  await render(<SearchView />);
  await fireEvent.press(screen.getByRole('button', { name: 'This year' }));
  // The grid asks for more by itself, because the first page does not fill the screen.
  await screen.findByText('3 results');
  expect(useSearch.getState().items.map(({ id }) => id)).toEqual([5, 4, 3]);
  expect(mockSearch.mock.lastCall?.[2]).toEqual({ offset: 2 });
});

it('says when nothing was found, and when the search failed', async () => {
  await render(<SearchView />);
  await type('zzz');
  expect(await screen.findByText('Nothing found')).toBeTruthy();
  mockSearch.mockRejectedValueOnce(new Error('disk')).mockResolvedValue(page([1]));
  await type('zzzz');
  expect(await screen.findByText('Search did not work')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('1 result')).toBeTruthy();
});

it('switches off a tag that no longer exists', async () => {
  useSearch.setState({ request: { ...EMPTY_REQUEST, tagId: 99 } });
  await render(<SearchView />);
  expect(await screen.findByText('#Work')).toBeTruthy();
  expect(useSearch.getState().request.tagId).toBeNull();
});

it('shows new matches as soon as their text was read, and stops when it is closed', async () => {
  const { unmount } = await render(<SearchView />);
  await type('hotel');
  expect(await screen.findByText('Nothing found')).toBeTruthy();
  mockSearch.mockResolvedValue(page([1]));
  await act(() => useIndexProgress.setState({ revision: 1 }));
  expect(await screen.findByText('1 result')).toBeTruthy();

  await unmount();
  mockSearch.mockClear();
  useIndexProgress.setState({ revision: 2 });
  await Promise.resolve();
  expect(mockSearch).not.toHaveBeenCalled();
});

it.each(['refresh first', 'more first'])('never loses a loaded page: %s', async (order) => {
  const all = Array.from({ length: 150 }, (_, index) => index + 1);
  mockSearch.mockImplementation(async (_db, _request, { offset = 0, limit = 60 } = {}) => {
    // A longer list takes longer to load.
    for (let tick = 0; tick < limit / 10; tick += 1) await Promise.resolve();
    return page(all.slice(offset, offset + limit), all.length > offset + limit);
  });
  const request = { ...EMPTY_REQUEST, text: 'hotel' };
  const items = all.slice(0, 60).map(item);
  useSearch.setState({ request, answered: request, items, hasMore: true });
  const { refresh, loadMore } = useSearch.getState();
  const tasks = order === 'refresh first' ? [refresh, loadMore] : [loadMore, refresh];
  await Promise.all(tasks.map((task) => task()));
  expect(useSearch.getState().items.map(({ id }) => id)).toEqual(all.slice(0, 120));
});
