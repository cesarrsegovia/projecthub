import type { Server } from 'node:http';
import request from 'supertest';

interface ApiOperation {
  readonly parameters: ReadonlyArray<{ readonly name: string }>;
  readonly responses: object;
  readonly security?: readonly unknown[];
}

/** The part of the Swagger document that the tests check. */
export interface ApiDocument {
  readonly paths: Readonly<Record<string, Record<string, ApiOperation>>>;
  readonly components: {
    readonly schemas: Readonly<Record<string, { readonly properties: object }>>;
  };
}

export async function readApiDocument(server: Server): Promise<ApiDocument> {
  const response = await request(server).get('/docs-json').expect(200);
  return response.body as ApiDocument;
}

/** Method, sorted parameters and statuses of each operation of a path. */
export function describePath(
  { paths }: ApiDocument,
  path: string,
): Array<[method: string, parameters: string[], statuses: string[]]> {
  return Object.entries(paths[path] ?? {}).map(([method, operation]) => [
    method,
    operation.parameters.map(({ name }) => name).sort(),
    Object.keys(operation.responses),
  ]);
}
