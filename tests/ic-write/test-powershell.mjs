import {spawnSync} from 'node:child_process';

const override = process.env.ORL_TEST_PWSH;
const command = override || 'pwsh';
const probe = spawnSync(command, ['--version'], {encoding: 'utf8', timeout: 5000});
const available = probe.status === 0 && /^PowerShell 7\./m.test(probe.stdout);

if (override && !available) {
  throw new Error('ORL_TEST_PWSH must point to a working PowerShell 7 executable.');
}

export const testPowerShell = available ? command : null;
