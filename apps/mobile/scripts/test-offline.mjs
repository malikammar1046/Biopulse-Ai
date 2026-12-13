import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../../..', import.meta.url));
const tests = readdirSync(new URL('../services/', import.meta.url))
  .filter(name => name.endsWith('.test.mjs') && name !== 'phase1LabOcrIntegration.test.mjs')
  .map(name => `apps/mobile/services/${name}`);
const common = { cwd, stdio: 'inherit' };
const main = spawnSync(process.execPath, ['--test', ...tests], common);
if (main.status !== 0) process.exit(main.status ?? 1);
// This legacy file mixes unit tests with live database mutations. Select only
// its deterministic cases; live OCR/persistence acceptance is a separate gate.
const ocr = spawnSync(process.execPath, ['--test', '--test-name-pattern=correctly|parses standard|evaluates|flags non-numeric|confirms ocr-verify', 'apps/mobile/services/phase1LabOcrIntegration.test.mjs'], {
  ...common, cwd: fileURLToPath(new URL('../../..', import.meta.url)),
});
process.exit(ocr.status ?? 1);
