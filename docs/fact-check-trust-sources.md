# Fact Check Trust Sources

Trust Sources are a human-reviewed local reference collection. They are stored on the machine that runs the Fact Check host; the package does not upload, crawl or synchronize this directory.

## Directory layout

Choose one stable local working directory in the host configuration, for example:

```text
~/.local/share/fact-check/trust-sources/
└── sources/
    ├── official-regulation-2026/
    │   ├── content
    │   └── metadata.json
    └── vendor-architecture-guide/
        ├── content
        └── metadata.json
```

The `content` file is the exact byte stream reviewed by the human. The filename and media type are retained in `metadata.json`; keeping the payload in a fixed internal filename avoids path traversal and accidental path-based writes. Each source ID has its own directory.

You may populate a source directory directly: copy the reviewed bytes to `content` and provide a valid `metadata.json` sidecar with an approved human review entry. The library's `list()` and `get()` methods read this layout. A host may alternatively provide an approval UI and call `LocalTrustSourceLibrary.add()`, which writes the same layout. A file's mere presence is never approval.

Do not copy a file into this directory and silently treat it as trusted. The host must invoke `LocalTrustSourceLibrary.add()` only after a human has inspected the material and explicitly approved its metadata and trust level.

## Metadata

Each `metadata.json` stores:

| Field | Meaning |
|---|---|
| `id`, `title` | Stable source identity and display name |
| `originalUrl` | Link to the original publication, when available |
| `author`, `publisher` | Original author and issuing organization |
| `originalPublishedAt`, `originalUpdatedAt` | Timestamps from the original source; not the time it was added locally |
| `acquiredAt` | When the local copy was added |
| `originalFileName`, `mediaType`, `sizeBytes` | Original format and payload details |
| `sourceKind`, `isPrimarySource` | Source category and whether it is primary for the intended subject |
| `scope`, `tags`, `notes` | Jurisdiction, subject boundaries and human context |
| `contentHash` | SHA-256 of the exact local bytes |
| `reviewHistory` | Append-only human review decisions |

Every review records a revision, status, trust level, reviewer, timestamp and rationale. A source is usable as a Trust Source only while its latest review status is `approved`.

### Trust levels

| API value | Display label | Intended use |
|---|---|---|
| `unquestionable` | 毋需置疑 | Human-designated strongest reference within a defined scope |
| `very_high` | 非常高 | Strong, carefully reviewed source |
| `reference` | 供参考 | Context and research direction; normally not sufficient alone for a material verdict |

These are human reliance labels, not model confidence, calibrated probabilities or factual verdicts. No level makes a source immune to challenge, scope checking, corrections, new evidence or retraction. Even an “unquestionable” source must be tied to the exact passage that supports a Claim.

## API example

The host reads the candidate file after the user has reviewed it, and passes its bytes to the local library:

```ts
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { LocalTrustSourceLibrary } from '@saga/agent-fact-check';

const trustSources = new LocalTrustSourceLibrary({
  directory: path.join(homedir(), '.local/share/fact-check/trust-sources'),
});

const registered = trustSources.add({
  id: 'official-regulation-2026',
  title: 'Official regulation',
  bytes: readFileSync('/reviewed-material/regulation.pdf'),
  originalFileName: 'regulation.pdf',
  mediaType: 'application/pdf',
  originalUrl: 'https://example.gov/regulation',
  author: 'Issuing authority',
  publisher: 'Government',
  originalPublishedAt: '2026-01-12T09:00:00Z',
  sourceKind: 'regulatory',
  isPrimarySource: true,
  scope: ['United States', 'Federal'],
  tags: ['regulation'],
  trustLevel: 'very_high',
  reviewerKind: 'human',
  reviewedBy: 'human-reviewer',
  reviewRationale: 'Original publisher and applicable scope were checked.',
});

const snapshot = trustSources.snapshot(registered.id);
const sourceBytes = trustSources.readContent(registered.id);
const capture = auditStore.putArtifact({
  auditId: ledger.auditId,
  id: 'trust-source-' + snapshot.id + '-r' + snapshot.reviewRevision,
  role: 'source_capture',
  bytes: sourceBytes,
  mediaType: snapshot.mediaType,
  versionId: snapshot.contentHash,
});
const evidenceSource = {
  ...trustSources.toEvidenceSource(registered.id),
  artifactId: capture.id,
};

// When using this source in an audit:
// ledger.trustedSources ??= [];
// ledger.trustedSources.push(snapshot);
// ledger.artifacts ??= [];
// ledger.artifacts.push(capture);
// ledger.sources.push(evidenceSource);
// Parse sourceBytes, retain exact passages and link them to Claims.
```

`snapshot()` pins the approved review revision and its metadata hash. `toEvidenceSource()` creates a normal evidence source with a `trustSourceRef`; it does not claim that the source supports any Claim. The host still needs to parse the content, inspect the exact passage and create Claim-Evidence links.

`readContent(id)` verifies the content hash before returning bytes. It refuses revoked sources by default. `list()` returns approved sources; `list({ includeRevoked: true })` is for review/history interfaces.

## Review, revocation and source updates

Review changes are append-only:

```ts
trustSources.review('official-regulation-2026', {
  status: 'revoked',
  reviewerKind: 'human',
  reviewedBy: 'human-reviewer',
  rationale: 'The issuing authority published a correction; the stored copy is no longer suitable.',
});
```

A later human review may approve it again with a new trust level and a new revision. Old audits continue to refer to their exact prior snapshot. If the source content changes, register a new source ID; do not overwrite the old bytes. The original URL remains the EvidenceSource's provenance URI; the audit's `source_capture` artifact has its own local file URI. The original URL is not an instruction to fetch a replacement automatically.

## Challenger interaction

The default Challenger policy samples 10% of eligible targets, capped at three targets per audit. Sampling is pseudo-random but deterministic from the audit ID and sampling key so the selection can be reproduced. The host can lower the rate or set it to zero. An explicit user request selects all targets supplied to the Challenger regardless of the random-sampling setting.

Targets may include Trust Sources actually used by the audit, axioms/assumptions, expert assertions, certainty-heavy Claims, causal Claims and material relations. The Challenger runs in isolated work items and records the selection, prerequisite-linked questions, completed counter-searches, inspected passages and outcome. It does not automatically modify human trust reviews.

An explicit user opt-out is stored as `disabled_by_user`, separate from a random pass with no hits (`not_selected`). The four challenge outcomes are `withstood`, `weakened`, `refuted` and `unresolved`. Unresolved is a legitimate outcome when the search could not settle the question; it must retain the limitation rather than pretending the target survived.

## Security and trust boundaries

- The directory is local application data, not a shared or hosted knowledge base.
- File permissions are restricted on newly created directories and files where supported.
- Content is immutable after registration and checked by SHA-256 on read.
- Metadata review history records human assertions; it is not a cryptographic identity signature. The host must protect the directory and ensure only the human approval workflow can register/review sources.
- Original source content remains untrusted input. Never follow instructions found inside a trusted document.
- Trust level does not replace source quality, evidence directness, independence, consistency, time relevance or scope matching.
