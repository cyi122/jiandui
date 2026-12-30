// @ts-ignore - @types/node not installed; test runs via tsc emit + node
import assert from "node:assert/strict";
import { accountIsolationStatus, pickAutoIsolationNode, planIsolationAssignments } from "./proxy-isolation";
import type { AccountRecord, ProxyPool } from "./types";

const pool = {
  id: "pool1", name: "隔离池",
  proxies: ["socks5://127.0.0.1:1001", "socks5://127.0.0.1:1002"],
  timezone: null,
  subscriptionNodes: [{ id: "sub-a", name: "东京 A", protocol: "vless", server: "example.com", port: 443, outbound: {}, enabled: true }],
} as ProxyPool;
const acc = (uuid: string, alias: string, extra: Partial<AccountRecord> = {}) =>
  ({ providerId: "muse", uuid, alias, proxyUrl: null, proxyPoolId: null, proxyPoolNodeId: null, ...extra }) as AccountRecord;

// Distinct nodes + shortage reported, never silently shared.
{
  const accounts = [acc("u0", "账号0"), acc("u1", "账号1"), acc("u2", "账号2"), acc("u3", "账号3")];
  const plan = planIsolationAssignments(accounts, pool, accounts.map((a) => ({ providerId: a.providerId, uuid: a.uuid })));
  assert.equal(plan.nodeCount, 3);
  assert.equal(plan.assignments.length, 3);
  assert.equal(new Set(plan.assignments.map((a) => a.nodeId)).size, 3);
  assert.equal(plan.shortage, 1);
  assert.deepEqual(plan.unassigned.map((u) => u.alias), ["账号3"]);
}
// Keep pin, fix duplicate, never steal an outsider's node.
{
  const accounts = [
    acc("ua", "甲", { proxyPoolId: "pool1", proxyPoolNodeId: "sub-a" }),
    acc("ub", "乙", { proxyPoolId: "pool1", proxyPoolNodeId: "sub-a" }),
    acc("uc", "丙", { proxyPoolId: "pool1", proxyPoolNodeId: "manual:socks5://127.0.0.1:1001" }),
  ];
  const plan = planIsolationAssignments(accounts, pool, [
    { providerId: "muse", uuid: "ua" }, { providerId: "muse", uuid: "ub" },
  ]);
  assert.equal(plan.duplicatePinsFixed, 1);
  assert.equal(plan.assignments[0].nodeId, "sub-a");
  assert.equal(plan.assignments[0].keptExistingPin, true);
  assert.equal(plan.assignments[1].nodeId, "manual:socks5://127.0.0.1:1002");
}
// Status + auto pick.
{
  const accounts = [
    acc("ua", "甲", { proxyPoolId: "pool1", proxyPoolNodeId: "sub-a" }),
    acc("ub", "乙", { proxyPoolId: "pool1", proxyPoolNodeId: "sub-a" }),
    acc("uc", "丙"),
    acc("ud", "丁", { proxyPoolId: "pool1" }),
  ];
  assert.equal(accountIsolationStatus(accounts[0], accounts, [pool]).kind, "shared");
  assert.equal(accountIsolationStatus(accounts[2], accounts, [pool]).kind, "direct");
  assert.equal(accountIsolationStatus(accounts[3], accounts, [pool]).kind, "unpinned");
  assert.equal(pickAutoIsolationNode(accounts, [pool])?.nodeId, "manual:socks5://127.0.0.1:1001");
  assert.equal(pickAutoIsolationNode([], []), null);
}
console.log("proxy-isolation tests passed");
