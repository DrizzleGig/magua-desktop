/**
 * Build facade for the vendored host plugin.
 *
 * The runtime entry is `lib/index.js`, which is the upstream MIT source with
 * Magua routes, data paths, assets, and labels. This module keeps the workspace
 * build graph aware of the package without copying the 200 KB host source into
 * a second generated bundle.
 */
export {}
