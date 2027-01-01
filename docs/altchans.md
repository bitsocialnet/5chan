# Chans on 5chan

Research date: 2027-01-01. Status: proposed direction. Nothing here is built or approved.

## Goal

Make starting a chan on 5chan better than starting a new imageboard website.

Today an altchan is a website: one owner, one server, one domain. If any of them goes, so do the boards and every post. The aim is not to copy those sites or host them inside 5chan. On 5chan, running a chan should give nobody control over boards that other people own, and anyone should be able to carry the chan on with the boards that stay online.

## Proposal

**A chan is a community list plus a home board.** Both already exist in the protocol.

- **The list** says which boards are in the chan. It is a [BSIP-15 community list](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-15.md): a title, a description and a set of boards, signed by the chan's curator and addressed by its content. Anyone can keep a copy available, and nobody can alter it.
- **The home board** is the chan's front door, with its name, look, rules, news and a place to talk about the chan. It is an ordinary board, so it can have a `.bso` name such as `example.bso`, and it points to the current list.

5chan opens `example.bso` as a front page with the chan's own banner, colors and boards. Inside it, `/b/` is that chan's `/b/`. No website, domain or server for the chan itself is needed. Each board, the home board included, still needs a node that stays online, run by its owner or a hosting service.

The home board is needed because a list cannot do this alone. A list never changes: each revision is a new list with a new address, by design. Names point to boards, not to lists. BSIP-15 already expects curators to announce revisions through a community they run.

## Why this is better than an altchan

| | Altchan website | Chan on 5chan |
| --- | --- | --- |
| Who can end it | The owner, the hosting company or the domain registrar | Whoever owns the home board or the name can close the front door, but not boards owned and hosted by other people. Anyone can open a new chan around those. |
| If the owner turns bad | Users start again elsewhere with no posts | Anyone publishes a new list. Boards run by other people keep their posts. Boards the owner also runs can go down with them. |
| Who owns the boards | The site owner | Each board has its own owner |
| A board in several chans | Not possible | Possible, with the same posts in each |
| Name | A rented domain that can be seized | A `.bso` name held by a key, in a registry nobody controls |
| Cost to start | Server, domain and upkeep | A signed list, and a home board on a node that stays online, yours or a hosting service's. No domain, and the name is optional. |
| Where it opens | One website | 5chan, and any Bitsocial client that adds support |

The second row matters most. Many altchans began as a split from another chan, and each split started empty. Here a split copies a list.

## What 5chan and the protocol still need

- **Board codes in a list.** BSIP-15 entries have a title, description and tags, but no short code such as `b`. Readers keep extra signed fields, but `pkc-js` refuses to create a list with them. This needs a small BSIP-15 addition and a `pkc-js` release.
- **A link from the home board to its list.** The board record's `suggested` object accepts extra fields, so a prototype needs no protocol change. The field name should be agreed in a BSIP.
- **Support in the client.** `pkc-js` can load and publish lists. `bitsocial-react-hooks` and 5chan do not use them yet.
- **Publishing from the web app.** Publishing a list needs a full node or an RPC server. The desktop app has one, but the web app can only read lists unless it is connected to one.
- **Board looks.** The same `suggested` object already has colors, a banner and a background image, which 5chan ignores today.

## Steps

### 1. Board looks

The owner sets a banner, a background, and a short list of colors and fonts. 5chan checks each value and applies it to its theme variables.

- Use the existing `suggested` fields first, then add about 20 named colors. Each 5chan theme defines around 150 variables, so derive the rest.
- Viewers can turn looks off, for one board or for all.
- Boards opened through 5chan's own directories keep the classic themes.
- Reject color pairs that are hard to read.

This is useful by itself, and gives a chan its look in step 2.

### 2. Open a chan

Open a home board with a list as a chan: front page, board bar and board codes. Let people add a chan to their top bar.

- Links to threads keep using the board's address, so they still work if the chan changes or disappears.
- A chan is never listed on 5chan's front page by default.

### 3. Create and copy a chan

Create a chan in the desktop app or through a connected node: pick boards, give them codes, set the look and publish. "Copy this chan" starts a new one from an existing list.

### 4. Competing boards inside a chan

A large chan could let several boards compete for its `/b/`, as 5chan's directories do ([BSIP-19](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-19.md)). Start with one board per code and add this only if chans ask for it.

### Custom CSS, only if looks are not enough

CSS from a stranger can send what is on the page to another server, hide warnings or draw a fake prompt, even without scripts. If owners show looks that step 1 cannot make, allow CSS only inside the board's own posts and header, never around settings, accounts, passes, challenges or posting forms. For comparison, jschan's default configuration caps a board's CSS at 10,000 characters and rejects `@` and `url(`.

## Open questions

- **What happens when a curator changes the list?** BSIP-15 says a client must not move to a new list unless the user or the app's configuration chooses it, because one update could send everyone somewhere harmful. Suggested answer: a first visit opens the current list, and people who already added the chan see which boards were added or removed before they accept.
- **Who signs when a chan has several curators?** A list has one signer. Any of them could publish their own list, but the home board points to one.
- **Can a chan share moderators across boards?** Each board has its own. A chan could recommend a team, but board owners would have to add it.
- **What if the home board goes offline?** Boards and existing copies of the list keep working, but new visitors cannot open the chan by name until it returns or the name is pointed to another board.
- **Images** such as banners still load from ordinary media hosts. They can be removed there, and the host sees the viewer's IP address.

## Risks

- **Empty chans.** Making a chan easy to start does not bring people to it. Boards shared between chans help, since a new chan can open with active boards.
- **Content we do not want to promote.** Anyone can run a board or publish a list. What 5chan lists or features stays a choice.
- **Existing altchans may not move.** Their old posts cannot become Bitsocial posts, because those are signed by their authors. The main audience is people about to start a new chan.

## Background: altchans today

[AllChans](https://allchans.org/), a directory of imageboards, listed 119 sites on the research date and keeps 63 posts about dead ones. We requested the front page of 115 of them once, by script, so these numbers are rough:

- 100 answered normally. The other 15 returned an error, which can also mean they block automated requests.
- The median front page linked to 7 boards, among the 70 sites where we could count them.
- 15 sites had catalogs we could read for recent activity. They had between 2 and 49 threads with a new post in the previous 24 hours, across the boards we read.

Where we could measure them, they are small groups of boards, each with its own server to run. Their identity is more than colors: a name, artwork, a language or hobby, and a culture.

## Before building

1. Make one chan by hand from boards that already exist, and open it in a prototype of steps 1 and 2.
2. Try to give it three very different looks using only the values in step 1.
3. Ask a few people who run or want to start an altchan whether they would use it, and what is missing.
