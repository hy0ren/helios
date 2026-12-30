import { loadInstalled } from '../../tools/release/installed.mjs';

// The service manager and manual restarts always return through this entry point.
if (process.platform === 'darwin' && process.env.HELIOS_TEST_NO_EXTERNAL !== '1') await loadInstalled();
await import('./service.ts');
