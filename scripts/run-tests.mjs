import { spawn } from 'node:child_process';
import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TEST_FILE = /\.test\.tsx?$/;

export function compilePattern(pattern) {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
}

/**
 * Shells split "mailbox secrets" into two argv tokens. Words that are not flags
 * and not test files stay part of the pattern.
 */
export function parseTestArgs(argv) {
  const patterns = [];
  const files = [];
  let runner = 'node';
  let listOnly = false;

  const takePattern = (start) => {
    const words = [start];
    return words;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--list') {
      listOnly = true;
      continue;
    }
    if (arg === '--runner') {
      const value = argv[++i];
      if (value !== 'node' && value !== 'vitest') {
        throw new Error('--runner must be node or vitest.');
      }
      runner = value;
      continue;
    }
    if (arg === '--name' || arg === '--test-name-pattern') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) throw new Error(`${arg} needs a pattern.`);
      const words = takePattern(value);
      while (i + 1 < argv.length) {
        const next = argv[i + 1];
        if (!next || next.startsWith('-') || isTestFileArg(next)) break;
        words.push(next);
        i += 1;
      }
      patterns.push(words.join(' '));
      continue;
    }
    if (arg.startsWith('--name=') || arg.startsWith('--test-name-pattern=')) {
      patterns.push(arg.slice(arg.indexOf('=') + 1));
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(`Unknown test option "${arg}". Use a test file path or --name "pattern".`);
    }
    files.push(arg);
  }

  return { patterns, files, runner, listOnly };
}

export function isTestFileArg(value) {
  return TEST_FILE.test(value) || value.includes('*');
}

export function filesMatching(entries, patterns) {
  if (patterns.length === 0) return entries.map((entry) => entry.path);
  const regs = patterns.map(compilePattern);
  return entries
    .filter((entry) =>
      regs.some((reg) => reg.test(entry.text) || reg.test(entry.path.replaceAll('\\', '/'))),
    )
    .map((entry) => entry.path);
}

async function walk(dir, out) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    throw err;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, out);
    else if (TEST_FILE.test(entry.name)) out.push(full);
  }
}

export async function collectTestFiles(cwd) {
  const out = [];
  await walk(path.join(cwd, 'test'), out);
  await walk(path.join(cwd, 'src'), out);
  return out;
}

async function readEntries(paths) {
  return Promise.all(
    paths.map(async (file) => ({
      path: file,
      text: await readFile(file, 'utf8'),
    })),
  );
}

function toRelative(cwd, file) {
  return path.relative(cwd, file) || file;
}

async function resolveRequested(cwd, files) {
  const resolved = [];
  for (const file of files) {
    const full = path.resolve(cwd, file);
    try {
      await access(full);
    } catch {
      throw new Error(`Test file not found: ${file}`);
    }
    resolved.push(full);
  }
  return resolved;
}

export async function chooseTestFiles(cwd, parsed) {
  if (parsed.files.length > 0) {
    const requested = await resolveRequested(cwd, parsed.files);
    if (parsed.patterns.length === 0) return requested;
    const matched = filesMatching(await readEntries(requested), parsed.patterns);
    return matched;
  }
  const all = await collectTestFiles(cwd);
  if (parsed.patterns.length === 0) return all;
  return filesMatching(await readEntries(all), parsed.patterns);
}

function run(command, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit', shell: false });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function main() {
  const cwd = process.cwd();
  const parsed = parseTestArgs(process.argv.slice(2));
  const chosen = await chooseTestFiles(cwd, parsed);
  const relative = chosen.map((file) => toRelative(cwd, file));

  if (parsed.patterns.length > 0 && relative.length === 0) {
    console.error(
      `No test file matches ${parsed.patterns.map((pattern) => `/${pattern}/`).join(', ')}. The full suite was not started.`,
    );
    process.exit(1);
  }

  if (parsed.listOnly) {
    for (const file of relative) console.log(file);
    process.exit(0);
  }

  if (parsed.patterns.length > 0) {
    console.log(
      `Running ${relative.length} test file${relative.length === 1 ? '' : 's'} for ${parsed.patterns
        .map((pattern) => `/${pattern}/`)
        .join(', ')}:`,
    );
    for (const file of relative) console.log(`  ${file}`);
  }

  const code =
    parsed.runner === 'vitest'
      ? await run(
          process.execPath,
          [
            path.join(cwd, 'node_modules', 'vitest', 'vitest.mjs'),
            'run',
            ...relative,
            ...parsed.patterns.flatMap((pattern) => ['-t', pattern]),
          ],
          cwd,
        )
      : await run(
          process.execPath,
          [
            '--conditions=development',
            '--import',
            'tsx',
            '--import',
            './test/setup.ts',
            '--test',
            '--test-concurrency=1',
            '--test-force-exit',
            ...parsed.patterns.flatMap((pattern) => ['--test-name-pattern', pattern]),
            ...(relative.length > 0 ? relative : ['test/**/*.test.ts']),
          ],
          cwd,
        );
  process.exit(code);
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invoked) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
