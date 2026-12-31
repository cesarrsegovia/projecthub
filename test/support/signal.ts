export interface Signal {
  promise: Promise<void>;
  resolve: () => void;
}

/** A promise that the test resolves, to stop the code at a known point. */
export function createSignal(): Signal {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
