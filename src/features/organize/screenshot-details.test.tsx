import { fireEvent, render, screen } from '@testing-library/react-native';

import { getDatabase } from '@/db/database';
import type { Database } from '@/db/types';

import { chooseCategory, getScreenshotFacts } from './organize';
import { ScreenshotDetails } from './screenshot-details';

jest.mock('@/db/database', () => ({ getDatabase: jest.fn() }));
jest.mock('./organize', () => ({ chooseCategory: jest.fn(), getScreenshotFacts: jest.fn() }));

const read = jest.mocked(getScreenshotFacts);
const choose = jest.mocked(chooseCategory);

beforeEach(() => jest.mocked(getDatabase).mockResolvedValue({} as Database));

it('explains the category, lists what was found and accepts a correction', async () => {
  read
    .mockResolvedValueOnce({
      category: 'payments',
      reason: 'Found "paid to"',
      isManual: false,
      items: [{ kind: 'price', value: 'INR 500', label: 'Rs. 500' }],
    })
    .mockResolvedValue({ category: 'travel', reason: null, isManual: true, items: [] });
  await render(<ScreenshotDetails id={7} />);
  expect(await screen.findByText('Category: Payments')).toBeTruthy();
  expect(screen.getByText('Chosen automatically. Found "paid to".')).toBeTruthy();
  expect(screen.getByText('Rs. 500')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Change category' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Travel' }));
  expect(await screen.findByText('You chose this category.')).toBeTruthy();
  expect(choose).toHaveBeenCalledWith(expect.anything(), 7, 'travel');
});

it('shows nothing for a screenshot that is gone', async () => {
  read.mockResolvedValue(null);
  await render(<ScreenshotDetails id={8} />);
  expect(screen.queryByText(/Category/)).toBeNull();
});
