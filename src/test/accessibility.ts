import { act, screen } from '@testing-library/react-native';
import postcss, { type AtRule, type Rule } from 'postcss';
import { processColor, StyleSheet } from 'react-native';
import tailwind from 'tailwindcss';

import tailwindConfig from '../../tailwind.config.js';

/**
 * Android asks for 48, iOS for 44. In Tailwind's units, 48 is `min-h-12`.
 */
const MIN_TARGET = 48;
/** People can double the size of all text in the settings of their phone. */
const LARGEST_TEXT = 2;
/** As set in metro.config.js. */
const REM = 16;

const INTERACTIVE_ROLES = [
  'button',
  'checkbox',
  'imagebutton',
  'link',
  'menuitem',
  'radio',
  'switch',
  'tab',
  'togglebutton',
];
const ROLES_WITH_CHECK = ['checkbox', 'radio', 'switch'];
const IMAGES = ['Image', 'NativeImage'];

type Mode = 'light' | 'dark';
type Style = Record<string, string | number | undefined>;
type Color = { r: number; g: number; b: number; a: number };
type Element = typeof screen.container;

const isElement = (node: Element | string): node is Element => typeof node !== 'string';

// ---- Styles. Jest does not run NativeWind, so the class names are still there to look up. ----

const classStyles = new Map<string, Record<Mode, Style>>();

function readValue(property: string, value: string): string | number {
  const text = value.replace(/var\([^,()]+, *([^()]+)\)/g, '$1');
  const size = /^(-?[\d.]+)(rem|px)?$/.exec(text);
  // A line height without a unit is a factor, which no style here uses.
  if (size) return Number(size[1]) * (size[2] === 'rem' ? REM : 1);
  return property.startsWith('flex') && text.startsWith('1 ') ? 1 : text;
}

const toCamelCase = (name: string) =>
  name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

/** Asks Tailwind what the class names mean, with the app's own colors. */
async function learnClasses(names: string[]): Promise<void> {
  const unknown = names.filter((name) => !classStyles.has(name));
  if (unknown.length === 0) return;
  for (const name of unknown) classStyles.set(name, { light: {}, dark: {} });
  const config = {
    ...tailwindConfig,
    content: [{ raw: unknown.join(' ') }],
    corePlugins: { preflight: false },
  };
  const { root } = await postcss([tailwind(config)]).process('@tailwind utilities;', {
    from: undefined,
  });
  root.walkRules((rule: Rule) => {
    const [name = '', part] = rule.selector.slice(1).replaceAll('\\', '').split('::');
    const styles = classStyles.get(name);
    // Skips states such as `active:`, which last only as long as the touch.
    if (!styles) return;
    const isDark =
      rule.parent?.type === 'atrule' && (rule.parent as AtRule).params.includes('dark');
    rule.walkDecls(({ prop, value }) => {
      if (!prop.startsWith('--')) {
        styles[isDark ? 'dark' : 'light'][toCamelCase(part ? `${part}-${prop}` : prop)] = readValue(
          prop,
          value,
        );
      }
    });
  });
}

const namesIn = (classes: unknown) =>
  typeof classes === 'string' ? classes.split(/\s+/).filter(Boolean) : [];

function styleOfClasses(classes: unknown, mode: Mode): Style {
  const names = namesIn(classes);
  const parts = names.map((name) => classStyles.get(name));
  return Object.assign(
    {},
    ...parts.map((part) => part?.light),
    ...(mode === 'dark' ? parts.map((part) => part?.dark) : []),
  );
}

const styleOf = ({ props }: Element, mode: Mode): Style => ({
  ...styleOfClasses(props.className, mode),
  ...(StyleSheet.flatten(props.style) as Style | undefined),
});

// ---- Colors ----

