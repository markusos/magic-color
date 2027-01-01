// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveConfig } from 'vite';

/** Resolve a config file as the Vite CLI does. `host` stands for the `--host` flag. */
const resolve = (file: string, host?: boolean) => {
  const configFile = fileURLToPath(new URL(`../${file}`, import.meta.url));
  const flags = host === undefined ? {} : { host };
  return resolveConfig({ configFile, server: flags, preview: flags, logLevel: 'silent' }, 'serve');
};

describe.each(['vite.config.ts', 'vite.report.config.ts'])('%s', (file) => {
  it('serves this machine only by default', async () => {
    const { server, preview } = await resolve(file);
    expect(server.host ?? false).toBe(false);
    expect(preview.host ?? false).toBe(false);
  });

  it('opens to the network with --host', async () => {
    const { server, preview } = await resolve(file, true);
    expect(server.host).toBe(true);
    expect(preview.host).toBe(true);
  });
});
