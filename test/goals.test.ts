// Uses the plugin through the `tl` command, with a real database. It needs a build, because that's what's installed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "treeline-goals-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const env = { ...process.env, TREELINE_DIR: dir, TL_KEYCHAIN_SERVICE: "treeline-goals-test", TREELINE_DISABLE_UPDATE_CHECKS: "1" };
const tl = (...args: string[]) => execFileSync(process.env.TL_BINARY ?? "tl", args, { env, encoding: "utf8", stdio: "pipe" });
type Row = Record<string, any>;
const rows = (text: string): Row[] => {
  const { columns, rows } = JSON.parse(text);
  return rows.map((row: unknown[]) => Object.fromEntries(columns.map((c: string, i: number) => [c, row[i]])));
};
const write = (sql: string) => void tl("query", "--allow-writes", sql);
const progress = () => rows(tl("goals", "progress", "--json"));
const options = (given: Row) =>
  Object.entries(given).flatMap(([key, value]) => {
    const option = `--${key.replaceAll("_", "-")}`;
    if (key === "accounts") return [option, JSON.stringify(value)];
    return Array.isArray(value) ? value.flatMap((v) => [option, v]) : [option, String(value)];
  });
const save = (name: string, given: Row = {}) => rows(tl("goals", "save", "--name", name, ...options(given), "--json"));
const refused = (run: () => unknown, reason: string) =>
  assert.throws(run, (e: { stderr: string }) => e.stderr.includes(reason) || assert.fail(`${reason} isn't in ${e.stderr}`));
const day = (from: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + from, 12).toISOString().slice(0, 10);
};

tl("plugin", "install", fileURLToPath(new URL("..", import.meta.url)));
progress();

beforeEach(() => {
  for (const t of ["plugin_goals.goals", "sys_balance_snapshots", "sys_accounts"]) write(`DELETE FROM ${t}`);
});

function account(id: string, name: string, balance: number, before = balance) {
  write(`INSERT INTO sys_accounts (account_id, name, classification, currency, is_manual, created_at, updated_at) VALUES ('${id}', '${name}', 'asset', 'USD', true, now()::TIMESTAMP, now()::TIMESTAMP)`);
  write(`INSERT INTO sys_balance_snapshots (snapshot_id, account_id, balance, snapshot_time, created_at, updated_at) VALUES
    ('${id}-1', '${id}', ${before}, now()::TIMESTAMP - INTERVAL 100 DAY, now()::TIMESTAMP, now()::TIMESTAMP), ('${id}-2', '${id}', ${balance}, now()::TIMESTAMP, now()::TIMESTAMP, now()::TIMESTAMP)`);
}

test("only what's given changes, and saving again changes nothing", () => {
  const [trip] = save("Japan trip", { target: 6000, saved: 1800, by: day(60) });
  assert.deepEqual([trip.saved, trip.target, trip.remaining, trip.percent, trip.needed_a_month, trip.accounts], [1800, 6000, 4200, 30, 2100, null]);
  for (const _ of [1, 2]) {
    const all = save("japan TRIP", { saved: 3000 });
    assert.deepEqual(all.map((g) => [g.name, g.saved, g.target, g.days_left]), [["Japan trip", 3000, 6000, 60]]);
  }
  assert.equal(save("Japan trip", { remove: ["by"] })[0].target_date, null);
  assert.equal(save("Japan trip", { completed: true })[0].completed, true);
  assert.equal(save("Japan trip", { completed: false, new_name: "Japan" })[0].name, "Japan");
  tl("goals", "delete", "--name", "japan");
  assert.deepEqual(progress(), []);
});

test("accounts by their names", () => {
  account("a", "Savings", 10_000, 5000);
  account("b", "Checking", 3000);
  const [all] = save("House", { target: 50_000, accounts: [{ account: "savings" }] });
  assert.deepEqual([all.saved, all.accounts, all.reached_on], [10_000, ["Savings: 100.0%"], day(800)]);
  const [some] = save("House", { accounts: [{ account: "Savings", percent: 50 }, { account: "Checking", amount: 1000 }] });
  assert.deepEqual([some.saved, some.accounts], [6000, ["Checking: up to 1000.0", "Savings: 50.0%"]]);
  // The page writes the same.
  const [[stored]] = JSON.parse(tl("query", "SELECT allocations FROM plugin_goals.goals", "--json")).rows;
  assert.deepEqual(JSON.parse(stored), [{ account_id: "a", allocation_type: "percentage", allocation_value: 50 }, { account_id: "b", allocation_type: "fixed", allocation_value: 1000 }]);
  const [byHand] = save("House", { remove: ["accounts"], saved: 700 });
  assert.deepEqual([byHand.saved, byHand.accounts], [700, null]);
});

test("mistakes change nothing", () => {
  account("a", "Savings", 10_000);
  save("Trip", { target: 100 });
  write("INSERT INTO plugin_goals.goals (id, name, target_amount) VALUES ('x', 'Twin', 1), ('y', 'twin', 2)");
  const before = progress();
  const cases: [() => unknown, string][] = [
    [() => save("New"), "New is new, so it needs a target"], [() => save("New", { target: 0 }), "has to be at least 0.01"],
    [() => save("Trip", { by: "next year" }), "has to be a date"], [() => save("twin", { target: 5 }), "several goals called twin"],
    [() => save("Trip", { accounts: [{ account: "Saving" }] }), "no account called Saving. There are Savings"],
    [() => save("Trip", { accounts: [{ account: "Savings", percent: 50, amount: 5 }] }), "percent or amount, not both"],
    [() => save("Trip", { accounts: [{ account: "Savings", percent: 500 }] }), "can't be more than 100"],
    [() => save("Trip", { remove: ["date"] }), "no date to remove"], [() => tl("goals", "delete", "--name", "Trips"), "no goal called Trips"],
    [() => tl("goals", "delete", "--name", "twin"), "several goals called twin"],
  ];
  for (const [run, reason] of cases) refused(run, reason);
  assert.deepEqual(progress(), before);
  assert.deepEqual(save("y", { target: 3 }).find((g) => g.id === "y")!.target, 3);
});
