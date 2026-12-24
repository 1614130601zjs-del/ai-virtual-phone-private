# Float × SillyTavern Bridge Protocol

Status: protocol foundation (v1). This document defines the data contract before the connector and Float UI are implemented.

## Architecture

SillyTavern runs on the user's phone or local machine. Float is hosted remotely, so Float must not attempt to read the local SillyTavern filesystem. A SillyTavern extension initiates the HTTPS connection and sends explicitly authorized data to Float.

- SillyTavern extension: reads local cards, chats, world info, regex rules, variables, and assets.
- Float: issues pairing codes, authorizes a connector, receives records, stores raw source payloads, and exposes import/compatibility status.
- The connector must never send data before the user approves pairing and the requested sync scope.

## Lossless data rule

Every imported record carries:
- `sourceRef`: stable source identity and optional update/hash information.
- `rawPayload`: the original SillyTavern object, preserved without lossy normalization.
- `normalized`: optional Float-friendly representation. This is additive and must never replace the raw source.
- `extensions`: unknown extension namespaces and fields, retained for forward compatibility.

Unknown fields, extension data, nested structures, and source relationships must survive import/export. If Float cannot execute a feature yet, it stores the raw data and reports the feature as pending. It must not silently discard or flatten the data into a persona string.

## Protocol envelope

Protocol identifier: `float-sillytavern-bridge`

Current protocol version: `1`

All requests include `protocol` and `protocolVersion`. A version mismatch must return a structured error rather than attempting an unsafe partial parse.

### Pairing

1. User opens Float's SillyTavern connection screen and creates a short-lived pairing code.
2. User enters or approves that code from the SillyTavern connector.
3. Connector sends `pair.request` over HTTPS with device identity, extension version, and supported capabilities.
4. Float verifies the one-time code, creates a revocable connection, and returns a scoped access token.
5. The access token is stored by the connector in local extension storage and can be revoked from Float.

Pairing codes are single-use, expire quickly, and are not reusable as access tokens. Tokens must be scoped to the granted capabilities and must not be placed in URLs.

### Sync

The connector sends `sync.push` batches with records and an optional cursor. Float responds with accepted/rejected counts and a next cursor. Retries must be idempotent by connection ID + source ID + source update/hash.

Supported record kinds in the protocol:
- `character`
- `worldbook`
- `regex`
- `variables`
- `chat`

Assets are represented by references and metadata; binary transfer will use a separate bounded upload flow. Do not inline unbounded image data in normal sync batches.

## Capability negotiation

Capabilities are explicit and additive:
- `characters.read`, `characters.watch`
- `worldbooks.read`
- `regex.read`
- `variables.read`
- `chat.read`, `chat.watch`
- `assets.read`

A connector advertises what it can read. Float reports what it can adapt. Lack of an adaptation capability must not block raw receipt and preservation when the user authorized the data category.

## Import and compatibility states

Each record receives a compatibility report:
- `raw_received`: source data is safely stored; no Float behavior adapter is claimed.
- `partially_adapted`: some fields/features are usable; others remain preserved but inactive.
- `adapted`: supported behavior is mapped and validated.
- `needs_review`: ambiguous or conflicting source data requires user review.
- `failed`: the record could not be accepted; the reason must be visible.

## Planned implementation stages

1. Pairing, token revocation, capability negotiation, and connection status.
2. Character list, preview, single import, batch import, and incremental updates.
3. Linked worldbooks, regex rules, variables, and asset transfer.
4. Chat history sync with stable cursors and raw-message preservation.
5. Memory extraction as a separate derived layer (timeline, relationship changes, events, character knowledge, unresolved threads). Summaries never overwrite original chat records.
6. Behavior adapters and compatibility tests for each SillyTavern feature.

## Security and privacy

- HTTPS only.
- One-time pairing code, short expiry, scoped revocable token.
- Explicit consent for each data category.
- Bounded request size and batch size.
- Rate limiting and replay/idempotency protection.
- No secrets in logs, query strings, or source control.
- Disconnect/revoke must immediately invalidate the connector token.
