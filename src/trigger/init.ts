// Global Trigger.dev lifecycle hook: any task that fails after all retries is reported to Sentry
// (scrubbed), tagged area=trigger with the task id. No customer data is attached.
import { tasks } from "@trigger.dev/sdk";
import { captureServerError } from "../integrations/sentry/server";

tasks.onFailure(async ({ ctx, error }) => {
  await captureServerError(error, "trigger", { task: ctx.task.id, attempt: ctx.attempt.number, runId: ctx.run.id });
});
