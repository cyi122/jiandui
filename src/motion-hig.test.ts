// @ts-ignore - @types/node not installed; test runs via tsc emit + node
import assert from "node:assert/strict";
import {
  decideEdgeLock,
  decideNavTransition,
  flipDeltas,
  shouldCompleteEdgeBack,
  shouldDismissSheet,
} from "./motion-hig";

// 导航判定：列表→会话推进、会话→列表返回、tab 间只淡入。
assert.equal(decideNavTransition(null, "tab:messages"), "none");
assert.equal(decideNavTransition("tab:messages", "tab:messages"), "none");
assert.equal(decideNavTransition("tab:messages", "stage:g1"), "push");
assert.equal(decideNavTransition("stage:g1", "tab:messages"), "pop");
assert.equal(decideNavTransition("stage:g1", "stage:g2"), "push");
assert.equal(decideNavTransition("tab:messages", "tab:contacts"), "tab");

// sheet 关闭：位移过阈值或快速甩动；小位移慢拖回弹。
assert.equal(shouldDismissSheet(120, 0), true);
assert.equal(shouldDismissSheet(40, 0.8), true);
assert.equal(shouldDismissSheet(40, 0.1), false);
assert.equal(shouldDismissSheet(20, 2), false);

// 边缘返回同理。
assert.equal(shouldCompleteEdgeBack(90, 0), true);
assert.equal(shouldCompleteEdgeBack(40, 0.9), true);
assert.equal(shouldCompleteEdgeBack(40, 0.1), false);

// FLIP：顺序没变不动画（滚动不误触发）；换位给反向位移；超屏不动画。
const prevTop = new Map([["a", 0], ["b", 60], ["c", 120]]);
assert.deepEqual(
  flipDeltas(["a", "b", "c"], prevTop, ["a", "b", "c"], new Map([["a", -30], ["b", 30], ["c", 90]]), 800),
  []
);
assert.deepEqual(
  flipDeltas(["a", "b", "c"], prevTop, ["c", "a", "b"], new Map([["c", 0], ["a", 60], ["b", 120]]), 800),
  [
    { id: "c", dy: 120 },
    { id: "a", dy: -60 },
    { id: "b", dy: -60 },
  ]
);
assert.deepEqual(
  flipDeltas(["a", "b"], new Map([["a", 0], ["b", 2000]]), ["b", "a"], new Map([["b", 0], ["a", 2000]]), 800),
  []
);
assert.deepEqual(
  flipDeltas(["a"], new Map([["a", 0]]), ["a", "b"], new Map([["a", 0], ["b", 60]]), 800),
  []
);

console.log("motion-hig tests passed");

// 边缘方向锁：起手稍斜等待不放弃，横向占优锁定，明显竖滚放弃。
assert.equal(decideEdgeLock(6, 9), "wait");
assert.equal(decideEdgeLock(14, 16), "lock");
assert.equal(decideEdgeLock(20, 8), "lock");
assert.equal(decideEdgeLock(4, 40), "abandon");
assert.equal(decideEdgeLock(-20, 0), "abandon");
console.log("edge-lock tests passed");
