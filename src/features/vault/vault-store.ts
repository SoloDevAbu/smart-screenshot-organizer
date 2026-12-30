import { create } from 'zustand';

import {
  createVault,
  discardBackup,
  exportBackup,
  getRecoveryCode,
  getVaultStatus,
  listVault,
  lockVault,
  moveOutOfVault,
  onVaultLock,
  pickBackup,
  recoverVault,
  removeFromVault,
  restoreBackup,
  setCodeSeen,
  unlockVault,
  VaultError,
  type RestoreResult,
  type VaultItem,
} from '@vault';

export type VaultPhase =
  | 'loading'
  /** The phone has no PIN, pattern or passcode. */
  | 'no-screen-lock'
  | 'empty'
  | 'locked'
  /** Only the recovery code opens the vault. */
  | 'key-lost'
  | 'open';

interface VaultState {
  phase: VaultPhase;
  isBusy: boolean;
  error: string | null;
  /** Newest first. Empty unless the vault is open. */
  items: VaultItem[];
  /** Set after every unlock, until the person confirms that they saved it. */
  newCode: string | null;
  /** A chosen backup that still needs its recovery code. Survives the lock that choosing causes. */
  backupUri: string | null;

  refresh: () => Promise<void>;
  setUp: () => Promise<void>;
  unlock: () => Promise<boolean>;
  recover: (code: string) => Promise<void>;
  lock: () => Promise<void>;
  codeSeen: () => Promise<void>;
  moveOut: (ids: string[]) => Promise<void>;
  remove: (ids: string[]) => Promise<void>;
  /** Resolves with how many damaged items it has, or null if no backup was saved. */
  saveBackup: () => Promise<number | null>;
  chooseBackup: () => Promise<void>;
  restore: (code: string) => Promise<RestoreResult | null>;
  cancelRestore: () => void;
}

const REASON = 'Open your private vault';

export function errorCode(error: unknown): string | undefined {
  return error instanceof Error ? (error as Error & { code?: string }).code : undefined;
}

export function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return 'Something went wrong';
  // Expo puts the name of the native function in front of the reason.
  return error.message.split('Caused by: ').at(-1) ?? error.message;
}

async function loadItems(): Promise<VaultItem[]> {
  return (await listVault()).sort((a, b) => b.takenAt - a.takenAt);
}

export const useVault = create<VaultState>((set, get) => {
  onVaultLock(() => set({ phase: 'locked', items: [], newCode: null }));

  /** Runs one action at a time, and turns its failure into a state or a message. */
  async function run<T>(action: () => Promise<T>): Promise<T | null> {
    if (get().isBusy) return null;
    set({ isBusy: true, error: null });
    try {
      return await action();
    } catch (error) {
      const code = errorCode(error);
      if (code === VaultError.KeyLost) set({ phase: 'key-lost' });
      else if (code === VaultError.Locked) set({ phase: 'locked', items: [], newCode: null });
      else if (code !== VaultError.Cancelled) set({ error: messageOf(error) });
      return null;
    } finally {
      set({ isBusy: false });
    }
  }

  async function showOpen() {
    const items = await loadItems();
    const code = await getRecoveryCode();
    // The app may have gone to the background, and locked, while the list was loading.
    const { isOpen, isCodeSeen } = await getVaultStatus();
    if (isOpen) set({ phase: 'open', items, newCode: isCodeSeen ? null : code });
  }

  const without = (ids: string[]) => ({ items: get().items.filter(({ id }) => !ids.includes(id)) });

  return {
    phase: 'loading',
    isBusy: false,
    error: null,
    items: [],
    newCode: null,
    backupUri: null,

    refresh: async () => {
      // Not an action of its own: it must not interrupt one, or clear the message one left.
      if (get().isBusy) return;
      try {
        const { exists, isOpen, canAuthenticate } = await getVaultStatus();
        if (isOpen) await showOpen();
        else if (!canAuthenticate) set({ phase: 'no-screen-lock' });
        // A vault whose key is lost stays that way until its recovery code is entered.
        else if (!exists || get().phase !== 'key-lost') set({ phase: exists ? 'locked' : 'empty' });
      } catch (error) {
        set({ phase: 'locked', error: messageOf(error) });
      }
    },
    setUp: async () => {
      await run(async () => {
        await createVault('Set up your private vault');
        await showOpen();
      });
    },
    unlock: async () => {
      await run(async () => {
        await unlockVault(REASON);
        await showOpen();
      });
      return get().phase === 'open';
    },
    recover: async (code) => {
      await run(async () => {
        await recoverVault(code, REASON);
        await showOpen();
      });
    },
    lock: () => lockVault(),
    codeSeen: async () => {
      await run(async () => {
        await setCodeSeen();
        set({ newCode: null });
      });
    },

    moveOut: async (ids) => {
      await run(async () => {
        const { moved, problem } = await moveOutOfVault(ids);
        set({ ...without(moved), error: problem ?? null });
      });
    },
    remove: async (ids) => {
      await run(async () => {
        await removeFromVault(ids);
        set(without(ids));
      });
    },

    saveBackup: async () => {
      const day = new Date().toISOString().slice(0, 10);
      const damaged = get().items.filter(({ isDamaged }) => isDamaged).length;
      return run(async () => {
        await exportBackup(`screenshot-vault-${day}.ssovault`);
        return damaged;
      });
    },
    chooseBackup: async () => {
      await run(async () => set({ backupUri: await pickBackup() }));
    },
    restore: (code) =>
      run(async () => {
        const uri = get().backupUri;
        if (uri === null) return null;
        try {
          const result = await restoreBackup(uri, code);
          set({ backupUri: null });
          return result;
        } finally {
          // A backup that ends too early still restores what comes before the cut.
          set({ items: await loadItems() });
        }
      }),
    cancelRestore: () => {
      set({ backupUri: null, error: null });
      discardBackup().catch(() => undefined);
    },
  };
});
