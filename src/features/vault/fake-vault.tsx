import { View } from 'react-native';

import type { VaultImageProps, VaultItem, VaultStatus } from '@vault';

/** Stands in for the native vault in tests: the same promises, without encryption. */
export const CODE = '0123456789ABCDEFGHJKMNPQRSTV';

export const vault = {
  exists: false,
  isOpen: false,
  canAuthenticate: true,
  isKeyLost: false,
  confirms: true,
  items: [] as VaultItem[],
  photos: [] as string[],
  failFor: null as string | null,
};
const initial = { ...vault };
const listeners = new Set<() => void>();

export const resetVault = (changes: Partial<typeof vault> = {}) =>
  Object.assign(vault, initial, { photos: [] }, changes);

export const item = (id: string, changes: Partial<VaultItem> = {}): VaultItem => ({
  id,
  name: `${id}.png`,
  takenAt: Date.UTC(2026, 11, 1),
  width: 100,
  height: 200,
  byteSize: 10,
  isDamaged: false,
  ...changes,
});

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function confirm() {
  if (!vault.confirms) throw fail('ERR_VAULT_CANCELLED', 'Cancelled');
}

function needOpen() {
  if (!vault.isOpen) throw fail('ERR_VAULT_LOCKED', 'The vault is locked');
}

function checkCode(code: string) {
  if (code.replaceAll('-', '') !== CODE) {
    throw fail('ERR_VAULT_WRONG_CODE', 'This recovery code does not match');
  }
}

export const VaultError = {
  Locked: 'ERR_VAULT_LOCKED',
  Cancelled: 'ERR_VAULT_CANCELLED',
  KeyLost: 'ERR_VAULT_KEY_LOST',
  WrongCode: 'ERR_VAULT_WRONG_CODE',
};

export const getVaultStatus = jest.fn(async (): Promise<VaultStatus> => {
  const { exists, isOpen, canAuthenticate } = vault;
  return { exists, isOpen, canAuthenticate };
});
export const createVault = async () => {
  confirm();
  Object.assign(vault, { exists: true, isOpen: true });
  return CODE;
};
export const unlockVault = async () => {
  if (vault.isKeyLost) throw fail('ERR_VAULT_KEY_LOST', 'Gone');
  confirm();
  vault.isOpen = true;
};
export const recoverVault = async (code: string) => {
  checkCode(code);
  confirm();
  Object.assign(vault, { isOpen: true, isKeyLost: false });
};
export const lockVault = async () => {
  if (!vault.isOpen) return;
  vault.isOpen = false;
  listeners.forEach((listener) => listener());
};
export const onVaultLock = (listener: () => void) => {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
};
export const getRecoveryCode = async () => {
  needOpen();
  return CODE;
};
export const listVault = async () => {
  needOpen();
  return [...vault.items];
};
export const addToVault = async (_uri: string, name: string, takenAt: number) => {
  needOpen();
  vault.items.push(item(name, { name, takenAt }));
  return name;
};
export const removeFromVault = async (ids: string[]) => {
  vault.items = vault.items.filter(({ id }) => !ids.includes(id));
};
export const saveToPhotos = async (id: string) => {
  needOpen();
  if (id === vault.failFor) throw new Error('No space left');
  vault.photos.push(id);
};
export const exportBackup = jest.fn(async (_name: string) => confirm());
export const pickBackup = async () => {
  confirm();
  // Showing the file list puts the app in the background.
  await lockVault();
  return 'content://backup';
};
export const restoreBackup = async (_uri: string, code: string) => {
  needOpen();
  checkCode(code);
  vault.items.push(item('restored'));
  return { added: 1, skipped: 2, damaged: 0 };
};
export const setScreenProtected = jest.fn(async (_isProtected: boolean) => undefined);
export const copySecret = jest.fn(async (_text: string) => undefined);
export const VaultImage = ({ itemId }: VaultImageProps) => <View testID={`picture-${itemId}`} />;
