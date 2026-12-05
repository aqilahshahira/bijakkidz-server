// A tiny in-memory stand-in for the Supabase client, used to run the real services end to end in tests.
import crypto from "node:crypto";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export function createFakeSupabase(initial: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = { profiles: [], quizzes: [], attempts: [], quiz_sessions: [], ...initial };
  const defaults: Record<string, () => Row> = {
    quiz_sessions: () => ({ id: crypto.randomUUID(), answers: [], correct: 0, status: "active", version: 0, created_at: new Date().toISOString(), finished_at: null }),
    attempts: () => ({ id: crypto.randomUUID(), taken_at: new Date().toISOString() }),
  };
  class Query {
    private filters: [string, unknown][] = [];
    private op = "select";
    private payload: Row = {};
    constructor(private table: string) {}
    select() { return this; }
    insert(row: Row) { this.op = "insert"; this.payload = row; return this; }
    update(patch: Row) { this.op = "update"; this.payload = patch; return this; }
    delete() { this.op = "delete"; return this; }
    eq(col: string, value: unknown) { this.filters.push([col, value]); return this; }
    in(col: string, values: unknown[]) { this.filters.push([col, { __in: values }]); return this; }
    order() { return this; }
    private run(): { data: Row[]; error: null } {
      const rows = tables[this.table];
      const hit = rows.filter((r) => this.filters.every(([c, v]) => (v && typeof v === "object" && "__in" in v ? (v as { __in: unknown[] }).__in.includes(r[c]) : r[c] === v)));
      if (this.op === "insert") {
        const row = { ...(defaults[this.table]?.() ?? {}), ...this.payload };
        rows.push(row);
        return { data: [row], error: null };
      }
      if (this.op === "update") {
        hit.forEach((r) => Object.assign(r, structuredClone(this.payload)));
        return { data: hit, error: null };
      }
      if (this.op === "delete") {
        tables[this.table] = rows.filter((r) => !hit.includes(r));
        return { data: hit, error: null };
      }
      return { data: hit, error: null };
    }
    single() { const r = this.run(); return Promise.resolve({ data: r.data[0] ?? null, error: null }); }
    maybeSingle() { return this.single(); }
    then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) { return Promise.resolve(this.run()).then(resolve, reject); }
  }
  // Same rules as bijakkidz_apply_game_delta in schema.sql (that function is tested against real SQL in schema.postgres.ts).
  function applyGameDelta(a: { p_user_id: string; p_hearts_lost: number; p_coins: number; p_xp: number }) {
    const p = tables.profiles.find((x) => x.id === a.p_user_id);
    if (!p) return { data: null, error: { message: "USER_NOT_FOUND" } };
    let h = p.hearts as number;
    let t = new Date(p.hearts_updated_at).getTime();
    if (h < 5) {
      const regen = Math.floor((Date.now() - t) / 900000);
      if (regen > 0) { h = Math.min(5, h + regen); t += regen * 900000; }
    }
    if (a.p_hearts_lost > 0) { if (h >= 5) t = Date.now(); h = Math.max(0, h - a.p_hearts_lost); }
    if (h >= 5) t = Date.now();
    Object.assign(p, { hearts: h, hearts_updated_at: new Date(t).toISOString(), coins: p.coins + a.p_coins, xp: p.xp + a.p_xp });
    return { data: [p], error: null };
  }
  return {
    tables,
    client: {
      from: (table: string) => new Query(table),
      rpc: async (name: string, args: never) => (name === "bijakkidz_apply_game_delta" ? applyGameDelta(args) : { data: null, error: { message: "unknown rpc" } }),
    },
  };
}
