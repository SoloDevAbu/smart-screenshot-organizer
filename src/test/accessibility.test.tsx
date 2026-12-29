import { render, screen } from '@testing-library/react-native';
import { Image, Pressable, Text, TextInput, View } from 'react-native';

import { Body, Button, Card, Page } from '@/components/ui';

import { contrast, findAccessibilityProblems } from './accessibility';

const press = () => undefined;

/** Renders something bad, and removes it before the check that follows every test. */
async function problemsOf(content: React.ReactElement): Promise<string[]> {
  await render(content);
  const problems = await findAccessibilityProblems();
  await screen.unmount();
  return problems;
}

it('measures contrast like WCAG', () => {
  const [white, black] = [255, 0].map((part) => ({ r: part, g: part, b: part, a: 1 }));
  expect(contrast(black!, white!)).toBeCloseTo(21);
  expect(contrast(white!, white!)).toBe(1);
});

it('accepts the shared components', async () => {
  const page = (
    <Page title="Library">
      <Card title="Photos">
        <Body>Some text</Body>
        <Button label="Continue" onPress={press} />
      </Card>
    </Page>
  );
  expect(await problemsOf(page)).toEqual([]);
});

it.each([
  [
    'a missing name',
    <Pressable key="1" accessibilityRole="button" onPress={press} />,
    'needs a text',
  ],
  [
    'a missing role',
    <Pressable key="1" accessibilityLabel="Open" onPress={press} />,
    'needs an accessibilityRole',
  ],
  [
    'a small button',
    <Pressable key="1" accessibilityRole="button" onPress={press} className="min-h-10">
      <Body>Open this screenshot</Body>
    </Pressable>,
    'is about 40 in height',
  ],
  [
    'a narrow button in a row',
    <View key="1" className="flex-row">
      <Pressable accessibilityRole="button" onPress={press} className="min-h-12">
        <Body>OK</Body>
      </Pressable>
    </View>,
    'is about 16 in width',
  ],
  [
    'a button inside a button',
    <Pressable key="1" accessibilityRole="button" onPress={press} className="min-h-12">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Favorite"
        onPress={press}
        className="h-12 w-12"
      />
    </Pressable>,
    'VoiceOver cannot reach it',
  ],
  [
    'a checkbox that does not say its state',
    <Pressable
      key="1"
      accessibilityRole="checkbox"
      accessibilityLabel="Select"
      onPress={press}
      className="h-12 w-12"
    />,
    'needs accessibilityState.checked',
  ],
  [
    'text that is too light',
    <Text key="1" className="text-gray-400 dark:text-ink-dark">
      Hello
    </Text>,
    'in light mode',
  ],
  [
    'text without a color for dark mode',
    <Text key="1" className="text-ink">
      Hello
    </Text>,
    'in dark mode',
  ],
  [
    'text on a picture',
    <View key="1">
      <Image accessibilityLabel="Trip" source={{ uri: 'file:///1.png' }} />
      <Text className="absolute text-white">Hello</Text>
    </View>,
    'has text with a contrast of 1.0',
  ],
  [
    'text that cannot grow',
    <Text key="1" allowFontScaling={false} className="text-ink dark:text-ink-dark">
      Hello
    </Text>,
    'must grow',
  ],
  [
    'text that gets cut off',
    <View key="1" className="h-8">
      <Body>Hello</Body>
    </View>,
    'fixed height of 32',
  ],
  [
    'a field without a label',
    <TextInput
      key="1"
      placeholder="Words"
      placeholderClassName="text-muted dark:text-muted-dark"
      className="min-h-12 text-ink dark:text-ink-dark"
    />,
    'needs an accessibilityLabel',
  ],
  [
    'a pale placeholder',
    <TextInput
      key="1"
      accessibilityLabel="Search"
      placeholder="Words"
      className="min-h-12 text-ink dark:text-ink-dark"
    />,
    'has placeholder with a contrast',
  ],
  [
    'a picture without a description',
    <Image key="1" source={{ uri: 'file:///1.png' }} />,
    'needs an accessibilityLabel, on itself',
  ],
])('finds %s', async (_, content, problem) => {
  const problems = await problemsOf(content);
  expect(problems).toContainEqual(expect.stringContaining(problem));
});
