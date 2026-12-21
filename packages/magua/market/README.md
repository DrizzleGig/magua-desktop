# Magua Market

Magua's built-in plugin market: browse, search, inspect permissions, install,
update, disable and remove plugins that are developed for Magua.

This package is an internal Magua product package. It is a vendored,
Magua-branded build of [`dsh-market`](https://github.com/dsh-market/dsh-market)
1.85.1 (MIT). The upstream license and attribution are kept in
[`LICENSE`](LICENSE) and [`PROVENANCE.md`](PROVENANCE.md). The upstream
package name and implementation identifiers remain for maintainability; the
user-facing product is **Magua Market**.

## Catalog

The default catalog is the bundled, reviewed `plugins.json` in this package.
It contains Magua plugins only, with categories, permissions, compatible
Magua versions, license and review status. The public
`awesome-dsh-plugin.com` catalog is not the default source.

The editable catalog source lives in the repository's `market/` directory:

- [`market/plugins.json`](../../../market/plugins.json)
- [`market/validate.mjs`](../../../market/validate.mjs)
- [`market/REVIEW.md`](../../../market/REVIEW.md)
- [`market/PULL_REQUEST_TEMPLATE.md`](../../../market/PULL_REQUEST_TEMPLATE.md)

## Submitting a plugin

A plugin is listed only after a reviewed pull request changes
`market/plugins.json`. The submitter:

1. adds one entry with `review.status: "pending"`;
2. runs `node market/validate.mjs`;
3. follows `market/REVIEW.md` for permissions, data boundaries, high-risk
   capabilities and compatibility;
4. opens a PR using `market/PULL_REQUEST_TEMPLATE.md`.

Magua maintainers review and merge; unreviewed entries do not appear in the
client. In-app submission and automated collection are planned product work;
until then the PR flow above is the source of truth.

## Status

- UI shell: vendored upstream client, Magua branding and local catalog.
- Catalog: 6 Magua plugins, reviewed manually.
- In-app author submission, review dashboard, tarball hosting and revocation
  are not complete.
- No public release; this package ships inside Magua only.

## License

MIT. See [`LICENSE`](LICENSE) and [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).
