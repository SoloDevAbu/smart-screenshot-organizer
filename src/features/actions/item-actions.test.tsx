import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { ItemActions } from './item-actions';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

it('names what each button acts on, and explains a failure', async () => {
  jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no app'));
  await render(
    <ItemActions
      screenshotId={7}
      item={{ kind: 'phone', value: '+15550107788', label: '+1 555 010 7788' }}
    />,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Call: +1 555 010 7788' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
});
