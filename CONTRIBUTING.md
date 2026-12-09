# Contributing

## Branching

- `main` is always deployable. Nobody commits to it directly.
- Work on a short-lived branch named for the change: `feature/seller-ratings`, `fix/callback-duplicate`, `docs/deployment-guide`.
- Open a pull request into `main`. At least one teammate reviews it before it is merged. Anything touching money, the ledger, sign-in or migrations needs a second pair of eyes and a test that fails without the change.
- Squash or rebase small branches so `main` reads as a clear story.

## Commits

Write the subject line as what the change does, in the present tense, under 72 characters:

```
Reject payments for a different amount than was asked
Add refund record and admin payout screen
Fix refresh token reuse not revoking the session family
```

Use the body to say why when it is not obvious.

## Definition of done

1. The change works end to end, including the unhappy paths.
2. Tests cover it. A bug fix includes a test that failed before.
3. `npm run format:check`, `npm run typecheck` and `npm test` pass. CI runs the same.
4. Documentation is updated in the same pull request ([docs/development.md](docs/development.md) lists what to touch).
5. A reviewer has read it and the conversation on the pull request is resolved.

## Reviewing

Read the tests first, then the change. Ask what happens when it is called twice, called late, or called by the wrong person. Check that money is never a floating-point number and that status changes go through the move methods.

## Setting up

See the [README](README.md) and [docs/development.md](docs/development.md).
