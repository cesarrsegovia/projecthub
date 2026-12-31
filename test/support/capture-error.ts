/** The error that `work` rejects with. Fails if it does not reject. */
export async function captureError(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('Expected the operation to fail');
}
