# ZT-MAS Lab — research release 0.2

Zero-Trust Manufacturing and Supply Chain Agentic Systems. Production-oriented **research sandbox**, not approved for real industrial control. No live ERP write credentials.

## Start
Node.js 22.13+; no npm dependencies. Copy .env.example to .env, fill three distinct random secrets (generate with node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"). Then:

    node --env-file=.env src/server.mjs

Open http://127.0.0.1:8080. Operator key submits/commits, separate approver key approves held requests. Browser credentials are memory-only. Keep signing key and database persistent. Default bind is loopback. Do not expose to internet.

    npm test
    npm run benchmark

Optional LLM mode: set a trusted OpenAI-compatible chat completions URL, model and key. Only synthetic lab data is intended. Deterministic mode does not require a model. Recorded synthetic live-model experiments are described in the research evidence; broader model evaluation remains open.

## Candidate contribution
Strict industrial action contracts; independent cybersecurity and operation-specific constraint evaluation; five-dimensional risk with provisional weights 0.30/0.20/0.20/0.20/0.10; explicit high-impact rules; state-bound approval; commit-time checks; integrity-protected audit. Model output is a proposal, not authority. See docs/architecture.md.

Ten operations: reschedule, purchase, BOM, lead time, quality release, supplier, cancel, transfer, forecast, shipment. The linked synthetic catalog contains 500 materials; the transactional workbench uses fixed laboratory resources.

## Research integrity
The benchmark is specification-derived and the baseline policies are simplified abstractions. Results demonstrate specification conformance and bounded prototype behavior, not independently validated cybersecurity efficacy or industrial impact. Independent holdout validation, broader model evaluation and external review remain open.

Design references: NIST SP 800-207 https://doi.org/10.6028/NIST.SP.800-207 and NIST SP 800-82r3 https://doi.org/10.6028/NIST.SP.800-82r3.

## Scenario workbench

Load seven predefined synthetic states from the Enterprise Simulator panel. Loading a scenario increments the state revision and invalidates pending permits; previous audit records remain. The mock-model integration test exercises a rejected first proposal, a revised allowed proposal, and automatic guarded execution. It does not measure actual model reasoning. The audit chain detects altered retained entries, but cannot prove completeness after truncation or rollback without external anchoring. Operator and approver keys are shared lab principals, not enterprise user identities. The entire state is one versioned resource; this conservative strategy can cause legitimate requests to become stale. Use isolated synthetic data only.

## Expanded release verification
See [release verification protocol](docs/release-verification.md) for tenant JWT gateway, signed subject assertions, ERP read-only integration, backup/restore, external checkpoint handoff, catalog experiments, browser and real-model evaluation. Existing v0.1 pending permits should be discarded before using this version; use a new sandbox database for reproducibility. Never expose backend ports or credentials. See GitHub Actions for measured results; external IdP/SAP, independent reviews and production qualification still require authorized external systems and reviewers.
