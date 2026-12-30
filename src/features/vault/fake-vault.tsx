import { View } from 'react-native';

import type { VaultImageProps, VaultItem, VaultStatus } from '@vault';

/** Stands in for the native vault in tests: the same promises, without encryption. */
export const CODE = '0123456789ABCDEFGHJKMNPQRSTV';

export const vault = {
  exists: false,
  isOpen: false,
  isCodeSeen: true,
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

/** Expo wraps the message of every native error like this. */
const fail = (code: string, message: string) =>
  Object.assign(new Error(`Call to function 'x' has been rejected.\n→ Caused by: ${message}`), {
    code,
  });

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
  const { exists, isOpen, isCodeSeen, canAuthenticate } = vault;
  return { exists, isOpen, isCodeSeen, canAuthenticate };
});
export const createVault = async () => {
  confirm();
  Object.assign(vault, { exists: true, isOpen: true, isCodeSeen: false });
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
export const setCodeSeen = async () => {
  vault.isCodeSeen = true;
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
export const undoAdd = async (ids: string[]) => {
  vault.items = vault.items.filter(({ id }) => !ids.includes(id));
};
export const removeFromVault = async (ids: string[]) => {
  needOpen();
  vault.items = vault.items.filter(({ id }) => !ids.includes(id));
};
export const moveOutOfVault = async (ids: string[]) => {
  needOpen();
  const failed = ids.indexOf(vault.failFor ?? '');
  const moved = failed < 0 ? ids : ids.slice(0, failed);
  vault.photos.push(...moved);
  await removeFromVault(moved);
  return { moved, problem: failed < 0 ? null : 'No space left' };
};
export const exportBackup = jest.fn(async (_name: string) => confirm());
export const pickBackup = async () => {
  confirm();
  // Showing the file list puts the app in the background.
  await lockVault();
  return 'content://backup';
};
export const discardBackup = jest.fn(async () => undefined);
export const restoreBackup = async (_uri: string, code: string) => {
  needOpen();
  checkCode(code);
  vault.items.push(item('restored'));
  return { added: 1, skipped: 2, damaged: 0 };
};
export const setScreenProtected = jest.fn(async (_isProtected: boolean) => undefined);
export const copySecret = jest.fn(async (_text: string) => undefined);
export const VaultImage = ({ itemId }: VaultImageProps) => <View testID={`picture-${itemId}`} />;
