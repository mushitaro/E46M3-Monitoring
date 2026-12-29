# Ported from karter16's MSS54 DS2 Tool

The files in this folder are ports of **karter16**'s
[MSS54 DS2 Tool](https://github.com/karter16/MSS54-DS2-Tool-Public), reworked in TypeScript for this package.

- **Credit:** karter16.
- **Terms:** this folder is not covered by the MIT licence at the root of this repository. The tool's own
  terms are in [its repository](https://github.com/karter16/MSS54-DS2-Tool-Public/blob/main/License.md).
  To use these files in a project of your own, ask karter16.

Everything the package adds of its own stays outside: which cable is used, how it waits, retries and
recovers, how a damaged echo is told from a stale one, and the one gate every frame passes. Code that comes
from the tool goes in here, with its credit.

| File | What it holds |
|---|---|
| `frame.ts` | Frame and checksum, control bytes, status bytes |
| `login.ts` | Login key, and the login step by step |
| `memory.ts` | Memory read and write payloads, the answer to a write |
| `blockDecoder.ts` | Field formats of the data blocks |

## Mixed files outside this folder

These are this project's own code with a step or a value that follows the tool. Where they follow it, a
comment says so. The credit and the terms above apply to those parts.

| File | What follows the tool |
|---|---|
| `packages/ds2-core/src/byteTransport.ts` | The shape of the calls a cable offers |
| `packages/ds2-core/src/transport.ts` | The control lines and the buffer size |
| `packages/ds2-core/src/webUsbFtdiTransport.ts` | A baud change on the open handle |

The offsets and scalings of the MSS54's live values and adaptations (`packages/ds2-mss54`) come from the same
tool: `THIRD-PARTY-NOTICES.md` §3.2.

`npm run verify:ported` fails when a file here has no row or no credit, when a name defined here is defined
again outside, and when a file of the package says it follows the tool without a row in the second table.
