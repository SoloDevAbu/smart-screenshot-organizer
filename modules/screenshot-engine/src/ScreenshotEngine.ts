import { requireNativeModule, requireNativeView } from 'expo';
import type { ViewProps } from 'react-native';

export interface ProcessedImage {
  text: string;
  /** 64-bit perceptual hash as 16 hex digits. Similar images differ in few bits. */
  hash: string;
  width: number;
  height: number;
}

export interface QueueItem {
  /** Row id in the `screenshots` table. */
  id: number;
  /** Comes back with the result, to recognize one that is about an older version of the image. */
  stamp: string;
  /** `file://` on both systems, `content://` on Android, `ph://` and `imported://` on iOS. */
  uri: string;
}

export type IndexResult =
  | (ProcessedImage & {
      id: number;
      stamp: string;
      /** Only on iOS, where the photo library does not tell it. */
      byteSize?: number;
      error: null;
    })
  | { id: number; stamp: string; error: string };

/** The `error` of an image that iOS has moved to iCloud. The phone may get it back later. */
export const ONLY_IN_CLOUD = 'Only in iCloud';

interface ResultPage {
  /** One JSON object per finished image. */
  lines: string[];
  from: number;
  to: number;
}

export interface PhoneListing {
  /**
   * Every screenshot, as the text of a JSON list for SQLite to read:
   * `[assetId, takenAt, modifiedAt, width, height, byteSize | null, volume]`.
   */
  items: string;
  /** Storages that can be read now. A memory card that was taken out is missing. */
  volumes: string[];
  /** Changes when Android rebuilt its media index. Asset ids can mean other images then. */
  index: string;
}

export interface HandedOver {
  /** 0 when the person cancelled. Android does not tell, and always says all. */
  count: number;
  /** Images that cannot be read now, for example because they are only in iCloud. */
  skipped: number;
}

interface NativeEngine {
  processImage(uri: string): Promise<ProcessedImage>;
  getLibraryState(): Promise<string | null>;
  listScreenshots(): Promise<PhoneListing>;
  findExisting(assetIds: string[]): Promise<string[]>;
  digestFile(uri: string): Promise<string>;
  listImported(): Promise<string>;
  deleteImported(uris: string[]): Promise<void>;
  getImportedFile(uri: string): Promise<string>;
  shareImages(uris: string[]): Promise<HandedOver>;
  exportImages(uris: string[]): Promise<HandedOver>;
  setQueue(items: QueueItem[]): Promise<void>;
  hasQueuedWork(): Promise<boolean>;
  processPending(limit: number): Promise<number>;
  readResults(limit: number): Promise<ResultPage>;
  acknowledgeResults(from: number, to: number): Promise<void>;
  scheduleBackgroundWork(): Promise<void>;
  cancelBackgroundWork(): Promise<void>;
  getMemoryUsage(): Promise<number>;
  getDatabaseDirectory(): Promise<string>;
}

const native = requireNativeModule<NativeEngine>('ScreenshotEngine');

/** Reads the text of one image and computes its hash, entirely on the device. */
export const processImage = (uri: string) => native.processImage(uri);

/**
 * A value that changes whenever the phone's photos do. Null when the system cannot tell. Needs photo
 * access, like the two functions below.
 */
export const getLibraryState = () => native.getLibraryState();

/** Finds every screenshot on the phone, without opening any. */
export const listScreenshots = () => native.listScreenshots();

/** Those of `assetIds` that are still in the photo library. */
export const findExisting = (assetIds: string[]) => native.findExisting(assetIds);

/** SHA-256 of the image file. Files with the same digest are the same, byte for byte. */
export const digestFile = (uri: string) => native.digestFile(uri);

/**
 * Takes over what other apps shared since the last call. Resolves with every image that was ever
 * shared in and not deleted, as the text of a JSON list for SQLite to read:
 * `[uri, receivedAt, byteSize]`. Needs no photo access.
 */
export const listImported = () => native.listImported();

/** Deletes shared-in images for good: the app has the only copy. */
export const deleteImported = (uris: string[]) => native.deleteImported(uris);

/** An address of a shared-in image that everything can read, not only this module. */
export const getImportedFile = (uri: string) => native.getImportedFile(uri);

/** Shows the system's list of apps to share images with. */
export const shareImages = (uris: string[]) => native.shareImages(uris);

/** Lets the person choose a folder, and copies images into it. */
export const exportImages = (uris: string[]) => native.exportImages(uris);

/**
 * Replaces the on-disk queue, which survives the app being closed. The first item is read first.
 * Waits for a running `processPending` to finish.
 */
export const setQueue = (items: QueueItem[]) => native.setQueue(items);
export const hasQueuedWork = () => native.hasQueuedWork();

/**
 * Works through up to `limit` queued images, one at a time. Resolves with how many were finished:
 * 0 means the queue is empty, or the phone is too hot to continue.
 */
export const processPending = (limit: number) => native.processPending(limit);

/** Lets the system run the queue in the background. Never needs a network connection. */
export const scheduleBackgroundWork = () => native.scheduleBackgroundWork();
export const cancelBackgroundWork = () => native.cancelBackgroundWork();

/** A folder that system backups skip, so extracted text never leaves the phone. */
export const getDatabaseDirectory = () => native.getDatabaseDirectory();

/** Memory in use by the app, in bytes. */
export const getMemoryUsage = () => native.getMemoryUsage();

/**
 * Hands finished results to `save` in small pages. A page is only removed from disk after `save`
 * succeeds, so a crash in between repeats the page instead of losing it.
 */
export async function drainResults(
  save: (results: IndexResult[]) => Promise<void>,
  pageSize = 100,
): Promise<number> {
  let total = 0;
  for (;;) {
    const page = await native.readResults(pageSize);
    if (page.to === page.from) return total;
    const results = page.lines.map((line) => JSON.parse(line) as IndexResult);
    await save(results);
    await native.acknowledgeResults(page.from, page.to);
    total += results.length;
  }
}

export interface NativeImageProps extends ViewProps {
  uri: string;
  /** Any number that changes when the image itself was edited. */
  version?: number;
  /** 0 shows the system's small thumbnail, cropped to fill. Otherwise the whole image. */
  maxPixels?: number;
  /** Only for whole images. Can take long for one that is only in iCloud. */
  onShow?: () => void;
  onFail?: () => void;
}

/** Shows an image from the photo library or a file. Keeps no copies on disk. */
export const NativeImage = requireNativeView<NativeImageProps>('ScreenshotEngine');
