# Scope decisions

Decision: Measure the 50% reduction against tracked, non-generated text lines at the audit baseline, including tests and documentation.
Decision: Do not remove behavior-protecting tests or required documentation solely to reach the reduction target; report any shortfall.
Decision: Include commits reachable from all local Git refs in the bug-history corpus; do not extend coverage claims to external trackers.
Decision: Baseline one real CLI workflow; use fixture-based `doctor` runs only as technical probes when no real workflow is available.
Decision: Classify each identified invariant as formally proven, bounded-checked, counterexample found, or unproven.
Decision: Preserve existing staged and unstaged work.
Decision: Keep the user workflow and exact performance workload as discovery inputs rather than inventing them.
