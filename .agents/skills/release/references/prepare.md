# Prepare a 5chan release

Inspect the current version, applicable prior release tag, and unreleased commits. Preserve unrelated edits and use the requested version or bump; ask only when the version choice remains materially ambiguous. If no unreleased work exists, report that before generating a release.

Read [release text and blotter wording](release-content.md) when composing either message. The longer release-body sentence and short in-app blotter serve different surfaces. A preview shows their proposed text and file changes without applying them.

For authorized preparation:

- Update `oneLinerDescription` in `scripts/release-body.js` and the version in `package.json`.
- Run `corepack yarn install` to synchronize `yarn.lock`, then `corepack yarn changelog` to regenerate `CHANGELOG.md`.
- Decide whether the release has blotter news. Most releases do not: then skip the `release` command below. If it does, add the short message to `src/data/5chan-blotter.json` through the existing script, which also rewrites `src/data/5chan-blotter-latest.json` (the entries board pages load), and commit both:

```bash
node scripts/update-blotter.js release --message 'USER-FACING NEWS'
corepack yarn blotter:check
node scripts/sync-android-release.mjs
```

Use proper shell quoting for the actual message. The script reads the version from `package.json` and release date from `CHANGELOG.md`; preserve that ordering. Never add filler so that a release has an entry. Resolve a validation failure from its evidence.

`sync-android-release.mjs` writes the literal `versionCode`/`versionName` in `android/app/build.gradle` that F-Droid's update checker reads (Android builds fail while they differ from `package.json`), and, when the release has a blotter entry, its message as F-Droid's `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt`. Commit what it writes with the release.

Inspect the generated diff and follow `docs/agent-playbooks/verification.md` for final checks and required LLM context generation. Do not stage build output. Release signing/build publication is handled by `.github/workflows/release.yml`; never copy signing secrets into local instructions or logs.
