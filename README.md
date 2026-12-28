<p align="center">
  <img src="public/assets/banners/after-school-handheld.383d59f4046d.jpg" alt="" width="31%">
  <img src="docs/assets/readme-logo.png" width="31%" alt="5chan">
  <img src="public/assets/banners/train-window-fish.2b524f96b185.jpg" alt="" width="31%">
</p>

<p align="center">[&nbsp;<a href="https://5chan.app/">Home</a> / <a href="https://5chan.app/#/an/catalog">Catalog</a> / <a href="#downloads">Downloads</a> / <a href="#creating-a-board">New board</a>&nbsp;]</p>

5chan is an open-source, peer-to-peer imageboard built on [Bitsocial](https://bitsocial.net). Anyone can run a board, set its rules and choose its moderators. Several boards can compete for the same spot on the front page.

## Browse 5chan

[**Catalog**](https://5chan.app/#/an/catalog) · Scan a board by thumbnail. Each image opens a thread.

[![The Animals & Nature catalog on 5chan](docs/assets/catalog.png)](https://5chan.app/#/an/catalog)

[**Thread**](https://5chan.app/#/photography-posting.bso/thread/QmeBdPYLT8hgB4tXMWwcQicoGRtj7cbfZgLx6KhzWba84t) · Open an image, follow a quoted reply or post one of your own.

[![Random Slices of Night, a photography thread on 5chan](docs/assets/thread.png)](https://5chan.app/#/photography-posting.bso/thread/QmeBdPYLT8hgB4tXMWwcQicoGRtj7cbfZgLx6KhzWba84t)

### How directories work

Take [`/biz/`](https://5chan.app/#/biz/). Only one board gets the Business & Finance slot on the front page, but you can [see the other candidates](https://5chan.app/#/biz/directory). Open any board by its address or subscribe to pin it to your top bar, even if it never wins a slot.

Developers review [directory submissions](#submitting-your-board-to-a-directory) through pull requests to [bitsocialnet/lists](https://github.com/bitsocialnet/lists/tree/master/5chan-directories), and 5chan Pass holders vote for boards on each directory's page. The board with the most votes takes the slot. Until somebody votes in a directory, the list decides. The design for BSO holder participation is still open.

### Hosting a board

If Forge hosting is configured, you can create a board without running a node. Forge runs [5chan Board Manager](https://github.com/bitsocialnet/5chan-board-manager) for you. To [host your own board](#creating-a-board), use the desktop app or connect the web client to your node over RPC. Keep the node online and run the board manager for bump limits, archiving and retention.

## Downloads

> [!WARNING]
> **Hosting a board on desktop?** Stop all apps sharing the node and back up the entire PKC data directory **before installing or launching the update**. On Windows, running `Setup.exe` can launch the app automatically. Database version 53 permanently removes invalid posts and edits and records with duplicate signatures. When a post or reply is removed, even valid replies beneath it are lost. [Databases older than version 52](https://github.com/pkcprotocol/pkc-js/releases/tag/v0.0.177) also lose old-format posts, their replies and affected edits and moderation records. The automatic backup is deleted on success. Databases older than version 37 need the extra step below.
>
> [Databases older than version 50](https://github.com/pkcprotocol/pkc-js/pull/640) also lose posts, replies, edits and moderation records signed for a different `.eth` name, along with their entire reply chains. Any bans imposed by those deleted moderation records end.
>
> The default directory is `~/Library/Application Support/pkc` on macOS, `%LOCALAPPDATA%\pkc\Data` on Windows, and `~/.local/share/pkc` on Linux (`$XDG_DATA_HOME/pkc` if configured). Account exports omit local board data. If 5chan restarts after an update and prompts you to back up, choose **Quit to back up** before copying the folder. Reopen 5chan once you have a backup.

<details>
<summary>Extra step for databases older than version 37</summary>

Keep your backup untouched. Use [Bitsocial CLI 0.22.0](https://github.com/bitsocialnet/bitsocial-cli/tree/v0.22.0#bitsocial-community-start-addresses), which includes pkc-js 0.0.171, to start each affected community once. This puts the community online. With Node 22.24.0, run the following in a terminal, replacing the quoted path with the absolute path of the original PKC directory your desktop app uses (see the paths above).

```sh
npx --package=@bitsocial/bitsocial-cli@0.22.0 bitsocial daemon --pkcOptions.dataPath "/path/to/pkc"
```

In a second terminal, list the communities and check the `Started` column. For each affected community that is stopped, replace `ADDRESS` with its listed address and run the start command.

```sh
npx --package=@bitsocial/bitsocial-cli@0.22.0 bitsocial community list
npx --package=@bitsocial/bitsocial-cli@0.22.0 bitsocial community start ADDRESS
```

If any start fails or a community is missing, stop here and keep the backup. After all affected communities start successfully, press Ctrl+C in the daemon terminal and wait for shutdown. The updated app will open the upgraded directory at its usual path.

</details>

- **Web version**: https://5chan.app (also available on https://5chan.eth using [Freedom Browser](https://freedom.baby/) or Brave/IPFS Companion)
- **Desktop version** (full P2P bitsocial node, seeds automatically): Available for Mac/Windows/Linux, [download from the release page](https://github.com/bitsocialnet/5chan/releases/latest)
- **Mobile version**: Available for Android, [download from the release page](https://github.com/bitsocialnet/5chan/releases/latest)

## Run 5chan in Your Browser With a Local Node

If you want the full P2P node but prefer opening 5chan in your normal browser instead of using the desktop app, use [bitsocial-cli](https://github.com/bitsocialnet/bitsocial-cli). It runs the Bitsocial/IPFS node and serves the bundled 5chan Web UI locally, so you do not need to run this repository separately.

```sh-session
npm install -g @bitsocial/bitsocial-cli
bitsocial daemon
```

When the daemon starts, it prints a `WebUI (5chan - Imageboard-style UI)` URL. Open that URL in your browser to use 5chan through your local node. See the [bitsocial-cli daemon docs](https://github.com/bitsocialnet/bitsocial-cli#running-daemon) for details.

## Creating a Board

In the bitsocial protocol, a 5chan board is called a _community_. To deliver the expected 5chan imageboard UX, a board should run on a bitsocial node together with [5chan Board Manager](https://github.com/bitsocialnet/5chan-board-manager). The board manager applies imageboard-style lifecycle rules that bitsocial communities do not enforce by themselves: thread limits, bump limits, archived-thread retention, and purging of author-deleted content.

To create and run a board:

1. Follow the Docker Compose flow in the [5chan-board-manager README](https://github.com/bitsocialnet/5chan-board-manager#docker-compose-recommended);
2. Create your community and add it to 5chan Board Manager using the commands shown there;
3. Keep the manager running so it can apply 5chan board behavior such as thread archiving, bump limits, and retention cleanup.

Once created, anyone can connect to your community using any bitsocial client (such as 5chan) by using the community address. The address is not stored in any central database—bitsocial is a pure peer-to-peer protocol.

Without 5chan Board Manager, a community can still be opened in 5chan, but it will not behave like a conventional imageboard board: old threads will not be archived when they fall past the last page, bump limits will not be enforced, archived threads will not be purged after the retention window, and author-deleted content will not be automatically purged.

**In-app creation**: The 5chan desktop app, which runs a full bitsocial node, and any 5chan client connected to a bitsocial node over RPC can create a board with the **[Create Board]** button in the top bar. The connected node hosts the board, so it must stay online. The owner and admins can then edit the board as JSON with **[Board Settings]** on the board page from any client: admins can change its public settings, the owner can also change roles and the address, and private settings such as challenges can only be edited on the node that hosts the board. Run 5chan Board Manager for the board on the same node to get the lifecycle rules described above.

## Submitting Your Board to a Directory

To have your board appear in a directory on the 5chan homepage:

1. Ensure your board meets these requirements:
   - Active and well-moderated
   - Relevant to the directory category
   - **99% uptime** (since a board acts like its own server—it's a P2P node)
   - **One file per post**: galleries stay off (`features.maxPostGalleryItems` and `features.maxReplyGalleryItems` unset or 0). Directory boards keep 4chan's layout, where each image has its own post number to reply to, whichever board hosts the directory. Boards outside directories can enable galleries.

2. Open a pull request on GitHub by editing the relevant file in the [5chan-directories folder](https://github.com/bitsocialnet/lists/tree/master/5chan-directories)

3. Add your board's entry with:
   - Title: in the format `/directoryCode/ - Title`, e.g. "/biz/ - Business & Finance";
   - Address: the bitsocial community address, whether IPNS key (`12KooW...`) or readable `.bso` name (`mydomain.bso`);
   - NSFW status: `true` or `false`, must match the standard classification for the directory code.

4. The developers will review your PR and merge it if approved

**Note**: Even if your board isn't assigned to a directory, users can still access it at any time using its bitsocial community address. Directory assignment only affects visibility on the homepage.

## Development

[![Build Status](https://img.shields.io/github/actions/workflow/status/bitsocialnet/5chan/ci.yml?branch=master)](https://github.com/bitsocialnet/5chan/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/endpoint?url=https://bitsocialnet.github.io/5chan/badges/coverage.json)](https://github.com/bitsocialnet/5chan/blob/master/scripts/write-coverage-badge.mjs)
[![Release](https://img.shields.io/github/v/release/bitsocialnet/5chan)](https://github.com/bitsocialnet/5chan/releases/latest)
[![License](https://img.shields.io/badge/license-GPL--3.0--or--later-red.svg)](https://github.com/bitsocialnet/5chan/blob/master/LICENSE)
[![Commitizen friendly](https://img.shields.io/badge/commitizen-friendly-brightgreen.svg)](http://commitizen.github.io/cz-cli/)

[Join the 5chan developer group on Telegram](https://t.me/fivechandev)

### Prerequisites

- Node.js 24.24.0 for local HTTPS development. Portless requires Node.js 24 or newer. With Node.js 22.24.0 from [`.nvmrc`](./.nvmrc), use `PORTLESS=0 yarn start` to run Vite directly.
- Corepack enabled once per machine: `corepack enable`

### Contributor Setup

1. Run `nvm install 24.24.0 && nvm use 24.24.0`
2. Run `corepack enable` once
3. Use plain `yarn install`, `yarn build`, and `yarn test`

### Setup

1. Clone the repository
2. Install dependencies: `yarn install`
3. Start the web client: `yarn start`

The dev server normally runs at https://5chan.localhost via [Portless](https://github.com/vercel-labs/portless), which gives each Bitsocial project a stable, named URL instead of a random port. Portless serves this URL over HTTPS on port 443. The first `yarn start` after installation or a proxy restart may prompt for sudo. On non-`master` branches, or when another legacy process is already holding the canonical route, `yarn start` will automatically use a branch-scoped `*.5chan.localhost` URL instead of failing. To bypass Portless and use a plain Vite dev server, run `PORTLESS=0 yarn start`; it will start at `http://localhost:3000` and automatically fall forward to the next free port if `3000` is already in use.

Installing Portless leaves an existing proxy running with its old network settings. Once the shared proxy is idle, run `yarn portless proxy stop`, then `yarn start`. The updated proxy listens on loopback by default.

For device testing on a USB-connected Android phone (without relying on `5chan.localhost` DNS from the device):

- `yarn start:android-usb` starts Vite bound to `127.0.0.1` and runs `adb reverse`, so the phone can load the dev site at `http://localhost:3000`. When the server is up, it opens that URL in each connected device’s default browser via `adb`. Set `ANDROID_USB_OPEN_BROWSER=0` to skip auto-open. Requires [Android platform-tools](https://developer.android.com/tools/releases/platform-tools) (`adb` on your `PATH`), USB debugging enabled, and the device showing as `device` in `adb devices`.

### Scripts

- **Web client**: `yarn start` (https://5chan.localhost)
- **Web client (Android phone over USB)**: `yarn start:android-usb` (see above)
- **Electron client** (must start web client first): `yarn electron`
- **Electron client** (don't delete data): `yarn electron:no-delete-data`
- **Web client and electron client**: `yarn electron:start`
- **Web client and electron client** (don't delete data): `yarn electron:start:no-delete-data`

### Challenge Types

Bitsocial communities can require users to solve one or more anti-spam challenges before a publication is accepted. 5chan already supports multiple challenge types, including `url/iframe` challenges so [Mintpass](https://github.com/bitsocialnet/mintpass) communities can run their iframe flow directly inside a modal. The modal first shows a hostname confirmation (showing only the host for mintpass.org, full URL otherwise), then opens the HTTPS iframe with the current theme, replaces `{userAddress}` tokens with the signed-in address, and submits automatically when the user finishes.

5chan also has an optional UX integration with [`@bitsocial/ai-moderation-challenge`](https://github.com/bitsocialnet/ai-moderation-challenge): when a failed verification contains the exact message `This media was already posted recently.`, 5chan abandons the rejected pending publication, returns to the originating post form, preserves the draft, and shows the message inline. This string is an intentionally small cross-package contract rather than a package dependency. Challenges that omit it, or return any other error, continue through the normal generic challenge-error flow.

While waiting for a challenge or answer verification, unpublished posts explain that the board is checking the post or verifying its challenge answers. The AI moderation notice appears only after challenge answers have been submitted, while waiting for verification, so it does not appear before Spamblocker opens. It also requires the target board's cached public `community.challenges` to contain the package's exact description, `Moderate Bitsocial publications with AI.`, with type `text/plain`. Unknown or customized metadata gets no AI notice. This describes the board's configuration, not live AI progress or confirmation that its earlier checks passed; other publishing states and errors retain their existing messages.

### Build

The Linux/Windows/macOS/Android build scripts are in [.github/workflows/release.yml](https://github.com/bitsocialnet/5chan/blob/master/.github/workflows/release.yml)

## License

5chan is open-source software (GPL-3.0-or-later) with no owner—anyone can host their own instance on any domain. The operator of any domain is merely hosting the web app and does not own, create, moderate, or control 5chan or any board content, which is stored peer-to-peer and generated by board owners and users.
