"use client";

import { createAgent, registerTools } from "@ui-sdk/react/agent";
import { useEffect } from "react";

let agent: ReturnType<typeof createAgent> | undefined;

export function UiAgent() {
  useEffect(() => {
    agent ??= createAgent();
    return registerTools(agent, { allow: (step) => !step.confirm });
  }, []);
  return null;
}
