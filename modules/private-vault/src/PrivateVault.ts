import { requireNativeModule, requireNativeView } from 'expo';
import type { ViewProps } from 'react-native';

export interface VaultStatus {
  /** Whether a vault was set up. */
  exists: boolean;
  isOpen: boolean;
  /** Whether the person confirmed that they saved the recovery code. */
  isCodeSeen: boolean;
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

export interface MoveOutResult {
  moved: string[];
  /** Why the remaining ones are still in the vault. */
  problem?: string | null;
}

interface NativeVault {
  getStatus(): Promise<VaultStatus>;
  create(reason: string): Promise<string>;
  unlock(reason: string): Promise<void>;
  recover(code: string, reason: string): Promise<void>;
  lock(): Promise<void>;
  getRecoveryCode(): Promise<string>;
  setCodeSeen(): Promise<void>;
  list(): Promise<VaultItem[]>;
  add(uri: string, name: string, takenAt: number): Promise<string>;
  undoAdd(ids: string[]): Promise<void>;
  remove(ids: string[]): Promise<void>;
  moveOut(ids: string[]): Promise<MoveOutResult>;
  exportBackup(name: string): Promise<void>;
  pickBackup(): Promise<string>;
  discardBackup(): Promise<void>;
  restoreBackup(uri: string, code: string): Promise<RestoreResult>;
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

/** The functions below need an open vault, except `undoAdd` and `exportBackup`. */
export const getRecoveryCode = () => native.getRecoveryCode();
export const setCodeSeen = () => native.setCodeSeen();
export const listVault = () => native.list();
/** Encrypts a copy and checks it. The original may be deleted once this resolves. */
export const addToVault = (uri: string, name: string, takenAt: number) =>
  native.add(uri, name, takenAt);
/**
 * Takes back what was just added, for when the original was not deleted after all. Android keeps the
 * copy if the original cannot be read any more.
 */
export const undoAdd = (ids: string[]) => native.undoAdd(ids);
export const removeFromVault = (ids: string[]) => native.remove(ids);
/**
 * Puts the pictures back into the photo library, and then deletes them here. Continues if the vault
 * locks meanwhile. Android 9 and older ask for a folder instead.
 */
export const moveOutOfVault = (ids: string[]) => native.moveOut(ids);

/** Lets the person choose where to save one encrypted file with everything in the vault. */
export const exportBackup = (name: string) => native.exportBackup(name);
export const pickBackup = () => native.pickBackup();
/** Call it when a chosen backup is not restored after all. iOS made a copy of the whole file. */
export const discardBackup = () => native.discardBackup();
export const restoreBackup = (uri: string, code: string) => native.restoreBackup(uri, code);

/** Hides the app in the list of recent apps and, on Android only, from screenshots. */
export const setScreenProtected = (isProtected: boolean) => native.setScreenProtected(isProtected);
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
