/** @jest-environment node */
import { clampOffset, MAX_SCALE, zoomAt } from './zoom';

const view = { width: 400, height: 800 };
const image = { width: 1000, height: 2000 };
const start = { scale: 1, x: 0, y: 0 };

it('keeps the touched point in place', () => {
  const focus = { x: 100, y: 200 };
  const next = zoomAt(start, 2, focus, view, image);
  // Position of the same image point on screen, before and after.
  const point = (focus.x - 200 - start.x) / start.scale;
  expect(point * next.scale + next.x + 200).toBe(focus.x);
  expect(next).toEqual({ scale: 2, x: 100, y: 200 });
});

it('never leaves the image or its limits', () => {
  expect(zoomAt(start, 99, { x: 0, y: 0 }, view, image).scale).toBe(MAX_SCALE);
  expect(zoomAt({ scale: 3, x: 400, y: 800 }, 0.2, { x: 9, y: 9 }, view, image)).toEqual(start);
  expect(clampOffset(500, 2, view, image, 'width')).toBe(200);
  // A tall image that is still narrower than the view stays in the middle.
  expect(clampOffset(500, 2, view, { width: 100, height: 1000 }, 'width')).toBe(0);
});
