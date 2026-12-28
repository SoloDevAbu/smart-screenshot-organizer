import { fireEvent, render, screen } from '@testing-library/react-native';

import { processImage } from '@engine';

import { EngineCheck } from './engine-check';

jest.mock('expo-asset', () => ({
  Asset: { fromModule: () => ({ downloadAsync: async () => ({ localUri: 'file:///s.png' }) }) },
}));

const read = jest.mocked(processImage);
const image = { hash: '0'.repeat(16), width: 720, height: 480 };

async function check() {
  await render(<EngineCheck />);
  await fireEvent.press(screen.getByRole('button', { name: 'Check text recognition' }));
  return screen.findByTestId('engine-check-result');
}

it('confirms that the sample was read', async () => {
  read.mockResolvedValue({ ...image, text: 'Payment successful\nPaid to Corner Bookshop' });
  expect(await check()).toHaveTextContent(/^Working\. Read in \d+ ms/);
});

it('says so when nothing useful was read', async () => {
  read.mockResolvedValue({ ...image, text: 'P4ym' });
  expect(await check()).toHaveTextContent('Not working. The sample text was not recognized.');
});

it('shows the reason when the engine fails', async () => {
  read.mockRejectedValue(new Error('Image is not available'));
  expect(await check()).toHaveTextContent('Not working. Image is not available');
});
