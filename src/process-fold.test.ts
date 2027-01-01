// @ts-ignore - @types/node not installed; test runs via tsc emit + node
import assert from "node:assert/strict";
import { FOLD_CODE_MIN_LINES, renderMarkdownHtml } from "./markdown";
import { canRenderMarkdownIncrementally } from "./stream-paint";

const opts = {
  renderPlain: (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  copyCodeLabel: "复制代码",
  toolLabel: (kind: "phone" | "desktop", intent: string | null) =>
    intent ? `[${kind}：${intent}]` : `[${kind}]`,
  foldProcess: true,
  processLabel: (kind: "thinking" | "code", detail: string) =>
    kind === "thinking" ? "思考过程" : `代码 · ${detail} 行`,
  toolStepLabel: (kind: "phone" | "desktop", intent: string | null) =>
    intent ? `${kind} · ${intent}` : kind,
};

// 工具块折成一行步骤：露意图+工具名，参数永不露出。
const tool = renderMarkdownHtml(
  '先截图。\n```fleet-phone\n{"tool":"phone_screenshot","intent":"截图给用户看","args":{"text":"秘密口令"}}\n```\n截好了。',
  opts
);
assert.ok(tool.includes('class="md-process md-process-tool-phone"'), tool);
assert.ok(tool.includes("phone · 截图给用户看"), tool);
assert.ok(tool.includes("phone_screenshot"), tool);
assert.ok(!tool.includes("秘密口令"), "args 不许露出");
assert.ok(!tool.includes("fleet-phone"), "工具协议名不许露出");
assert.ok(tool.includes("截好了"), "结论照常露");

// 无工具名可露时是纯行（不可展开），不留空 details。
const bareTool = renderMarkdownHtml("```diehao-desktop\n{}\n```", opts);
assert.ok(bareTool.includes("<div class=\"md-process"), bareTool);
assert.ok(!bareTool.includes("<details"), bareTool);

// 非折叠口径不变：行内人话标签。
const plain = renderMarkdownHtml(
  '```fleet-phone\n{"tool":"phone_screenshot","intent":"截图"}\n```',
  { ...opts, foldProcess: false }
);
assert.ok(plain.includes("[phone：截图]"), plain);
assert.ok(!plain.includes("md-process"), plain);

// 思考块折叠；闭合标签后同行正文不被吞。
const think = renderMarkdownHtml(
  "<thinking>\n先想想\n第二行\n</thinking>结论在这里。",
  opts
);
assert.ok(think.includes("md-process-thinking"), think);
assert.ok(think.includes("思考过程"), think);
assert.ok(think.includes("先想想"), think);
assert.ok(think.indexOf("结论在这里") > think.indexOf("</details>"), think);
assert.ok(!think.includes("<details class=\"md-process md-process-thinking\" data-process-key=\"") || !think.includes(" open>"), think);

// 流式未闭合思考块展开直播；非流式收起。
const liveThink = renderMarkdownHtml("<think>\n正在想", { ...opts, streaming: true });
assert.ok(/md-process-thinking"[^>]* open>/.test(liveThink), liveThink);
const doneThink = renderMarkdownHtml("<think>\n正在想", opts);
assert.ok(!/md-process-thinking"[^>]* open>/.test(doneThink), doneThink);

// 超长代码折叠（行数进摘要，复制按钮还在）；短代码全露。
const longCode = Array.from({ length: FOLD_CODE_MIN_LINES + 6 }, (_, i) => `line${i}`).join("\n");
const folded = renderMarkdownHtml("```ts\n" + longCode + "\n```", opts);
assert.ok(folded.includes("md-process-code"), folded);
assert.ok(folded.includes(`代码 · ts · ${FOLD_CODE_MIN_LINES + 6} 行`), folded);
assert.ok(folded.includes("md-copy-code-btn"), folded);
const short = renderMarkdownHtml("```ts\nconst a = 1;\n```", opts);
assert.ok(!short.includes("md-process"), short);
assert.ok(short.includes("md-code-block"), short);

// 流式未闭合的超长代码不折（看着它长），闭合后才折。
const liveCode = renderMarkdownHtml("```ts\n" + longCode, { ...opts, streaming: true });
assert.ok(!liveCode.includes("md-process-code"), liveCode);

// 思考块不走增量切分（跨行全局变换）。
assert.equal(canRenderMarkdownIncrementally("<thinking>\n\nx"), false);
assert.equal(canRenderMarkdownIncrementally("普通正文\n\n第二段"), true);

console.log("process-fold tests passed");
