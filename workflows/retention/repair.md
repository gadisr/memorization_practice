$goal

Read workflows/retention/README.md and the named sections of docs/retention-habits-plan.md. Inspect the last verify output and evidence. Reproduce the specific failure with the relevant narrow command. Correct its cause in this checkout, preserve earlier changes and run the narrow regression. The next stage rechecks all gates for this item. Report the cause, files changed and tests run. If the environment is missing a dependency or the failure is outside the authorized scope, report failure with a clear explanation.

Do not alter the plan, workflow, verification scripts or budgets. Never hide a failure with a skip, narrower discovery, changed threshold, mock of the subject under test or weaker assertion. Do not commit, push, deploy, send email, start production jobs or use live services or data.
