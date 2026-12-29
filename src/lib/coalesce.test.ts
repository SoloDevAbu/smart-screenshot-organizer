/** @jest-environment node */
import { coalesce } from './coalesce';

it('never overlaps and repeats once for calls during a run', async () => {
  const log: string[] = [];
  const run = coalesce(async (name: string) => {
    log.push(`start ${name}`);
    await Promise.resolve();
    log.push(`end ${name}`);
  });
  await Promise.all([run('a'), run('b'), run('c')]);
  expect(log).toEqual(['start a', 'end a', 'start c', 'end c']);
});

it('works again after a failure', async () => {
  const task = jest.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined);
  const run = coalesce(task);
  await expect(run()).rejects.toThrow('no');
  await run();
  expect(task).toHaveBeenCalledTimes(2);
});
