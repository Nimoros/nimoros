import type { Instrumentation } from "next";
import { captureFailure } from "./lib/server/observability";

export const onRequestError: Instrumentation.onRequestError = async (_error, _request, context) => {
  await captureFailure("next", context.routePath);
};
