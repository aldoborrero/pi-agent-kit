---
description: Systematic debugging - investigate bugs and test failures with root cause analysis
---
Use `subagent` with `chain` and `async: false` when `chain` is available. Otherwise make sequential `subagent` calls with `async: false`, substituting each actual result for `{previous}`:

1. First, use the "explore" agent to find all code relevant to: $@
2. Then, use the "debug" agent to systematically debug the issue using the context from the previous step (use {previous} placeholder)

Stop on failure and report which step failed.
