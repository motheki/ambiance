/** Types shared with the authenticated, optional readUsage observability helper.
 * No financial policy, admission, ledger reconciliation or refresh gates. */
export type UsageSnapshot = {
  deployment: string;
  url: string;
  requestedAt: number;
  fetchedAt: number;
  payload: unknown;
  limits: unknown;
};
export class OperatorError extends Error {}
