# Contributing to Magua

English | [中文](CONTRIBUTING.zh.md)

A short example of a scene that went wrong is often enough to start. You can help by testing a save, suggesting clearer wording, translating a page or submitting a focused fix.

## Report a problem or suggest a change

For download, checksum, installation or signing issues, use the [installation form](https://github.com/DrizzleGig/magua-desktop/issues/new?template=install.yml). For other problems, search [GitHub Issues](https://github.com/DrizzleGig/magua-desktop/issues) first. Add details to an existing issue or [open a new one](https://github.com/DrizzleGig/magua-desktop/issues/new/choose).

- **Identify the build.** Include the app version, download source, device, OS and workspace. For the web demo, include the browser and say whether you refreshed the page.
- **Describe the writing task.** What did you want to keep, and what did you expect to change? Give the shortest steps, expected result and actual result. For a feature, explain how you handle the task today.
- **Protect your work.** If text disappears, stop editing the affected copy. Preserve the original and backups. Reproduce with invented text in a separate library. Keep private drafts, source works, chat histories, keys, local paths and unredacted logs out of reports and screenshots.

A useful test for **Fan fiction** is to write “It snowed” in a sample original, create a branch, change the weather to rain in the branch, then reopen both. Report which version shows snow and which shows rain.

## Work on a change

1. For a large change, describe the workflow in an issue first, especially if it affects storage, model requests or workspace access. Include how a writer can recover if the operation fails.
2. Fork the repository and branch from the latest `main`. See [development setup](docs/development.md) for prerequisites and the [Windows build guide](MAGUA.md) for the legacy desktop release. GitHub’s alpha archives lack the full alpha build project.
3. Start in the module that owns the behavior. The [editor and workspaces](packages/magua/ui), [books, chapters and drafts](packages/magua/novel-core) and [desktop app](apps/desktop) have separate responsibilities. Keep the change focused and preserve unrelated edits.
4. Use fictional material and an isolated data directory. For manuscript changes, check approval, save, reopen and undo. For fan fiction, verify that the original stays unchanged. For workspace changes, check that unrelated books and sessions stay inaccessible.
5. For documentation, update the English and Chinese pages together. Compare links and examples, then refresh only the matching translation records. See the [pairing guide](docs/i18n/README.md).

## Submit a pull request

Link the issue, describe what a writer can now do and list the checks you ran. Include the tested platforms, anything unverified and a redacted screenshot for visual changes. Follow the [pull request template](.github/pull_request_template.md) to describe AI assistance and the parts you verified yourself.

Keep credentials, manuscripts, build outputs and installers out of commits. If you bring in code or artwork, include its source and license. See the [MIT license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md).
