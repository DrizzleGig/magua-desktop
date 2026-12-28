/** Prepare the Windows startup entries in the private, unsealed runtime copy. */
export declare function bundleWindowsStartup(runtime: string): Promise<Array<{ name: string; entry: string; inputs: number }>>
