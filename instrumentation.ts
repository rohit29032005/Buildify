import type { Instrumentation } from "next";
import { recordEvent, routeComponent } from "./lib/telemetry";

export function register() { recordEvent("server_started", { component: "server" }); }
export const onRequestError: Instrumentation.onRequestError = (_error, request, context) => {
  recordEvent("request_error", { component: routeComponent(context.routePath), method: request.method });
};
