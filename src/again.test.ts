import { expect, test } from 'vitest';
import { again } from './again';

test('a file once lost is asked for under an address that no earlier visit has asked for', async () => {
  const asked: string[] = [], load = (there: boolean) => async (at: string) => (asked.push(at), there ? 'the file' : Promise.reject(new Error('404')));
  await expect(again('/a.webp', load(false))).rejects.toThrow('404');
  await expect(again('/a.webp', load(false))).rejects.toThrow('404');
  expect(await again('/a.webp', load(true))).toBe('the file');
  expect(await again('/a.webp', load(true))).toBe('the file');
  expect(await again('/b.webp', load(true))).toBe('the file'); // the others are asked for as ever
  expect([asked[0], asked[4]]).toEqual(['/a.webp', '/b.webp']);
  expect(asked[3]).toBe(asked[2]); // where it came from: kept by the browser
  for (const at of asked.slice(1, 3)) expect(Date.now() - Number(at.match(/^\/a\.webp\?retry=(\d+)$/)?.[1])).toBeLessThan(5000);
});
