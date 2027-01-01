// @ts-ignore - @types/node not installed; test runs via tsc emit + node
import assert from "node:assert/strict";
import {
  attentionForAccount,
  attentionFromMessages,
  compareChatAttention,
} from "./needs-you-sort";

const user = { role: "user", status: "done" };
const msg = (status: string) => ({ role: "assistant", status });

// 空会话/只有用户消息/已完成：普通层，不置顶。
assert.deepEqual(attentionFromMessages([]), { tier: 2, reason: null, rank: 0 });
assert.deepEqual(attentionFromMessages([user]), { tier: 2, reason: null, rank: 0 });
assert.deepEqual(attentionFromMessages([user, msg("done")]), {
  tier: 2,
  reason: null,
  rank: 0,
});

// 待确认最优先：同轮有回复中也先等批准。
assert.deepEqual(attentionFromMessages([user, msg("streaming"), msg("waiting_approval")]), {
  tier: 0,
  reason: "approval",
  rank: 0,
});
// 需登录次之：成员被挡住，哪怕别人还在回复也要先处理。
assert.deepEqual(attentionFromMessages([user, msg("needs_auth"), msg("streaming")]), {
  tier: 0,
  reason: "auth",
  rank: 1,
});
// 回复中（排队/发送/流式）是进行中层。
for (const s of ["queued", "sending", "streaming"]) {
  assert.deepEqual(attentionFromMessages([user, msg(s)]), {
    tier: 1,
    reason: "working",
    rank: 0,
  });
}
// 有成员失败但还有人在跑：先按进行中，全部终局后失败才置顶。
assert.deepEqual(attentionFromMessages([user, msg("error"), msg("streaming")]), {
  tier: 1,
  reason: "working",
  rank: 0,
});
assert.deepEqual(attentionFromMessages([user, msg("error"), msg("done")]), {
  tier: 0,
  reason: "error",
  rank: 2,
});

// 只看最后一轮：用户发了新消息，上一轮的失败/待授权不再置顶。
assert.deepEqual(attentionFromMessages([user, msg("error"), user, msg("done")]), {
  tier: 2,
  reason: null,
  rank: 0,
});
assert.deepEqual(attentionFromMessages([user, msg("needs_auth"), user]), {
  tier: 2,
  reason: null,
  rank: 0,
});
// 没有用户消息时看全部（异常数据不臆造轮次）。
assert.equal(attentionFromMessages([msg("error")]).reason, "error");

// 账号：登录态失效置顶（需登录级），待确认排它前面；限额不置顶。
assert.deepEqual(attentionForAccount([user, msg("done")], "offline"), {
  tier: 0,
  reason: "offline",
  rank: 1,
});
assert.equal(
  attentionForAccount([user, msg("waiting_approval")], "offline").reason,
  "approval"
);
assert.deepEqual(attentionForAccount([user, msg("done")], "limited"), {
  tier: 2,
  reason: null,
  rank: 0,
});
assert.equal(attentionForAccount([user, msg("streaming")], "online").tier, 1);

// 排序：需要你（待确认<需登录<失败）< 进行中 < 普通；同级返回 0 交给手动顺序。
const approval = attentionFromMessages([user, msg("waiting_approval")]);
const auth = attentionFromMessages([user, msg("needs_auth")]);
const error = attentionFromMessages([user, msg("error")]);
const working = attentionFromMessages([user, msg("streaming")]);
const normal = attentionFromMessages([user, msg("done")]);
const sorted = [normal, working, error, auth, approval].sort(compareChatAttention);
assert.deepEqual(
  sorted.map((a) => a.reason),
["approval","auth","error","working",null]
);
assert.equal(compareChatAttention(normal, attentionFromMessages([])), 0);
console.log("needs-you-sort tests passed");
