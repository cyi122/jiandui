// 群聊任务看板：不新增后端数据，从本轮（最后一条用户消息之后）
// 的成员消息推导每位成员一张任务卡——谁在做、什么状态、回执在哪条。
// 同一成员多条（指挥官计划/汇总、重试）只保留最新一条代表当前状态。

export interface TaskBoardMessageLike {
  id: string;
  role: string;
  sender: { providerId: string; uuid: string } | null;
  status: string;
  stageLabel?: string | null;
}

export type TaskBoardBucket = "attention" | "running" | "done";

export interface TaskBoardCard<M extends TaskBoardMessageLike = TaskBoardMessageLike> {
  /** providerId::uuid */
  key: string;
  sender: { providerId: string; uuid: string };
  /** 代表当前状态的最新一条消息 */
  message: M;
  /** 本轮该成员消息条数（含计划/汇总/重试） */
  messageCount: number;
  bucket: TaskBoardBucket;
}

export interface TaskBoardSummary<M extends TaskBoardMessageLike = TaskBoardMessageLike> {
  cards: TaskBoardCard<M>[];
  running: number;
  done: number;
  attention: number;
  /** 本轮用户指令消息 id；还没有用户消息时为 null */
  roundUserMsgId: string | null;
}

export function taskBoardBucket(status: string): TaskBoardBucket {
  if (status === "queued" || status === "sending" || status === "streaming") return "running";
  if (status === "error" || status === "waiting_approval" || status === "needs_auth") {
    return "attention";
  }
  return "done";
}

const BUCKET_ORDER: Record<TaskBoardBucket, number> = { attention: 0, running: 1, done: 2 };

/**
 * 推导本轮任务卡。memberOrder 给成员先后（同状态内按此排）；
 * 不在成员表里的发送者排在后面。待处理 > 进行中 > 已完成，
 * 让失败/卡住的卡永远在最前面一眼可见。
 */
export function deriveGroupTaskBoard<M extends TaskBoardMessageLike>(
  messages: readonly M[],
  memberOrder: readonly { providerId: string; uuid: string }[]
): TaskBoardSummary<M> {
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }
  const round = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1) : [];
  const byKey = new Map<string, TaskBoardCard<M>>();
  for (const msg of round) {
    if (msg.role === "user" || !msg.sender) continue;
    // 已撤下的阶段结论存量气泡不渲染，也不进看板。
    if (msg.stageLabel === "阶段结论") continue;
    const key = `${msg.sender.providerId}::${msg.sender.uuid}`;
    const prev = byKey.get(key);
    byKey.set(key, {
      key,
      sender: msg.sender,
      message: msg,
      messageCount: (prev?.messageCount ?? 0) + 1,
      bucket: taskBoardBucket(msg.status),
    });
  }
  const orderOf = new Map(memberOrder.map((m, i) => [`${m.providerId}::${m.uuid}`, i]));
  const cards = Array.from(byKey.values()).sort((a, b) => {
    const byBucket = BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket];
    if (byBucket !== 0) return byBucket;
    return (orderOf.get(a.key) ?? Number.MAX_SAFE_INTEGER) -
      (orderOf.get(b.key) ?? Number.MAX_SAFE_INTEGER);
  });
  return {
    cards,
    running: cards.filter((c) => c.bucket === "running").length,
    done: cards.filter((c) => c.bucket === "done").length,
    attention: cards.filter((c) => c.bucket === "attention").length,
    roundUserMsgId: lastUserIdx >= 0 ? messages[lastUserIdx].id : null,
  };
}

/** 看板缩放档位（卡片字号/间距整体缩放），两端共用并落盘。 */
export const TASK_BOARD_SCALES = [0.85, 1, 1.15, 1.3] as const;

export function normalizeTaskBoardScale(raw: unknown): number {
  const n = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(n)) return 1;
  let best: number = TASK_BOARD_SCALES[0];
  for (const s of TASK_BOARD_SCALES) {
    if (Math.abs(s - n) < Math.abs(best - n)) best = s;
  }
  return best;
}

export function stepTaskBoardScale(current: number, dir: 1 | -1): number {
  const idx = TASK_BOARD_SCALES.indexOf(
    normalizeTaskBoardScale(current) as (typeof TASK_BOARD_SCALES)[number]
  );
  const next = Math.min(TASK_BOARD_SCALES.length - 1, Math.max(0, idx + dir));
  return TASK_BOARD_SCALES[next];
}
