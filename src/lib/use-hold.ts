import { useRef } from 'react';
import type { GestureResponderEvent } from 'react-native';

/** The same as React Native's own limit. */
const HOLD = 500;

/** When the finger moved, on the phone's clock, however late this event arrives. */
const timeOf = ({ nativeEvent }: GestureResponderEvent): number | undefined =>
  nativeEvent?.changedTouches?.[0]?.timestamp ?? nativeEvent?.timestamp;

/**
 * Props for a `Pressable` that does something else when it is held. React Native notices holding with
 * a timer. While the app is busy, the timer is late, and a finger that was held for seconds counts as
 * a tap. So this also looks at how long it really was down.
 */
export function useHold(onTap: () => void, onHold: (() => void) | undefined) {
  const start = useRef<number | undefined>(undefined);
  return {
    onPressIn: (event: GestureResponderEvent) => {
      start.current = timeOf(event);
    },
    onPress: (event: GestureResponderEvent) => {
      const [from, to] = [start.current, timeOf(event)];
      // A screen reader taps without a finger.
      start.current = undefined;
      const wasHeld = from !== undefined && to !== undefined && to - from >= HOLD;
      if (onHold && wasHeld) onHold();
      else onTap();
    },
    onLongPress: onHold,
  };
}
