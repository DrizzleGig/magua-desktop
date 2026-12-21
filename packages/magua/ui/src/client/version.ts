// Electron passes verified versions to the renderer. Other faces use build-time values.
declare const __MAGUA_VERSION__: string
declare const __MAGUA_RUNTIME__: string
const desktop = typeof window === 'undefined' ? undefined : window.dshDesktopWorkspace
export const MAGUA_VERSION = desktop?.productVersion ??
  (typeof __MAGUA_VERSION__ === 'string' ? __MAGUA_VERSION__ : '0.0.0-dev')
export const MAGUA_RUNTIME = desktop?.runtimeVersion ??
  (typeof __MAGUA_RUNTIME__ === 'string' ? __MAGUA_RUNTIME__ : 'unavailable')
