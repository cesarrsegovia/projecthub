import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/** The real CLI, with the same arguments as the `migration:run` script. */
export async function runMigrations(env: NodeJS.ProcessEnv): Promise<void> {
  await promisify(execFile)(
    process.execPath,
    [
      '--import',
      './typeorm-register.mjs',
      './node_modules/typeorm/cli.js',
      'migration:run',
      '-d',
      'src/common/database/data-source.ts',
    ],
    { env },
  );
}
