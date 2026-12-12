import { expect } from "vite-plus/test";

type Step = { ref: string; action: string; args?: unknown[] };
type StepResult = { ok: boolean; error?: { message: string } };
type Agent = { act(call: { steps: Step[] }): Promise<StepResult> };

/** Run agent steps as a page runs them, and expect them to succeed.
 *
 * A step that sets a value succeeds only once the control holds that value: the
 * agent waits for it and otherwise fails with "didn't take". Inside React's act
 * scope every render waits for the scope to end, so the control could never be
 * seen to change. The steps therefore run outside it, with React's own
 * scheduler rendering between them. */
export async function run(agent: Agent, ...steps: Step[]) {
  const react = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const acting = react.IS_REACT_ACT_ENVIRONMENT;
  // Off, an update outside act is ordinary rather than a warning.
  react.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    const result = await agent.act({ steps });
    expect(result.ok, result.error?.message).toBe(true);
  } finally {
    react.IS_REACT_ACT_ENVIRONMENT = acting;
  }
}
