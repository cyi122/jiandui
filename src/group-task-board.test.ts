// @ts-ignore - @types/node not installed; test runs via tsc emit + node
import assert from "node:assert/strict";
import {
  deriveGroupTaskBoard,
  normalizeTaskBoardScale,
  stepTaskBoardScale,
  taskBoardBucket,
} from "./group-task-board";

const A = { providerId: "muse", uuid: "a" };
const B = { providerId: "groq", uuid: "b" };
const C = { providerId: "xiaodou", uuid: "c" };
const msg = (id: string, sender: typeof A | null, status: string, role = "assistant") => ({
  id,
  role,
  sender,
  status,
});

// 无用户消息：空看板
{
  const board = deriveGroupTaskBoard([msg("1", A, "done")], [A]);
  assert.deepEqual(board.cards, []);
  assert.equal(board.roundUserMsgId, null);
}

// 只看最后一轮；同成员多条取最新；待处理排最前，其次进行中、完成
{
  const board = deriveGroupTaskBoard(
    [
      msg("u0", null, "done", "user"),
      msg("old", A, "error"),
      msg("u1", null, "done", "user"),
      msg("a1", A, "streaming"),
      msg("a2", A, "done"), // 指挥官汇总覆盖计划
      msg("b1", B, "streaming"),
      msg("c1", C, "error"),
    ],
    [A, B, C]
  );
  assert.equal(board.roundUserMsgId, "u1");
  assert.deepEqual(board.cards.map((c) => c.message.id), ["c1", "b1", "a2"]);
  assert.deepEqual(
    { running: board.running, done: board.done, attention: board.attention },
    { running: 1, done: 1, attention: 1 }
  );
  assert.equal(board.cards[2].messageCount, 2);
}

// 重试后恢复：error 被 streaming 覆盖，不再标待处理
{
  const board = deriveGroupTaskBoard(
    [msg("u", null, "done", "user"), msg("e", A, "error"), msg("r", A, "streaming")],
    [A]
  );
  assert.equal(board.attention, 0);
  assert.equal(board.running, 1);
}

// 阶段结论存量气泡不进看板；无 sender 跳过
{
  const board = deriveGroupTaskBoard(
    [
      msg("u", null, "done", "user"),
      { ...msg("s", A, "done"), stageLabel: "阶段结论" },
      msg("n", null, "done"),
    ],
    [A]
  );
  assert.deepEqual(board.cards, []);
}

// 状态分桶
assert.equal(taskBoardBucket("queued"), "running");
assert.equal(taskBoardBucket("waiting_approval"), "attention");
assert.equal(taskBoardBucket("needs_auth"), "attention");
assert.equal(taskBoardBucket("done"), "done");

// 缩放档位：归一化吸附最近档、步进封顶封底
assert.equal(normalizeTaskBoardScale("1.15"), 1.15);
assert.equal(normalizeTaskBoardScale(9), 1.3);
assert.equal(normalizeTaskBoardScale("junk"), 1);
assert.equal(stepTaskBoardScale(1, 1), 1.15);
assert.equal(stepTaskBoardScale(1.3, 1), 1.3);
assert.equal(stepTaskBoardScale(0.85, -1), 0.85);

console.log("group-task-board tests passed");
