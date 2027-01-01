# Release text and blotter wording

Use `oneLinerDescription` in `scripts/release-body.js` for the release body.

Rules:
- Start with "This version..." or "This release..."
- One sentence, no bullets
- Lead with the biggest features/fixes, group minor ones
- Plain language (user-facing)
- End with a period

Good examples:
- "This version adds backlinks for quoted posts, a copy user ID menu item, and clearer reply previews."
- "This release adds pseudonymity mode support per-reply and fixes timezone display issues."

## Blotter message

The blotter is the news box that 5chan users see above every board. It is not a changelog: GitHub releases already list everything. **Most releases get no entry.** Add one only when a user would want to hear the news even if they never read release notes, such as new boards, a new way to post, or a change to how 5chan works for everyone.

- One piece of news per entry. Mention a second only when it is just as big; never pad the line with smaller changes.
- Write a plain sentence or phrase of about 30–75 characters. The blotter script prepends `vX.Y.Z: ` automatically.
- No entry for bug fixes, speed or stability work, layout changes, new banners, settings, moderator tools, or improvements to something that already exists.
- When unsure, leave it out.

Plain-English rules (apply always, no matter what):
- Write for a user who has never read the code. Each highlight must be self-explanatory to a non-dev reader of 5chan.
- No internal library or module names (e.g. "Pretext", "Zustand", "portless", "Vite", "oxlint"). Translate into the user-visible effect.
- No dev shorthand: avoid "perf", "deps", "refactor", "impl", "selector", "reducer", "hook", "a11y", "i18n", "DX", "CI", "CD", "lint", "typecheck".
- No codebase-only identifiers, file paths, component names, or PR numbers.
- Prefer the user-visible *outcome* over the mechanism. Example: "compact account history" (describes the code) → "performant account history" (describes what the user gets).
- Phrases must read as natural plain English. If a highlight needs a developer to explain it, rewrite it.
- Avoid broad maintenance labels like "security fixes", "bug fixes", or "stability fixes"; they are usually invisible, redundant, and dull. Only mention security or stability work when the user can perceive the outcome, and phrase it as that outcome.
- Okay to name concrete user-visible features/areas: "Tripcodes", "Archive search", "Multiboards".

Good examples (the part **you** write, without the `vX.Y.Z:` prefix):
- "The 5chan Pass is now on sale"
- "New board: /oc/ - Original Content"
- "Location and camera data is now removed from images before upload"

Bad examples (and why):
- "All 78 homepage boards now come built into the app" — describes how it works; say "The last 13 homepage boards are now open".
- "Board challenge previews, faster catalog browsing" — a list of small changes; this release needed no entry.
- "Pretext feed sizing" — names an internal library; user has no idea what this is.
- "Mobile scroll perf" — "perf" is dev shorthand; say "smoother mobile scrolling".
- "Compact account history" — describes the implementation; "performant account history" describes what the user gets.
- "Refactor memoized selectors" — three dev terms in a row; rewrite or drop.
- "Security fixes" — generic maintenance label; invisible to regular users and not interesting to read.

Pass the blotter message, rather than the longer release-body sentence, to `scripts/update-blotter.js release --message`.
