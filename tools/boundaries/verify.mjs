import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const FIXTURES_DIR = path.join(SCRIPT_DIR, 'fixtures');
const CONFIG_PATH = path.join(REPO_ROOT, '.dependency-cruiser.mjs');
const TSCONFIG_PATH = path.join(REPO_ROOT, 'tsconfig.json');
const BIN_DIR = path.join(REPO_ROOT, 'node_modules', '.bin');
const DEPCRUISE_BIN = path.join(
  REPO_ROOT,
  'node_modules/dependency-cruiser/bin/dependency-cruiser.mjs',
);

/** Cada caso: la única regla que debe disparar y cuántas veces. */
const CASES = {
  valid: [],
  'invalid-01-circular': ['no-circular', 2],
  'invalid-02-cross-module-internal': ['modules-only-import-public-index', 2],
  'invalid-03-common-imports-module': ['common-no-modules', 2],
  'invalid-04-domain-imports-infra': ['domain-no-framework-or-io-layers', 8],
  'invalid-06-app-imports-module-internal': [
    'app-only-import-module-public-index',
    3,
  ],
  'invalid-07-non-composition-imports-module': [
    'only-composition-root-imports-modules',
    3,
  ],
  'invalid-08-modules-and-common-import-src-root': [
    'modules-and-common-no-src-root-imports',
    4,
  ],
  'invalid-09-undeclared-module-outgoing': ['undeclared-module-no-imports', 3],
  'invalid-10-undeclared-module-incoming': [
    'no-imports-from-undeclared-modules',
    2,
  ],
  'invalid-reexport-other-module': ['modules-no-reexport-other-modules', 3],
  'invalid-domain-own-index': ['domain-no-own-module-index', 2],
};

const MESSAGE_CASE = 'invalid-04-domain-imports-infra';

/**
 * Copia de docs/architecture/modulos.md. No se importa de la configuración a
 * propósito: si las dos difieren, la verificación falla.
 */
const EXPECTED_MAP = {
  identity: [],
  activity: [],
  organizations: ['identity', 'activity'],
  teams: ['organizations', 'activity'],
  projects: ['teams', 'organizations', 'activity'],
  tasks: ['projects', 'organizations', 'activity'],
  offboarding: [
    'tasks',
    'projects',
    'teams',
    'organizations',
    'identity',
    'activity',
  ],
  dashboard: ['tasks', 'projects', 'activity'],
};

/** Ejecuta depcruise sobre `dir/src` y devuelve sus violaciones. */
function cruise(dir) {
  const run = spawnSync(
    process.execPath,
    [
      DEPCRUISE_BIN,
      'src',
      '--config',
      CONFIG_PATH,
      '--ts-config',
      TSCONFIG_PATH,
      '--output-type',
      'json',
    ],
    { cwd: dir, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  );
  assert.ok(
    run.stdout,
    `depcruise no produjo salida en ${dir}:\n${run.stderr}`,
  );
  const { modules, summary } = JSON.parse(run.stdout);
  assert.ok(modules.length > 0, `depcruise no analizó ningún módulo en ${dir}`);
  const unresolved = modules.flatMap((mod) =>
    mod.dependencies
      .filter((dep) => dep.couldNotResolve)
      .map((dep) => `${mod.source} -> ${dep.module}`),
  );
  assert.deepEqual(unresolved, [], `Imports sin resolver en ${dir}`);
  return summary.violations;
}

/** Genera los 56 pares ordenados de módulos y los compara con EXPECTED_MAP. */
function verifyDependencyMap() {
  const names = Object.keys(EXPECTED_MAP);
  const dir = mkdtempSync(path.join(tmpdir(), 'boundaries-map-'));
  const expected = [];

  try {
    for (const from of names) {
      const folder = path.join(dir, 'src', 'modules', from);
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        path.join(folder, 'index.ts'),
        'export type Contract = string;\n',
      );
      for (const to of names.filter((name) => name !== from)) {
        writeFileSync(
          path.join(folder, `uses-${to}.ts`),
          `import type { Contract } from '../${to}/index.js';\n\nexport type Used = Contract;\n`,
        );
        if (!EXPECTED_MAP[from].includes(to)) {
          expected.push(`module-dependency-map-${from}: ${from} -> ${to}`);
        }
      }
    }

    const actual = cruise(dir).map(
      (violation) =>
        `${violation.rule.name}: ${violation.from.split('/')[2]} -> ${violation.to.split('/')[2]}`,
    );
    assert.deepEqual(
      actual.sort(),
      expected.sort(),
      'El mapa de .dependency-cruiser.mjs no coincide con el de modulos.md',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  console.log(
    `PASS mapa de módulos (${names.length * (names.length - 1)} pares)`,
  );
}

/** El script lint:boundaries, tal como está, debe fallar y explicar el arreglo. */
function verifyMessage(rule) {
  const { scripts } = JSON.parse(
    readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'),
  );
  const pathKey =
    Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ??
    'PATH';

  assert.throws(
    () =>
      execSync(
        `${scripts['lint:boundaries']} --config "${CONFIG_PATH}" --ts-config "${TSCONFIG_PATH}"`,
        {
          cwd: path.join(FIXTURES_DIR, MESSAGE_CASE),
          env: {
            ...process.env,
            [pathKey]: `${BIN_DIR}${path.delimiter}${process.env[pathKey]}`,
          },
          stdio: 'pipe',
        },
      ),
    (error) => {
      const output = String(error.stdout).replace(/\s+/g, ' ');
      assert.ok(
        output.includes(rule.comment.replace(/\s+/g, ' ')),
        `lint:boundaries no muestra cómo corregir "${rule.name}":\n${output}`,
      );
      return true;
    },
    'lint:boundaries no falló ante una violación',
  );
  console.log('PASS mensaje de lint:boundaries');
}

const { default: config } = await import(pathToFileURL(CONFIG_PATH).href);
const rules = new Map(config.forbidden.map((rule) => [rule.name, rule]));

for (const rule of rules.values()) {
  assert.equal(rule.severity, 'error', `"${rule.name}" debe ser "error"`);
  assert.ok(rule.comment, `"${rule.name}" no explica cómo corregirla`);
}

const coveredRules = [
  ...Object.values(CASES).map(([rule]) => rule),
  ...Object.keys(EXPECTED_MAP).map((name) => `module-dependency-map-${name}`),
].filter(Boolean);
assert.deepEqual(
  [...rules.keys()].sort(),
  coveredRules.sort(),
  'Cada regla necesita un caso, y cada caso una regla',
);
assert.deepEqual(
  readdirSync(FIXTURES_DIR).sort(),
  Object.keys(CASES).sort(),
  'Cada carpeta de fixtures debe estar registrada en CASES',
);

for (const [name, [rule, count]] of Object.entries(CASES)) {
  const actual = cruise(path.join(FIXTURES_DIR, name)).map(
    (violation) => violation.rule.name,
  );
  assert.deepEqual(actual, Array(count ?? 0).fill(rule), `Caso ${name}`);
  console.log(`PASS ${name}`);
}

verifyDependencyMap();
verifyMessage(rules.get(CASES[MESSAGE_CASE][0]));
console.log(`Verificadas las ${rules.size} reglas de límites.`);
