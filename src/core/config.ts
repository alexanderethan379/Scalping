import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import type { BenchmarkFile, Config } from './types.ts';

const here = dirname(fileURLToPath(import.meta.url));
export const CONFIG_DIR = resolve(here, '../../config');

export function loadConfig(path = resolve(CONFIG_DIR, 'config.json')): Config {
  return JSON.parse(readFileSync(path, 'utf8')) as Config;
}

export function loadBenchmarks(path = resolve(CONFIG_DIR, 'benchmarks.json')): BenchmarkFile {
  return JSON.parse(readFileSync(path, 'utf8')) as BenchmarkFile;
}
