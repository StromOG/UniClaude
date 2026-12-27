## Summary

<!-- Describe what this change does and why. Link any related issue. -->

## Type of Change

- [ ] Bug fix
- [ ] New feature / ecosystem enhancement
- [ ] Provider or harness integration
- [ ] Admin Web UI improvement
- [ ] Documentation / CI / packaging

## Verification Checklist

- [ ] No `# type: ignore`, `# ty: ignore`, `# pyrefly: ignore`, or `from __future__ import annotations` added
- [ ] `ruff format --check` and `ruff check` pass
- [ ] `pyrefly check` passes with `0 diagnostics`
- [ ] Targeted `pytest` tests pass (and `e2e/` Playwright suite passes for UI changes)
- [ ] Contract boundaries verified (`tests/contracts/test_import_boundaries.py`)
- [ ] No raw API keys, tokens, or secrets added or logged
- [ ] Documentation updated (`README.md` / `docs/*.md`) if CLI flags, commands, or config keys changed