function readColor(value: unknown): Color | null {
  const color = typeof value === 'string' ? processColor(value) : null;
  if (typeof color !== 'number') return null;
  const [a, r, g, b] = [24, 16, 8, 0].map((shift) => (color >>> shift) & 255) as [
    number,
    number,
    number,
    number,
  ];
  return { r, g, b, a: a / 255 };
}

const mix = (top: Color, below: Color): Color => ({
  r: top.r * top.a + below.r * (1 - top.a),
  g: top.g * top.a + below.g * (1 - top.a),
  b: top.b * top.a + below.b * (1 - top.a),
  a: 1,
});

function luminance({ r, g, b }: Color): number {
  const [red, green, blue] = [r, g, b].map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** As defined by WCAG: from 1, which is invisible, to 21. */
export function contrast(text: Color, background: Color): number {
  const [light, dark] = [luminance(mix(text, background)), luminance(background)].sort(
    (a, b) => b - a,
  ) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const WHITE = { r: 255, g: 255, b: 255, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };

/** What can be behind an element. Two colors when a picture may be there: the worst cases. */
function backgroundsOf(element: Element, mode: Mode): Color[] {
  const layers: Color[] = [];
  // Tests often show only a part of a screen. The rest of it has the color of a page.
  const page = styleOfClasses('bg-surface dark:bg-surface-dark', mode).backgroundColor;
  let bases = [readColor(page) ?? WHITE];
  for (let node: Element | null = element; node; node = node.parent) {
    const style = styleOf(node, mode);
    const color = readColor(style.backgroundColor);
    if (color?.a === 1) {
      bases = [color];
      break;
    }
    if (color && color.a > 0) layers.push(color);
    const isOnPicture = node.parent?.children.some(
      (sibling) => isElement(sibling) && IMAGES.includes(sibling.type),
    );
    if (style.position === 'absolute' && (layers.length > 0 || isOnPicture)) {
      bases = [WHITE, BLACK];
      break;
    }
  }
  return bases.map((base) => layers.reduceRight((below, layer) => mix(layer, below), base));
}

// ---- Sizes. Jest does no layout, so these are the sizes that the styles promise. ----

const number = (value: unknown): number => (typeof value === 'number' ? value : 0);

function padding(style: Style, axis: 'height' | 'width'): number {
  const [start, end, both] =
    axis === 'height'
      ? (['paddingTop', 'paddingBottom', 'paddingVertical'] as const)
      : (['paddingLeft', 'paddingRight', 'paddingHorizontal'] as const);
  const rest = style[both] ?? style.padding;
  return number(style[start] ?? rest) + number(style[end] ?? rest);
}

const fontSize = (style: Style) => number(style.fontSize) || 14;

/** At normal text size, with every text on one line. Zero when the content does not say. */
function sizeOf(element: Element, axis: 'height' | 'width', mode: Mode): number {
  const style = styleOf(element, mode);
  const fixed = Math.max(
    number(style[axis]),
    number(style[axis === 'height' ? 'minHeight' : 'minWidth']),
  );
  let content: number;
  if (element.type === 'Text') {
    content =
      axis === 'height'
        ? number(style.lineHeight) || fontSize(style) * 1.2
        : // An average letter is about half as wide as it is high.
          textOf(element).length * fontSize(style) * 0.5;
  } else {
    const sizes = element.children.filter(isElement).map((child) => sizeOf(child, axis, mode));
    const isAlong = (style.flexDirection === 'row') === (axis === 'width');
    content = isAlong ? sizes.reduce((sum, size) => sum + size, 0) : Math.max(0, ...sizes);
  }
  return Math.max(fixed, content > 0 ? content + padding(style, axis) : 0);
}

function hitSlop({ props }: Element, axis: 'height' | 'width'): number {
  const slop: unknown = props.hitSlop;
  if (typeof slop === 'number') return slop * 2;
  const sides = (slop ?? {}) as Record<string, number | undefined>;
  return axis === 'height'
    ? number(sides.top) + number(sides.bottom)
    : number(sides.left) + number(sides.right);
}

/** Whether the element takes the whole width it can get, which is then wide enough. */
function isStretched(element: Element, mode: Mode): boolean {
  const { parent } = element;
  const { alignSelf, flex } = styleOf(element, mode);
  if (!parent || flex === 1) return true;
  const outer = styleOf(parent, mode);
  const isRow = outer.flexDirection === 'row' || parent.parent?.props.horizontal === true;
  const alignment = alignSelf ?? outer.alignItems ?? 'stretch';
  return !isRow && alignment === 'stretch';
}

// ---- Rules ----

function textOf(node: Element | string): string {
  return isElement(node) ? node.children.map(textOf).join('') : node;
}

const isHidden = ({ props }: Element) =>
  props.accessibilityElementsHidden === true ||
  props['aria-hidden'] === true ||
  props.importantForAccessibility === 'no-hide-descendants';

const isInteractive = ({ type, props }: Element) =>
  type !== 'TextInput' &&
  (typeof props.onClick === 'function' ||
    INTERACTIVE_ROLES.includes(props.accessibilityRole ?? props.role));

const isDisabled = ({ props }: Element) =>
  props.accessibilityState?.disabled === true || props['aria-disabled'] === true;

const labelOf = ({ props }: Element): string =>
  props.accessibilityLabel ?? props['aria-label'] ?? '';

const nameOf = (element: Element) => (labelOf(element) || textOf(element)).trim();

function* ancestorsOf(element: Element) {
  for (let node = element.parent; node; node = node.parent) yield node;
}
const hasAncestor = (element: Element, test: (ancestor: Element) => boolean) =>
  [...ancestorsOf(element)].some(test);

function describe(element: Element): string {
  const { type, props } = element;
  const kind = props.accessibilityRole ?? props.role ?? type;
  const name = nameOf(element).slice(0, 40) || props.testID;
  return name ? `${kind} "${name}"` : `${kind} without a name`;
}

function* checkInteractive(element: Element, mode: Mode): Generator<string> {
  const { props } = element;
  const role = props.accessibilityRole ?? props.role;
  const isInsideText = element.parent?.type === 'Text';
  if (!nameOf(element)) yield 'needs a text or an accessibilityLabel';
  if (!role) yield 'needs an accessibilityRole';
  if (ROLES_WITH_CHECK.includes(role)) {
    if ((props.accessibilityState?.checked ?? props['aria-checked']) === undefined) {
      yield 'needs accessibilityState.checked';
    }
  }
  if (hasAncestor(element, (ancestor) => ancestor.props.accessible === true)) {
    yield 'is inside another accessible element, so VoiceOver cannot reach it';
  }
  for (const axis of ['height', 'width'] as const) {
    const size = sizeOf(element, axis, mode);
    if (size === 0 || isInsideText) continue;
    if (axis === 'width' && isStretched(element, mode)) continue;
    const reach = Math.round(size + hitSlop(element, axis));
    if (reach < MIN_TARGET) {
      yield `is about ${reach} in ${axis}, and fingers need ${MIN_TARGET}`;
    }
  }
}

function* checkContrast(element: Element, mode: Mode): Generator<string> {
  if (isDisabled(element) || hasAncestor(element, isDisabled)) return;
  const isInput = element.type === 'TextInput';
  if (!isInput && textOf(element).trim() === '') return;
  const style = styleOf(element, mode);
  // Text inside text has the color of the outer one.
  if (element.parent?.type === 'Text' && style.color === undefined) return;
  const isLarge =
    fontSize(style) >= 24 || (fontSize(style) >= 18.66 && number(style.fontWeight) >= 700);
  const needed = isLarge ? 3 : 4.5;
  const colors: [string, unknown][] = [['text', style.color ?? '#000000']];
  if (isInput && element.props.placeholder) {
    // Without a color, this is what iOS uses.
    const { placeholderTextColor } = element.props;
    colors.push(['placeholder', placeholderTextColor ?? style.placeholderColor ?? '#C7C7CD']);
  }
  for (const [what, value] of colors) {
    const color = readColor(value);
    if (!color) continue;
    const found = Math.min(...backgroundsOf(element, mode).map((base) => contrast(color, base)));
    if (found < needed) {
      yield `has ${what} with a contrast of ${found.toFixed(1)} in ${mode} mode, and needs ${needed}`;
    }
  }
}

function* checkLargeText(element: Element, mode: Mode): Generator<string> {
  const { allowFontScaling, maxFontSizeMultiplier } = element.props;
  const limit = maxFontSizeMultiplier ?? LARGEST_TEXT;
  const isLargeEnough = limit >= LARGEST_TEXT || fontSize(styleOf(element, mode)) * limit >= 48;
  if (allowFontScaling === false || !isLargeEnough) {
    yield 'must grow with the text size of the phone';
  }
  const needed = sizeOf(element, 'height', mode) * LARGEST_TEXT;
  for (const ancestor of ancestorsOf(element)) {
    if (ancestor.type === 'RCTScrollView') return;
    const { height } = styleOf(ancestor, mode);
    if (typeof height === 'number' && height < needed) {
      yield `is cut off at large text sizes by a fixed height of ${height}. Use a minimum height`;
    }
  }
}

function* checkElement(element: Element, mode: Mode): Generator<string> {
  const { type, props } = element;
  if (isInteractive(element)) yield* checkInteractive(element, mode);
  if (type === 'TextInput') {
    if (props.placeholderClassName !== undefined) {
      yield 'has a placeholderClassName, which does nothing. Use `placeholder:` in className';
    }
    if (!labelOf(element)) yield 'needs an accessibilityLabel, because its placeholder disappears';
    if (sizeOf(element, 'height', mode) < MIN_TARGET) yield `needs a height of ${MIN_TARGET}`;
  }
  if (type === 'Text' || type === 'TextInput') {
    yield* checkContrast(element, mode);
    yield* checkLargeText(element, mode);
  }
  if (IMAGES.includes(type) && props.accessible !== false) {
    const isNamed = (node: Element) => labelOf(node) !== '';
    if (!isNamed(element) && !hasAncestor(element, isNamed)) {
      yield 'needs an accessibilityLabel, on itself or around it. Use accessible={false} for decoration';
    }
  }
}

function listVisible(element: Element): Element[] {
  if (isHidden(element)) return [];
  return [element, ...element.children.filter(isElement).flatMap(listVisible)];
}

/**
 * Lists what would keep people from using what is on the screen now: with a screen reader, with
 * large text, with weak eyesight or with unsteady hands, in light and dark mode.
 */
export async function findAccessibilityProblems(): Promise<string[]> {
  const elements = listVisible(screen.container);
  // `act`, because lists go on working while this waits.
  await act(() =>
    learnClasses([
      ...namesIn('bg-surface dark:bg-surface-dark'),
      ...elements.flatMap(({ props }) => [...namesIn(props.className)]),
    ]),
  );
  const problems = new Set<string>();
  for (const mode of ['light', 'dark'] as const) {
    for (const element of elements) {
      for (const problem of checkElement(element, mode)) {
        problems.add(`${describe(element)} ${problem}.`);
      }
    }
  }
  return [...problems];
}

function isAnythingShown(): boolean {
  try {
    return screen.container !== null;
  } catch {
    return false; // The test has rendered nothing.
  }
}

/**
 * Fails if there is a problem. Runs by itself at the end of every test in a .tsx file, so call it
 * only for what a test shows in between.
 */
export async function expectAccessible(): Promise<void> {
  if (!isAnythingShown()) return;
  const problems = await findAccessibilityProblems();
  if (problems.length > 0) {
    throw new Error(`Not everybody can use this screen:\n- ${problems.join('\n- ')}`);
  }
}
