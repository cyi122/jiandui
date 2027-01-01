// 「谁需要你」置顶排序（借鉴 Alma 的 Needs input / Working / Done 分组）：
// 消息列表不再纯手动顺序——等用户出手的会话自动排最前，其次正在回复的，
// 其余保持手动顺序（置顶/拖动排定）不变。不占群聊顶部、不加看板，
// 只改列表顺序，行上带一个红色原因标签说明为什么在最前。
//
// 判定只看最后一轮（最后一条用户消息之后）的成员状态：上一轮的失败/待授权
// 在用户发了新消息后不再置顶，避免旧状态把会话永久钉在顶部。
// 同轮内优先级：待确认（等批准）> 需登录（成员被挡）> 回复中 > 失败。
// 失败排在回复中之后：还有成员在跑时这一轮没结束，先按进行中排，
// 全部终局后失败才浮到最前提醒处理。

export type ChatAttentionTier = 0 | 1 | 2; // 0 需要你 / 1 进行中 / 2 普通
export type ChatAttentionReason =
  | "approval" // 等用户批准
  | "auth" // 成员需重新登录/授权
  | "offline" // 账号登录态失效
  | "error" // 本轮终局失败
  | "working" // 排队/发送/回复中
  | null;

export interface ChatAttention {
  tier: ChatAttentionTier;
  reason: ChatAttentionReason;
  /** 同层内子序：待确认 0 < 需登录 1 < 失败 2；进行中/普通恒 0。 */
  rank: number;
}

export interface ChatAttentionMessageLike {
  role: string;
  status: string;
}

const NORMAL: ChatAttention = { tier: 2, reason: null, rank: 0 };

/** 从会话消息推导注意层级，只看最后一轮。 */
export function attentionFromMessages(
  messages: readonly ChatAttentionMessageLike[]
): ChatAttention {
  let start = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      start = i + 1;
      break;
    }
  }
  let hasAuth = false;
  let hasWorking = false;
  let hasError = false;
  for (let i = start; i < messages.length; i++) {
    const status = messages[i].status;
    if (status === "waiting_approval") {
      return { tier: 0, reason: "approval", rank: 0 };
    }
    if (status === "needs_auth") hasAuth = true;
    else if (status === "queued" || status === "sending" || status === "streaming") {
      hasWorking = true;
    } else if (status === "error") hasError = true;
  }
  if (hasAuth) return { tier: 0, reason: "auth", rank: 1 };
  if (hasWorking) return { tier: 1, reason: "working", rank: 0 };
  if (hasError) return { tier: 0, reason: "error", rank: 2 };
  return NORMAL;
}

/**
 * 单聊账号的注意层级：消息状态之外，登录态失效（presence offline）
 * 本身就是「需要你重登」，与需登录同级；待确认仍排它前面。
 * 限额（limited）不置顶——只能等重置，钉在顶部只会长期占位。
 */
export function attentionForAccount(
  messages: readonly ChatAttentionMessageLike[],
  presenceState: string
): ChatAttention {
  const fromMessages = attentionFromMessages(messages);
  if (fromMessages.reason === "approval") return fromMessages;
  if (presenceState === "offline") {
    return { tier: 0, reason: "offline", rank: 1 };
  }
  return fromMessages;
}

/** 排序比较：层级小者在前，同层按子序；都相同返回 0，交给手动顺序。 */
export function compareChatAttention(a: ChatAttention, b: ChatAttention): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  return a.rank - b.rank;
}
