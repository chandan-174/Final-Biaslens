// This is convenience storage, not encryption or an authorization boundary.
// Legacy unscoped keys must never be loaded because their owner is unknown.
export function workspaceStorage(userId: string) {
  const scoped = (key: string) => `biaslens:workspace:${userId}:${key}`;
  return {
    getItem(key: string) { return localStorage.getItem(scoped(key)); },
    setItem(key: string, value: string) { localStorage.setItem(scoped(key), value); },
    removeItem(key: string) { localStorage.removeItem(scoped(key)); },
  };
}
