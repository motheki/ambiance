import { EventEmitter } from "node:events";
import { mock } from "bun:test";
import type { PoolConfig } from "pg";
export const pools: FakePool[] = [];
export const result = () => ({ rows: [{ value: 1 }] });
export function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
export class FakeClient extends EventEmitter {
  query = mock(async (text: string, values?: unknown[]) =>
    this.pool.execute(this, text, values),
  );
  release = mock((destroy?: boolean) => this.pool.release(this, destroy));
  constructor(readonly pool: FakePool) {
    super();
  }
}
/** Models exclusive checkouts, a bounded queue, and retirement, without sockets. */
export class FakePool extends EventEmitter {
  clients: FakeClient[] = [];
  idle: FakeClient[] = [];
  checkedOut = new Set<FakeClient>();
  pending: ((client: FakeClient) => void)[] = [];
  peak = 0;
  execute: (
    client: FakeClient,
    text: string,
    values?: unknown[],
  ) => Promise<ReturnType<typeof result>> = async () => result();
  connect = mock(async (): Promise<FakeClient> => {
    if (!this.idle.length && this.clients.length >= (this.options.max ?? 3)) {
      return new Promise((resolve) => {
        this.pending.push(resolve);
      });
    }
    return this.checkout();
  });
  end = mock(async () => {});
  constructor(readonly options: PoolConfig) {
    super();
    pools.push(this);
  }
  checkout() {
    const client = this.idle.pop() ?? new FakeClient(this);
    if (!this.clients.includes(client)) this.clients.push(client);
    this.checkedOut.add(client);
    this.peak = Math.max(this.peak, this.checkedOut.size);
    return client;
  }
  release(client: FakeClient, destroy?: boolean) {
    if (!this.checkedOut.delete(client))
      throw new Error("Client released twice");
    if (destroy)
      this.clients = this.clients.filter((value) => value !== client);
    else this.idle.push(client);
    const next = this.pending.shift();
    if (next) next(this.checkout());
  }
}
