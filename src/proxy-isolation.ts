import type { AccountRecord, ProxyPool } from "./types";

export interface IsolationNode { id: string; name: string }
export interface IsolationAssignment {
  providerId: string; uuid: string; alias: string;
  nodeId: string; nodeName: string; keptExistingPin: boolean;
}
export interface IsolationPlan {
  assignments: IsolationAssignment[];
  unassigned: Array<{ providerId: string; uuid: string; alias: string }>;
  shortage: number;
  nodeCount: number;
  duplicatePinsFixed: number;
}
export type IsolationStatus =
  | { kind: "isolated"; label: string }
  | { kind: "shared"; label: string; sharedWith: string[] }
  | { kind: "unpinned"; label: string }
  | { kind: "direct"; label: string };

export function poolIsolationNodes(pool: ProxyPool): IsolationNode[] {
  const seen = new Set<string>(); const out: IsolationNode[] = [];
  for (const raw of pool.proxies ?? []) {
    const proxy = raw.trim(); if (!proxy) continue;
    const id = `manual:${proxy}`;
    if (!seen.has(id)) { seen.add(id); out.push({ id, name: proxy }); }
  }
  for (const n of pool.subscriptionNodes ?? []) {
    if (!n.enabled || seen.has(n.id)) continue;
    seen.add(n.id); out.push({ id: n.id, name: n.name });
  }
  return out;
}

/** Greedy plan: keep a valid existing pin in this pool (first owner wins a
 * duplicate), then hand remaining accounts the first unoccupied nodes.
 * Accounts outside `targets` that already pin a node in this pool keep
 * occupying it, so a partial run never steals their exit. */
export function planIsolationAssignments(
  allAccounts: AccountRecord[], pool: ProxyPool,
  targets: Array<{ providerId: string; uuid: string }>,
): IsolationPlan {
  const nodes = poolIsolationNodes(pool);
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const targetKeys = new Set(targets.map((t) => `${t.providerId}:${t.uuid}`));
  const occupied = new Map<string, string>(); // nodeId -> account key
  for (const a of allAccounts) {
    const key = `${a.providerId}:${a.uuid}`;
    if (targetKeys.has(key)) continue;
    if (a.proxyPoolId === pool.id && a.proxyPoolNodeId && nodeById.has(a.proxyPoolNodeId)) {
      occupied.set(a.proxyPoolNodeId, key);
    }
  }
  const targetAccounts = targets
    .map((t) => allAccounts.find((a) => a.providerId === t.providerId && a.uuid === t.uuid))
    .filter((a): a is AccountRecord => Boolean(a));
  const assignments: IsolationAssignment[] = [];
  const pending: AccountRecord[] = [];
  let duplicatePinsFixed = 0;
  for (const a of targetAccounts) {
    const pin = a.proxyPoolId === pool.id ? a.proxyPoolNodeId ?? "" : "";
    if (pin && nodeById.has(pin) && !occupied.has(pin)) {
      occupied.set(pin, `${a.providerId}:${a.uuid}`);
      assignments.push({ providerId: a.providerId, uuid: a.uuid, alias: a.alias, nodeId: pin, nodeName: nodeById.get(pin)!.name, keptExistingPin: true });
    } else {
      if (pin && nodeById.has(pin) && occupied.has(pin)) duplicatePinsFixed += 1;
      pending.push(a);
    }
  }
  const free = nodes.filter((n) => !occupied.has(n.id));
  const unassigned: IsolationPlan["unassigned"] = [];
  pending.forEach((a, i) => {
    const node = free[i];
    if (node) assignments.push({ providerId: a.providerId, uuid: a.uuid, alias: a.alias, nodeId: node.id, nodeName: node.name, keptExistingPin: false });
    else unassigned.push({ providerId: a.providerId, uuid: a.uuid, alias: a.alias });
  });
  // Keep caller's account order in the preview.
  const order = new Map(targets.map((t, i) => [`${t.providerId}:${t.uuid}`, i]));
  assignments.sort((x, y) => (order.get(`${x.providerId}:${x.uuid}`) ?? 0) - (order.get(`${y.providerId}:${y.uuid}`) ?? 0));
  return { assignments, unassigned, shortage: unassigned.length, nodeCount: nodes.length, duplicatePinsFixed };
}

export function accountIsolationStatus(
  account: AccountRecord, allAccounts: AccountRecord[], pools: ProxyPool[],
): IsolationStatus {
  if (account.proxyPoolId) {
    const pool = pools.find((p) => p.id === account.proxyPoolId);
    if (!account.proxyPoolNodeId) return { kind: "unpinned", label: "池内自动（可能撞出口）" };
    const nodeName = pool ? poolIsolationNodes(pool).find((n) => n.id === account.proxyPoolNodeId)?.name : undefined;
    const sharedWith = allAccounts
      .filter((a) => a.uuid !== account.uuid && a.proxyPoolId === account.proxyPoolId && a.proxyPoolNodeId === account.proxyPoolNodeId)
      .map((a) => a.alias);
    if (sharedWith.length) return { kind: "shared", label: `与 ${sharedWith.join("、")} 共用出口`, sharedWith };
    return { kind: "isolated", label: nodeName ? `已隔离 · ${nodeName}` : "已隔离" };
  }
  if (account.proxyUrl) {
    const sharedWith = allAccounts
      .filter((a) => a.uuid !== account.uuid && !a.proxyPoolId && a.proxyUrl === account.proxyUrl)
      .map((a) => a.alias);
    if (sharedWith.length) return { kind: "shared", label: `与 ${sharedWith.join("、")} 共用出口`, sharedWith };
    return { kind: "isolated", label: "已隔离 · 独立代理" };
  }
  return { kind: "direct", label: "直连（未隔离）" };
}

/** First pool with a node nobody pins; null when no pool / all occupied. */
export function pickAutoIsolationNode(
  allAccounts: AccountRecord[], pools: ProxyPool[],
): { poolId: string; poolName: string; nodeId: string; nodeName: string } | null {
  for (const pool of pools) {
    const occupied = new Set(allAccounts.filter((a) => a.proxyPoolId === pool.id && a.proxyPoolNodeId).map((a) => a.proxyPoolNodeId as string));
    const node = poolIsolationNodes(pool).find((n) => !occupied.has(n.id));
    if (node) return { poolId: pool.id, poolName: pool.name, nodeId: node.id, nodeName: node.name };
  }
  return null;
}
