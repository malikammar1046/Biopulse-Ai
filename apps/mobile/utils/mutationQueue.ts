/** Serialize writes and publish local changes only after server confirmation. */
export function createMutationQueue(isCurrent: () => boolean, onError: (message: string) => void) {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(
    write: () => Promise<{ data: T | null; error: string | null }>,
    commit: (data: T) => void,
  ): Promise<boolean> {
    const operation = tail.then(async () => {
      if (!isCurrent()) return false;
      try {
        const result = await write();
        if (!isCurrent()) return false;
        if (result.error || result.data == null || result.data === false) {
          onError(result.error || 'The server did not confirm this change. Please retry.');
          return false;
        }
        commit(result.data);
        return true;
      } catch (error) {
        if (isCurrent()) onError(error instanceof Error ? error.message : 'Unable to save. Please retry.');
        return false;
      }
    });
    tail = operation.catch(() => {});
    return operation;
  };
}
