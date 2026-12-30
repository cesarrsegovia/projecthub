import { DataSource, TypeORMError, type DataSourceOptions } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DatabaseConnectionError,
  connectDataSource,
} from './connect-data-source.js';

const options: DataSourceOptions = {
  type: 'postgres',
  url: 'postgresql://user:SecretPass99@localhost:5433/db',
};

describe('connectDataSource', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('replaces a connection error without keeping anything it carries', async () => {
    vi.spyOn(DataSource.prototype, 'initialize').mockRejectedValue(
      Object.assign(new Error('SecretPass99'), {
        code: 'ERR_INVALID_URL',
        input: options.url,
      }),
    );

    const error: unknown = await connectDataSource(options).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(DatabaseConnectionError);
    expect(error).toMatchObject({
      message: expect.stringContaining('(ERR_INVALID_URL)') as unknown,
    });
    expect((error as Error).cause).toBeUndefined();
    expect((error as Error).stack).not.toContain('SecretPass99');
  });

  it('reports a password with invalid percent-encoding as a connection problem', async () => {
    await expect(
      connectDataSource({ ...options, url: 'postgresql://user:%zz@host/db' }),
    ).rejects.toBeInstanceOf(DatabaseConnectionError);
  });

  it.each([
    ['timeout expired', ' (timeout expired). Check'],
    ['server said SecretPass99', 'the database. Check'],
  ])('explains "%s" only if it is a known fixed text', async (text, shown) => {
    vi.spyOn(DataSource.prototype, 'initialize').mockRejectedValue(
      new Error(text),
    );

    await expect(connectDataSource(options)).rejects.toThrow(shown);
  });

  it('closes a connection that is established after giving up', async () => {
    vi.useFakeTimers();
    const destroy = vi
      .spyOn(DataSource.prototype, 'destroy')
      .mockResolvedValue();
    let connected: (dataSource: DataSource) => void = () => undefined;
    vi.spyOn(DataSource.prototype, 'initialize').mockReturnValue(
      new Promise((resolve) => {
        connected = resolve;
      }),
    );

    const result = expect(connectDataSource(options)).rejects.toBeInstanceOf(
      DatabaseConnectionError,
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(destroy).not.toHaveBeenCalled();

    connected(new DataSource(options));
    await vi.advanceTimersByTimeAsync(0);
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('does not disguise a wrong entity definition as a connection failure', async () => {
    const entityError = new TypeORMError('Missing primary column');
    vi.spyOn(DataSource.prototype, 'initialize').mockRejectedValue(entityError);

    await expect(connectDataSource(options)).rejects.toBe(entityError);
  });
});
