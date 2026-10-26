import { homedir } from 'node:os';

export type Config = { vault: string; root: string; port: number; dataDir: string; owner: string; hosts: string[]; socket?: string };

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const port = env.HELIOS_PORT === undefined ? 4100 : Number(env.HELIOS_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid HELIOS_PORT');
  const vault = env.HELIOS_VAULT ?? `${homedir()}/Helios/Vault`;
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (env.HELIOS_TS_HOST) hosts.push(env.HELIOS_TS_HOST);
  const dataDir = `${homedir()}/Library/Application Support/Helios`;
  return {
    vault,
    root: `${vault}/Helios`,
    port,
    dataDir,
    owner: env.HELIOS_OWNER ?? '',
    hosts,
    // Owner-only Unix socket for the desktop app: only Daniel's macOS user can connect (dataDir is 0700).
    socket: env.HELIOS_SOCKET || `${dataDir}/brain.sock`,
  };
}
