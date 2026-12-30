import { fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { useHold } from './use-hold';

const onTap = jest.fn();
const onHold = jest.fn();

function Tile({ canHold = true }: { canHold?: boolean }) {
  return (
    <Pressable
      {...useHold(onTap, canHold ? onHold : undefined)}
      accessibilityRole="button"
      style={{ minHeight: 48, minWidth: 48 }}
    >
      <Text className="text-ink dark:text-ink-dark">Tile</Text>
    </Pressable>
  );
}

const at = (timestamp: number) => ({ nativeEvent: { changedTouches: [{ timestamp }] } });

/** The events of a press for which React Native's own timer came too late. */
async function press(from: number, to: number) {
  await fireEvent(screen.getByText('Tile'), 'pressIn', at(from));
  await fireEvent(screen.getByText('Tile'), 'press', at(to));
}

beforeEach(() => jest.clearAllMocks());

it('knows a tap from holding by the time of the touch', async () => {
  await render(<Tile />);
  await press(1000, 1499);
  expect([onTap.mock.calls.length, onHold.mock.calls.length]).toEqual([1, 0]);
  await press(2000, 2500);
  expect([onTap.mock.calls.length, onHold.mock.calls.length]).toEqual([1, 1]);
});

it('takes a press without a finger as a tap', async () => {
  await render(<Tile />);
  await fireEvent(screen.getByText('Tile'), 'pressIn', at(1000));
  await fireEvent(screen.getByText('Tile'), 'press', { nativeEvent: {} });
  await fireEvent.press(screen.getByText('Tile'));
  expect([onTap.mock.calls.length, onHold.mock.calls.length]).toEqual([2, 0]);
});

it('is always a tap where holding does nothing', async () => {
  await render(<Tile canHold={false} />);
  await press(1000, 9000);
  expect(onTap).toHaveBeenCalledTimes(1);
});
