// Loaded as bytes by the worker's esbuild binary loader.
declare module 'quickjs-wasi/quickjs.wasm' {
  const bytes: Uint8Array<ArrayBuffer>
  export default bytes
}
