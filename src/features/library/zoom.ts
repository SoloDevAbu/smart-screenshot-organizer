export interface Size {
  width: number;
  height: number;
}

export interface Zoom {
  scale: number;
  /** How far the middle of the image is from the middle of the view. */
  x: number;
  y: number;
}

export const MAX_SCALE = 8;

/** Keeps the image from being dragged out of the view. */
export function clampOffset(
  offset: number,
  scale: number,
  view: Size,
  image: Size,
  side: keyof Size,
): number {
  'worklet';
  if (image.width <= 0 || image.height <= 0) return 0;
  const fit = Math.min(view.width / image.width, view.height / image.height);
  const room = Math.max(0, (image[side] * fit * scale - view[side]) / 2);
  return Math.min(room, Math.max(-room, offset));
}

/** Changes the scale so that the point under the fingers stays where it is. */
export function zoomAt(
  from: Zoom,
  target: number,
  focus: { x: number; y: number },
  view: Size,
  image: Size,
): Zoom {
  'worklet';
  const scale = Math.min(MAX_SCALE, Math.max(1, target));
  const change = scale / from.scale;
  const focusX = focus.x - view.width / 2;
  const focusY = focus.y - view.height / 2;
  return {
    scale,
    x: clampOffset(focusX - (focusX - from.x) * change, scale, view, image, 'width'),
    y: clampOffset(focusY - (focusY - from.y) * change, scale, view, image, 'height'),
  };
}
