# ADR 0002: rules are data plus a TypeScript evaluator

## Decision

A rule is a row: a condition tree (`all`/`any`/`not` over field comparisons) and a list of actions. `packages/rules` evaluates it in the worker and returns *proposed changes*, never API calls. Rules are versioned (`rules.version` plus an immutable `rule_versions` snapshot) and are only proposed, so every proposal still goes through the approval queue.

## Why

- No extra service to run, secure and upgrade for a feature that is a few hundred lines of comparison logic.
- A rule change is reviewable in the same pull request as the code that executes it, and the condition is visible in the database.
- The evaluator is pure, so it is the easiest part of the system to test exhaustively, which is what we need for something that proposes spending changes.

## When this decision flips

- More than a few hundred rules per account, or rules whose evaluation cost matters.
- Non-developers need to author and publish rules themselves with a visual editor and a publish workflow.
- Rules need joins across sources the worker does not already load.

At that point GoRules ZEN (or an equivalent decision-table engine) earns its place, and the evaluator interface in `packages/rules` is the seam to replace.
