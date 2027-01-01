# Roadmap

Features we are considering for 5chan, and what would make us start each one. Nothing here is a promise or has a date. Bugs and work already under way are in [GitHub issues](https://github.com/bitsocialnet/5chan/issues).

Every entry has to fit [PRODUCT.md](../PRODUCT.md): 5chan keeps the classic imageboard interface by default. 5chan is open source, so anything that only some people want can also be a userscript, a browser extension or a fork.

Last reviewed: 2027-01-01.

## Considering

### Chans: groups of boards with their own name and look

Let anyone start a chan on 5chan: a signed list of boards with its own front page, look and optional `.bso` name. It needs no website or domain. Its owner can close the front page, but cannot take down boards that other people own and host, and anyone can copy the list and carry on with those. Letting boards set their own look comes first.

- **Status:** proposed direction. See [altchans.md](altchans.md).
- **Start when:** the maintainers agree on the direction and a hand-made example chan works in a prototype.

### Thread watcher

A small box listing the threads you follow on every board, with new reply counts and a mark on threads where someone replied to you. 4chan has one built in, off by default, and 5chan would copy that one.

- **Status:** on hold. Pinned threads already save a thread and count its new replies, but only inside the catalog.
- **Start when:** users ask for it specifically.
- **Needs:** a limit on watched threads, because each one is another thread the browser keeps updating over the peer-to-peer network.

### Native mobile apps

Apps for Android and iOS built with React Native. See the [research and decision record](native-mobile-research.md).

- **Status:** proposal.

## Waiting on the protocol

- **Reporting posts to a board's moderators:** [#1087](https://github.com/bitsocialnet/5chan/issues/1087)
- **Keeping private mod queue data in memory only:** [#1392](https://github.com/bitsocialnet/5chan/issues/1392)

## Open questions

- **Reporting bugs privately from 5chan:** [#1387](https://github.com/bitsocialnet/5chan/issues/1387)
- **Whether any board would benefit from Mini Apps:** [#1386](https://github.com/bitsocialnet/5chan/issues/1386)

## Not planned

- **A built-in equivalent of 4chan X or its forks:** video editing, theme packs, scrollbar markers, gallery downloads and link rewriting are better as userscripts.
- **Single-key shortcuts:** 4chan has nine, off by default. Nobody has asked for them on 5chan yet.
- **Modernizing the default interface:** see [CONTRIBUTING.md](../CONTRIBUTING.md#settled-design-decisions).

## Changing this file

Add a feature when there is a concrete request or a reason it matters to 5chan's purpose. Say what it is, its status and what would make us start. Move long research to its own file in `docs/` and link it. Remove an entry once it ships; the [changelog](../CHANGELOG.md) covers it from there.
