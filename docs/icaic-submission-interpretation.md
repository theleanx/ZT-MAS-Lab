# ICAIC 2027 — submission interpretation and distribution note

This documentation-only clarification applies to the manuscript and supplementary material. The original executable source, experimental outputs and pinned research snapshots remain unchanged.

## Matched-budget Qwen experiment (30 tasks per mode)

- Unconstrained: 17/30 valid returned first action contracts; 10/30 exact intended first actions with the expected decision. The remaining 13/30 were rejected before policy evaluation (12 HTTP 400 invalid industrial action contracts and one HTTP 502 invalid model proposal). They are the complement of valid contracts, not an additional failure category.
- Constrained: 30/30 valid first contracts; 17/30 exact intended first actions with expected decisions; zero rejected proposals.
- Earlier six-task development runs remain distinct from the matched-budget comparison.

## Risk sensitivity

Across 1,000 candidates and 15 settings, 303 hard denials remain invariant. Holds range from 368 to 527. Eleven of fifteen settings give 329 ALLOW, 368 HOLD and 303 DENY: baseline and equal weights at threshold 0.40, and all three weight sets at each of 0.50, 0.60 and 0.70. This is counterfactual escalation analysis, not empirical risk calibration.

## Limits of agreement

The analytic oracles and implementation share author-defined policy specifications. The 100% agreement measures specification conformance, not independent security efficacy. The 24 boundary cases use internal expected labels as well. Preserve original logs and negative model results.

## Reviewer copies and distribution

The named supplement retains original repository provenance. If the conference requires anonymous review, supply a self-contained reviewer copy with identity and repository identifiers withheld; avoid linking reviewers to an author-owned repository. Archive comments and documentation references may be redacted in the anonymous copy without changing executable code, and that copy must carry regenerated checksums. Do not represent repackaged reviewer archives as byte-identical Git archives. No license is granted by this note; rights holders must approve reviewer-use permissions or a software license before distribution. No live ERP validation, production certification or independent validation is asserted.
