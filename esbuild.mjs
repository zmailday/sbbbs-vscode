import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';

const isWatch = process.argv.includes('--watch');
const isTest = process.argv.includes('--test');

const sharedOptions = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
};

async function run() {
  if (isTest) {
    fs.rmSync('dist-test', { recursive: true, force: true });
    const testDir = path.resolve('test');
    const entries = fs
      .readdirSync(testDir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => path.join(testDir, f));

    await esbuild.build({
      ...sharedOptions,
      entryPoints: entries,
      outdir: 'dist-test',
      external: ['vscode'],
    });
    return;
  }

  const extConfig = {
    ...sharedOptions,
    entryPoints: ['src/extension/extension.ts'],
    outfile: 'dist/extension.js',
    external: ['vscode'],
  };

  const tuiConfig = {
    ...sharedOptions,
    entryPoints: ['src/tui/cli.ts'],
    outfile: 'dist/tui.js',
    banner: {
      js: '#!/usr/bin/env node',
    },
  };

  if (isWatch) {
    const [extCtx, tuiCtx] = await Promise.all([
      esbuild.context(extConfig),
      esbuild.context(tuiConfig),
    ]);
    await Promise.all([extCtx.watch(), tuiCtx.watch()]);
    console.log('Watching extension and TUI builds...');
  } else {
    await Promise.all([esbuild.build(extConfig), esbuild.build(tuiConfig)]);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
