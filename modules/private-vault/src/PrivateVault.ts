import { requireNativeModule, requireNativeView } from 'expo';
import { Platform, type ViewProps } from 'react-native';

export interface VaultStatus {
  /** Whether a vault was set up. */
  exists: boolean;
  isOpen: boolean;
  /** False when the phone has no screen lock, which the vault cannot work without. */
  canAuthenticate: boolean;
}

export interface VaultItem {
  id: string;
  name: string;
  /** Milliseconds since 1970. */
  takenAt: number;
  width: number;
  height: number;
  byteSize: number;
  /** The file cannot be opened any more. It can only be deleted. */
  isDamaged: boolean;
}

export interface RestoreResult {
  added: number;
  /** Already in this vault. */
  skipped: number;
  damaged: number;
}

interface NativeVault {
  getStatus(): Promise<VaultStatus>;
  create(reason: string): Promise<string>;
  unlock(reason: string): Promise<void>;
  recover(code: string, reason: string): Promise<void>;
  lock(): Promise<void>;
  getRecoveryCode(): Promise<string>;
  list(): Promise<VaultItem[]>;
  add(uri: string, name: string, takenAt: number): Promise<string>;
  remove(ids: string[]): Promise<void>;
  saveToPhotos(id: string): Promise<void>;
  exportBackup(name: string): Promise<void>;
  pickBackup(): Promise<string>;
  restoreBackup(uri: string, code: string): Promise<RestoreResult>;
  /** Android only. */
  setScreenProtected(isProtected: boolean): Promise<void>;
  copySecret(text: string): Promise<void>;
  addListener(event: 'onLock', listener: () => void): { remove: () => void };
}

const native = requireNativeModule<NativeVault>('PrivateVault');

/** What went wrong, for errors that screens react to. Other errors carry a readable message. */
export const VaultError = {
  Locked: 'ERR_VAULT_LOCKED',
  Cancelled: 'ERR_VAULT_CANCELLED',
  KeyLost: 'ERR_VAULT_KEY_LOST',
  WrongCode: 'ERR_VAULT_WRONG_CODE',
} as const;

export const getVaultStatus = () => native.getStatus();

/** Asks for a fingerprint, face or screen lock, then sets up an open vault. Resolves with the recovery code. */
export const createVault = (reason: string) => native.create(reason);
export const unlockVault = (reason: string) => native.unlock(reason);
/** Opens the vault with its recovery code and ties it to this phone again. */
export const recoverVault = (code: string, reason: string) => native.recover(code, reason);
/** Happens by itself when the app goes to the background. */
export const lockVault = () => native.lock();
export const onVaultLock = (listener: () => void) => native.addListener('onLock', listener);

/** The functions below need an open vault, except `removeFromVault` and `exportBackup`. */
export const getRecoveryCode = () => native.getRecoveryCode();
export const listVault = () => native.list();
/** Encrypts a copy and checks it. The original may be deleted once this resolves. */
export const addToVault = (uri: string, name: string, takenAt: number) =>
  native.add(uri, name, takenAt);
export const removeFromVault = (ids: string[]) => native.remove(ids);
/** Puts a decrypted copy into the photo library and checks it. */
export const saveToPhotos = (id: string) => native.saveToPhotos(id);

/** Lets the person choose where to save one encrypted file with everything in the vault. */
export const exportBackup = (name: string) => native.exportBackup(name);
export const pickBackup = () => native.pickBackup();
export const restoreBackup = (uri: string, code: string) => native.restoreBackup(uri, code);

/** Hides the app from screenshots and the recent apps list. iOS has no such switch. */
export const setScreenProtected = async (isProtected: boolean) => {
  if (Platform.OS === 'android') await native.setScreenProtected(isProtected);
};
/** Copies text without showing it in previews or syncing it to other devices. */
export const copySecret = (text: string) => native.copySecret(text);

export interface VaultImageProps extends ViewProps {
  itemId: string;
  /** The whole picture instead of the thumbnail. */
  isFull?: boolean;
  onFail?: () => void;
}

/** Decrypts and shows a picture without it ever reaching JavaScript or the disk. */
export const VaultImage = requireNativeView<VaultImageProps>('PrivateVault');
