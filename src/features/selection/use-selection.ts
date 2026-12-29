import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { BackHandler } from 'react-native';

export interface Selection {
  /** Ids of screenshots. Null when not selecting. */
  selected: ReadonlySet<number> | null;
  start: (ids?: Iterable<number>) => void;
  /** Starts selecting if necessary. */
  toggle: (id: number) => void;
  /** Takes out screenshots that are gone. */
  drop: (ids: readonly number[]) => void;
  stop: () => void;
}

/** Lets a screen select screenshots. Pass the result to `ScreenshotGrid` and `SelectionBar`. */
export function useSelection(): Selection {
  const [selected, setSelected] = useState<ReadonlySet<number> | null>(null);
  const start = useCallback((ids: Iterable<number> = []) => setSelected(new Set(ids)), []);
  const toggle = useCallback(
    (id: number) =>
      setSelected((before) => {
        const next = new Set(before);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [],
  );
  const drop = useCallback(
    (ids: readonly number[]) =>
      setSelected((before) => {
        if (!before || !ids.some((id) => before.has(id))) return before;
        const next = new Set(before);
        for (const id of ids) next.delete(id);
        return next;
      }),
    [],
  );
  const stop = useCallback(() => setSelected(null), []);

  const isSelecting = selected !== null;
  useFocusEffect(
    useCallback(() => {
      if (!isSelecting) return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        stop();
        return true;
      });
      return () => subscription.remove();
    }, [isSelecting, stop]),
  );
  return { selected, start, toggle, drop, stop };
}
