import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Keeps files in a folder outside the website. Before launch only these three functions
 * change, to use a file storage service that all web servers share.
 */
const place = (key: string) => join(/* turbopackIgnore: true */ process.env.FILES_DIR ?? 'storage', key);

export async function putFile(key: string, data: Buffer): Promise<void> {
  await mkdir(dirname(place(key)), { recursive: true });
  await writeFile(place(key), data, { flag: 'wx' });
}
export const getFile = (key: string): Promise<Buffer> => readFile(place(key));
export const removeFile = (key: string): Promise<void> => rm(place(key), { force: true });
