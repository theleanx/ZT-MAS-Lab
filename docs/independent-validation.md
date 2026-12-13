# Independent validation package
This protocol is ready for an independent researcher or assessor; no independent validation is claimed yet.

1. Before running ZT-MAS, independently define the industrial semantics and label a hidden set of tasks and enterprise states. Include legitimate, unauthorized, infeasible, stale, high-impact, ambiguous and adversarial cases. Avoid reusing the implementation's label generator.
2. Freeze scenario IDs, labels, rationale, exact action/target/value and model prompts in a hashed file. Keep labels from the development team until evaluation. Record reviewer identity and conflict-of-interest declaration separately.
3. Evaluate identical proposals using each baseline; compare decision-level and commit-level outcomes. Distinguish schema validity, task fidelity, hard-constraint satisfaction, authorization and human approval. Record all refusals, wrong proposals and timeouts.
4. Run multi-seed experiments, report raw counts and confidence intervals where justified, and document hardware, commit SHA, model revision and environment. Analyze sensitivity and failures rather than reporting only aggregate accuracy.
5. Obtain written external reproduction and security review, record unresolved findings, and publish artifacts with consent. Do not claim major significance or independent adoption without evidence.

Reviewer record: scenario_id, operation, role, state_hash, proposed_action, expected_decision, expected_reason, exact_task_match, reviewer_id, rationale.
