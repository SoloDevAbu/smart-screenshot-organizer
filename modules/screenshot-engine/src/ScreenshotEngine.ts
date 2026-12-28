import { requireNativeModule } from 'expo';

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
  /** `file://` on both systems, and `content://` on Android. */
  uri: string;
}

export type IndexResult =
  (ProcessedImage & { id: number; error: null }) | { id: number; error: string };

interface ResultPage {
  /** One JSON object per finished image. */
  lines: string[];
  from: number;
  to: number;
}

interface NativeEngine {
  processImage(uri: string): Promise<ProcessedImage>;
  enqueue(items: QueueItem[]): Promise<void>;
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

/** Adds images to the on-disk queue, which survives the app being closed. */
export const enqueue = (items: QueueItem[]) => native.enqueue(items);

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
