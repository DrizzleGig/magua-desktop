/** Electron persistent partition that owns one workspace's renderer storage. */
export function workspaceSessionPartition(workspaceId: string | undefined): string | undefined {
  return workspaceId === undefined ? undefined : `persist:magua-${workspaceId}`
}
