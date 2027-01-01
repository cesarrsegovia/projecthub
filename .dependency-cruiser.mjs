/**
 * Architecture boundary rules for ProjectHub's modular monolith.
 * Source of truth: docs/architecture/modulos.md
 */

/** @type {Record<string, readonly string[]>} */
const MODULE_DEPENDENCIES = {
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

const KNOWN_MODULES = Object.keys(MODULE_DEPENDENCIES);
const KNOWN_MODULE_PATH_PATTERN = `^src/modules/(?:${KNOWN_MODULES.join('|')})/`;

/** @type {import('dependency-cruiser').IForbiddenRuleType[]} */
const moduleDependencyMapRules = [
  ...Object.entries(MODULE_DEPENDENCIES).map(([moduleName, allowedTargets]) => {
    const allowedDescription =
      allowedTargets.length > 0
        ? `solo puede depender de: ${allowedTargets.join(', ')}`
        : 'no puede depender de otros módulos de src/modules/';

    return {
      name: `module-dependency-map-${moduleName}`,
      severity: 'error',
      comment: `El módulo "${moduleName}" ${allowedDescription} (ver docs/architecture/modulos.md). Eliminá esta importación, mové código técnico compartido a src/common/ o reubicá la coordinación en un módulo superior permitido.`,
      from: {
        path: `^src/modules/${moduleName}/`,
      },
      to: {
        path: '^src/modules/',
        pathNot: [
          `^src/modules/${moduleName}/`,
          ...allowedTargets.map((target) => `^src/modules/${target}/`),
        ],
      },
    };
  }),
  {
    name: 'undeclared-module-no-imports',
    severity: 'error',
    comment:
      'Dentro de src/modules/ solo se permiten carpetas de módulos declarados en docs/architecture/modulos.md. Mové este archivo dentro de un módulo declarado o actualizá modulos.md y MODULE_DEPENDENCIES en .dependency-cruiser.mjs.',
    from: {
      path: '^src/modules/',
      pathNot: KNOWN_MODULE_PATH_PATTERN,
    },
    to: {},
  },
  {
    name: 'no-imports-from-undeclared-modules',
    severity: 'error',
    comment:
      'No se puede importar desde archivos sueltos ni módulos no declarados dentro de src/modules/. Usá el index.ts de un módulo declarado en docs/architecture/modulos.md o declará el módulo en la arquitectura y en .dependency-cruiser.mjs.',
    from: {
      path: '^src/',
    },
    to: {
      path: '^src/modules/',
      pathNot: KNOWN_MODULE_PATH_PATTERN,
    },
  },
];

/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment:
        'No se permiten ciclos de dependencias en src/. Rompé el ciclo extrayendo tipos o funciones compartidas a un archivo sin dependencias circulares o invirtiendo la dependencia según docs/architecture/modulos.md.',
      from: {
        path: '^src/',
      },
      to: {
        circular: true,
      },
    },
    {
      name: 'modules-only-import-public-index',
      severity: 'error',
      comment:
        'Un módulo de src/modules/ solo puede importar el index.ts público de otro módulo, nunca sus archivos internos. Exportá lo necesario desde src/modules/<módulo>/index.ts e importalo desde allí.',
      from: {
        path: '^src/modules/([^/]+)/',
      },
      to: {
        path: '^src/modules/',
        pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'modules-no-reexport-other-modules',
      severity: 'error',
      comment:
        'Un módulo no puede reexportar otro módulo (export ... from): quien lo importe accedería a un módulo que su mapa quizá le prohíbe. Usalo por dentro y exponé tus propios tipos y funciones; quien necesite el otro módulo debe importarlo según docs/architecture/modulos.md.',
      from: {
        path: '^src/modules/([^/]+)/',
      },
      to: {
        path: '^src/modules/',
        pathNot: '^src/modules/$1/',
        dependencyTypes: ['export'],
      },
    },
    {
      name: 'app-only-import-module-public-index',
      severity: 'error',
      comment:
        'src/app.module.ts y src/main.ts solo pueden importar el index.ts público de cada módulo, nunca sus archivos internos. Exportá lo necesario desde src/modules/<módulo>/index.ts e importalo desde allí.',
      from: {
        path: '^src/(?:app\\.module|main)\\.ts$',
      },
      to: {
        path: '^src/modules/',
        pathNot: '^src/modules/[^/]+/index\\.ts$',
      },
    },
    {
      name: 'only-composition-root-imports-modules',
      severity: 'error',
      comment:
        'Fuera de src/modules/, solo src/app.module.ts y src/main.ts pueden importar desde src/modules/ (y solo su index.ts). Mové el cableado del módulo a src/app.module.ts o src/main.ts.',
      from: {
        path: '^src/',
        pathNot: [
          '^src/modules/',
          '^src/common/',
          '^src/app\\.module\\.ts$',
          '^src/main\\.ts$',
        ],
      },
      to: {
        path: '^src/modules/',
      },
    },
    {
      name: 'modules-and-common-no-src-root-imports',
      severity: 'error',
      comment:
        'Ni src/modules/ ni src/common/ pueden importar archivos de src/ que estén fuera de esas dos carpetas. Mové el código compartido a src/common/ o consumí el index.ts público de un módulo permitido.',
      from: {
        path: '^src/(?:modules|common)/',
      },
      to: {
        path: '^src/',
        pathNot: ['^src/modules/', '^src/common/'],
      },
    },
    {
      name: 'common-no-modules',
      severity: 'error',
      comment:
        'src/common/ no puede importar de src/modules/. Mové el contrato o utilidad compartida a src/common/ o dejá que los módulos dependan de src/common/.',
      from: {
        path: '^src/common/',
      },
      to: {
        path: '^src/modules/',
      },
    },
    {
      name: 'domain-no-framework-or-io-layers',
      severity: 'error',
      comment:
        'Los archivos dentro de domain/ no pueden importar NestJS, TypeORM, pg, src/common/database ni carpetas http/ o persistence/. Mantené domain/ libre de framework e infraestructura y delegá esa integración a application/, http/ o persistence/.',
      from: {
        path: '^src/(?:domain/|.*/domain/)',
      },
      to: {
        path: [
          '(?:^|/)node_modules/(?:@nestjs/|nestjs-)',
          '^(?:@nestjs/|nestjs-)',
          '(?:^|/)node_modules/typeorm(?:/|$)',
          '^typeorm(?:/|$)',
          '(?:^|/)node_modules/(?:@types/)?pg(?:/|$)',
          '^pg(?:/|$)',
          '^src/common/database(?:/|\\.ts$)',
          '^src/(?:(?:http|persistence)/|.*/(?:http|persistence)/)',
        ],
      },
    },
    {
      name: 'domain-no-own-module-index',
      severity: 'error',
      comment:
        'Los archivos dentro de domain/ no pueden importar el index.ts de su propio módulo, porque arrastra el resto del módulo al dominio. Importá directamente el archivo de domain/ que necesitás o mové la coordinación a application/.',
      from: {
        path: '^src/modules/([^/]+)/(?:domain/|.*/domain/)',
      },
      to: {
        path: '^src/modules/$1/index\\.ts$',
      },
    },
    ...moduleDependencyMapRules,
  ],
  options: {
    doNotFollow: {
      path: ['node_modules'],
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
    skipAnalysisNotInRules: true,
  },
};
