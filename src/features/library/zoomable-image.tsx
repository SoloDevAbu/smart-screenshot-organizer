import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { NativeImage } from '@engine';

import { clampOffset, zoomAt, type Size } from './zoom';

const DOUBLE_TAP_SCALE = 2.5;
/** About 32 MB in memory while it is open: sharp when zoomed in, also for long screenshots. */
const MAX_PIXELS = 8_000_000;

interface Props {
  uri: string;
  version: number;
  image: Size;
  label: string;
  onFail: () => void;
}

/** One image that fills the screen. Pinch or double tap to zoom, drag to move. */
export function ZoomableImage({ uri, version, image, label, onFail }: Props) {
  const [view, setView] = useState<Size>({ width: 0, height: 0 });
  const [isShown, setIsShown] = useState(false);
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);

  // Turning the phone changes what fits, so start over.
  const resize = (width: number, height: number) => {
    setView({ width, height });
    scale.set(1);
    x.set(0);
    y.set(0);
  };

  const pinch = usePinchGesture({
    onUpdate: (event) => {
      'worklet';
      const from = { scale: scale.get(), x: x.get(), y: y.get() };
      const focus = { x: event.focalX, y: event.focalY };
      const next = zoomAt(from, from.scale * event.scaleChange, focus, view, image);
      scale.set(next.scale);
      x.set(next.x);
      y.set(next.y);
    },
  });
  const pan = usePanGesture({
    averageTouches: true,
    onUpdate: (event) => {
      'worklet';
      x.set(clampOffset(x.get() + event.changeX, scale.get(), view, image, 'width'));
      y.set(clampOffset(y.get() + event.changeY, scale.get(), view, image, 'height'));
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: (event) => {
      'worklet';
      const from = { scale: scale.get(), x: x.get(), y: y.get() };
      const target = from.scale > 1.01 ? 1 : DOUBLE_TAP_SCALE;
      const next = zoomAt(from, target, event, view, image);
      scale.set(withTiming(next.scale));
      x.set(withTiming(next.x));
      y.set(withTiming(next.y));
    },
  });
  const gesture = useSimultaneousGestures(pinch, pan, doubleTap);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureHandlerRootView style={styles.fill}>
      <GestureDetector gesture={gesture}>
        <View
          testID={isShown ? 'viewer-image' : 'viewer-loading'}
          style={styles.fill}
          accessible
          accessibilityRole="image"
          accessibilityLabel={isShown ? label : 'Loading screenshot'}
          onLayout={({ nativeEvent: { layout } }) => resize(layout.width, layout.height)}
        >
          {isShown ? null : <ActivityIndicator color="white" style={StyleSheet.absoluteFill} />}
          <Animated.View style={[styles.fill, style]}>
            <NativeImage
              uri={uri}
              version={version}
              maxPixels={MAX_PIXELS}
              onShow={() => setIsShown(true)}
              onFail={onFail}
              style={styles.fill}
            />
          </Animated.View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, overflow: 'hidden' } });
