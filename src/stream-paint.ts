// 流式绘制纯逻辑（批 A 流畅地基）：自适应绘制间隔 + markdown
// 稳定前缀边界。main.ts 的 paintStreamText 消费这里的判定，
// 单测在 stream-paint.test.ts（node 直接跑）。

// 绘制间隔自适应：按单次绘制耗时（markdown 解析 + DOM 替换）
// 的 EMA 分档。设备快就 32ms（约 31fps，DESIGN 4.3 目标下限），
// 绘制变贵自动退回旧的 120ms 上限，不许为了帧率把主线程占满。
export const STREAM_PAINT_MIN_INTERVAL_MS = 32;
export const STREAM_PAINT_MAX_INTERVAL_MS = 120;

export function streamPaintIntervalMs(costEmaMs: number): number {
  if (!Number.isFinite(costEmaMs) || costEmaMs <= 4) return 32;
  if (costEmaMs <= 8) return 50;
  if (costEmaMs <= 16) return 80;
  return STREAM_PAINT_MAX_INTERVAL_MS;
}

// 耗时 EMA：新样本权重 0.35，既跟得上内容变长后绘制变贵，
// 也不被单帧抖动（GC/图片解码）打到最慢档。
export function updatePaintCostEma(prevEmaMs: number, sampleMs: number): number {
  if (!Number.isFinite(sampleMs) || sampleMs < 0) return prevEmaMs;
  if (!Number.isFinite(prevEmaMs) || prevEmaMs <= 0) return sampleMs;
  return prevEmaMs * 0.65 + sampleMs * 0.35;
}

// 局部消息区更新间隔同样按耗时自适应：reconcile 后单次成本
// 远低于整区重建，起步 50ms，贵了退回 200ms 上限。
export function localRegionIntervalMs(costEmaMs: number): number {
  if (!Number.isFinite(costEmaMs) || costEmaMs <= 6) return 50;
  if (costEmaMs <= 14) return 90;
  if (costEmaMs <= 28) return 140;
  return 200;
}

type FenceRun = { ch: string; len: number; info: string };

function fenceRunOf(line: string): FenceRun | null {
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return null;
  if (m[1][0] === "`" && m[2].includes("`")) return null;
  return { ch: m[1][0], len: m[1].length, info: m[2].trim() };
}

// 含这些标记时增量切分不安全（工具块人话化/挂件剥除是全局
// 变换，跨段拼接结果与整段渲染可能不一致），整段渲染兜底。
const UNSAFE_INCREMENTAL_MARKERS = [
  "fleet-phone",
  "fleet_phone",
  "diehao-desktop",
  "[[hatch_widget:",
  "<message_break",
  // 思考块折叠是跨行全局变换，空行切分会把块切两半。
  "<thinking",
  "<think>",
];

export function canRenderMarkdownIncrementally(content: string): boolean {
  return !UNSAFE_INCREMENTAL_MARKERS.some((marker) => content.includes(marker));
}

// 稳定前缀末尾下标：最后一个「围栏外空行」之后的位置。
// 空行是本渲染器的块边界（段落/列表/表格/引用都在空行处
// 收尾，后续内容不会回头改已闭合块的渲染），所以前缀的
// HTML 可以缓存、只重解析尾部未闭合段，拼接结果与整段
// 渲染一致（单测逐例验证）。返回 0 表示无稳定前缀。
// 尾部至少留一个非空行，避免前缀吞掉正在生长的那一块。
export function stableMarkdownPrefixEnd(content: string): number {
  if (!content.includes("\n\n")) return 0;
  const lines = content.split("\n");
  let fence: { ch: string; len: number } | null = null;
  let offset = 0; // 当前行起始下标
  let sawContent = false;
  let boundary = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineEnd = offset + line.length; // 不含换行符
    const run = fenceRunOf(line);
    if (fence) {
      if (run && run.ch === fence.ch && run.len >= fence.len && !run.info) {
        fence = null;
      }
      if (line.trim()) sawContent = true;
    } else if (run) {
      fence = { ch: run.ch, len: run.len };
      sawContent = true;
    } else if (!line.trim()) {
      // 空行：若前面已有内容、且后面还有非空行，这里是候选边界。
      // 边界取空行之后（下一行起始），尾部从新块开始。
      if (sawContent) {
        const restHasContent = lines.slice(i + 1).some((l) => l.trim());
        if (restHasContent) boundary = Math.min(lineEnd + 1, content.length);
      }
    } else {
      sawContent = true;
    }
    offset = lineEnd + 1;
  }
  // 尾部太短（刚起头几个字）时也可用：前缀越大省得越多，
  // 尾部渲染本身便宜。只防边界落在文末。
  return boundary > 0 && boundary < content.length ? boundary : 0;
}
