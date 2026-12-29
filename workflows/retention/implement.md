$goal

Read docs/retention-habits-plan.md and workflows/retention/README.md first. The goal begins with the item ID. Follow the named sections and the shared engineering boundaries. Inspect the checkout and earlier items before editing. Work only on this item. Preserve the cumulative uncommitted work. Avoid unrelated refactors. If the requirement is already met, prove it with tests. Update page markup, generated asset inputs and typed API contracts consistently. Use additive migrations when necessary.

Write failing regression coverage first. Follow the exact test paths in the README. Add new TypeScript tests to npm test and use the existing assertion style. All new backend tests must exercise real behavior. PostgreSQL-only cases may use TEST_DATABASE_URL with explicit skipif when absent. The final gate provides a disposable database. Mock Firebase, analytics and email, and avoid network dependencies. Review your own diff against the item and run targeted checks. Never weaken assertions or modify the campaign to obtain a pass.

Do not commit, push, deploy, install jobs, touch production, send mail, inspect real credentials or use live user data. Do not edit the reference plan. Keep defaults safe for existing clients. Report changed paths, verification performed and remaining risks. Report failure on missing prerequisites or unresolved scope. The tool gate runs separately.
