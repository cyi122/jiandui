// @ts-ignore - @types/node not installed; test runs via tsc emit + node
import assert from "node:assert/strict";
import {
  canRenderMarkdownIncrementally,
  localRegionIntervalMs,
  stableMarkdownPrefixEnd,
  streamPaintIntervalMs,
  updatePaintCostEma,
} from "./stream-paint";
import { renderMarkdownHtml } from "./markdown";

// 自适应间隔分档：快设备 32ms，贵了退回 120ms 上限。
assert.equal(streamPaintIntervalMs(0), 32);
assert.equal(streamPaintIntervalMs(4), 32);
assert.equal(streamPaintIntervalMs(6), 50);
assert.equal(streamPaintIntervalMs(12), 80);
assert.equal(streamPaintIntervalMs(40), 120);
assert.equal(streamPaintIntervalMs(Number.NaN), 32);

// EMA：首样本直取，后续平滑，坏样本不污染。
assert.equal(updatePaintCostEma(0, 10), 10);
assert.ok(Math.abs(updatePaintCostEma(10, 20) - 13.5) < 1e-9);
assert.equal(updatePaintCostEma(10, Number.NaN), 10);
assert.equal(updatePaintCostEma(10, -5), 10);

// 局部区间隔：50 起步，200 封顶。
assert.equal(localRegionIntervalMs(2), 50);
assert.equal(localRegionIntervalMs(10), 90);
assert.equal(localRegionIntervalMs(20), 140);
assert.equal(localRegionIntervalMs(80), 200);

// 不安全标记整段渲染。
assert.equal(canRenderMarkdownIncrementally("普通正文"), true);
assert.equal(canRenderMarkdownIncrementally("```fleet-phone\n{}\n```"), false);
assert.equal(canRenderMarkdownIncrementally("a<message_break/>b"), false);

// 稳定前缀：无空行/空行在文末/围栏内空行都不切。
assert.equal(stableMarkdownPrefixEnd("只有一段还在生长"), 0);
assert.equal(stableMarkdownPrefixEnd("第一段。\n\n"), 0);
assert.equal(stableMarkdownPrefixEnd("```js\nconst a = 1;\n\nconst b = 2;"), 0);
const two = "第一段已经写完。\n\n第二段还在写";
const end = stableMarkdownPrefixEnd(two);
assert.equal(two.slice(0, end), "第一段已经写完。\n\n");
assert.equal(two.slice(end), "第二段还在写");

// 增量拼接等价性：render(前缀) + render(尾部) === render(全文)。
// 这是前缀缓存成立的前提，逐例钉死（段落/列表/表格/引用/
// 标题/闭合围栏/行内强调跨段）。
const opts = {
  renderPlain: (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;"),
  copyCodeLabel: "复制代码",
  toolLabel: () => "工具",
};
const samples = [
  "第一段 **加粗** 写完了。\n\n第二段还在生长，带 `code` 和链接 https://example.com/a。",
  "# 标题\n\n正文第一段。\n\n- 列表一\n- 列表二\n\n尾巴段落还在写",
  "说明如下：\n\n| 列一 | 列二 |\n| --- | --- |\n| a | b |\n\n表格后还在写",
  "> 引用一行\n> 引用二行\n\n引用后正文还在写",
  "先看代码：\n\n```ts\nconst x = 1;\n\nconst y = 2;\n```\n\n代码后解释还在写",
  "1. 第一步\n2. 第二步\n\n3. 新列表从三开始还在写",
  "段一。\n\n段二。\n\n段三还在写，没有句号",
  "---\n\n分隔线后正文还在写",
];
for (const sample of samples) {
  const cut = stableMarkdownPrefixEnd(sample);
  assert.ok(cut > 0, `应有稳定前缀: ${sample.slice(0, 20)}`);
  const joined =
    renderMarkdownHtml(sample.slice(0, cut), opts) +
    renderMarkdownHtml(sample.slice(cut), opts);
  assert.equal(joined, renderMarkdownHtml(sample, opts), `拼接不等价: ${sample.slice(0, 20)}`);
}

// 前缀只增不减：内容追加时边界单调不回退（缓存可延长）。
let prev = 0;
let growing = "";
for (const chunk of ["段一写完了。", "\n\n段二开始", "，继续写。", "\n\n段三", "还在写"]) {
  growing += chunk;
  const cut = stableMarkdownPrefixEnd(growing);
  assert.ok(cut >= prev, `边界回退 ${prev} -> ${cut}`);
  prev = cut;
}

console.log("stream-paint.test.ts ok");
