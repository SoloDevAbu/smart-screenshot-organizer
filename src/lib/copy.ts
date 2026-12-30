import { setStringAsync } from 'expo-clipboard';

/**
 * Puts text on the clipboard of this phone only. iOS otherwise also offers it to the person's other
 * Apple devices nearby.
 */
export async function copyText(text: string): Promise<void> {
  await setStringAsync(text, { ios: { localOnly: true } });
}
