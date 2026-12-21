// Thin Magua wrapper over the vendored dsh-market host plugin.
// The upstream implementation stays in vendor/; this package gives the
// monorepo a typed TS entry so the normal package build can emit lib/index.js.
export { name, Config, apply } from './upstream/index.js'
