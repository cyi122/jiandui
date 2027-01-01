// 批 B 空间逻辑动效（严格 Apple HIG 口径，DESIGN.md §3）。
//
// 为什么不用 Motion / AutoAnimate（2027-01-01 源码审计结论）：
// - Motion 15.1.0（MIT）原生入口只是转出口 framer-motion/dom，
//   实际引擎在依赖包里；本项目是原生 TS + 整页 innerHTML 重建，
//   引入整套引擎只为 WAAPI 能做的 transform/opacity 动画不划算。
// - AutoAnimate 0.11.0（MIT，无网络/eval/存储）靠 MutationObserver
//   观察稳定 DOM 节点增删；render() 每次全量换节点会让它把整列
//   当删除+新增，产生幽灵克隆。等列表行 key 复用落地后再评估。
// 本文件用原生 WAAPI 实现同等效果：只动 transform/opacity、
// 可打断、跟手、减弱动态效果时全关位移只留淡入。

export const HIG_EASE = "cubic-bezier(0.32, 0.72, 0, 1)"; // iOS 页面推进曲线
export const HIG_PUSH_MS = 340;
export const HIG_POP_MS = 320;
export const HIG_TAB_MS = 160;
export const HIG_FLIP_MS = 280;
export const HIG_SHEET_SETTLE_MS = 280;

export type NavKind = "none" | "push" | "pop" | "tab";

/** 导航签名形如 `tab:messages` / `stage:<groupId>`，判定过渡类型。 */
export function decideNavTransition(prev: string | null, next: string): NavKind {
  if (!prev || prev === next) return "none";
  const prevStage = prev.startsWith("stage:");
  const nextStage = next.startsWith("stage:");
  if (!prevStage && nextStage) return "push"; // 列表 → 会话
  if (prevStage && !nextStage) return "pop"; // 会话 → 列表
  if (prevStage && nextStage) return "push"; // 会话间切换按推进
  return "tab";
}

/** sheet 下拉关闭判定：过 110px，或快速甩动（速度够且位移过 32px）。 */
export function shouldDismissSheet(dy: number, velocityPxPerMs: number): boolean {
  if (dy >= 110) return true;
  return dy >= 32 && velocityPxPerMs >= 0.55;
}

/**
 * 边缘返回方向锁（累计位移判定）：起手稍斜先等待不放弃，
 * 横向占优才锁定；只有明显竖滚才放弃。旧判定首帧要求
 * mx > |my|×1.4，消息区起手带竖向分量就整段作废（真机实锤）。
 */
export function decideEdgeLock(mx: number, my: number): "wait" | "lock" | "abandon" {
  if (mx >= 12 && mx >= Math.abs(my) * 0.7) return "lock";
  if (mx < -16) return "abandon";
  if (Math.abs(my) >= 28 && Math.abs(my) > Math.max(mx, 0) * 2) return "abandon";
  return "wait";
}

/** 边缘左滑返回判定：过 80px，或快速甩动。 */
export function shouldCompleteEdgeBack(dx: number, velocityPxPerMs: number): boolean {
  if (dx >= 80) return true;
  return dx >= 32 && velocityPxPerMs >= 0.5;
}

export interface FlipDelta {
  id: string;
  dy: number;
}

/**
 * FLIP 位移计算：仅当 id 顺序真的变了才动画（滚动造成的 rect
 * 变化不误触发）；位移超过一屏的行直接落位不动画。
 */
export function flipDeltas(
  prevOrder: string[],
  prevTop: Map<string, number>,
  nextOrder: string[],
  nextTop: Map<string, number>,
  viewportHeight: number
): FlipDelta[] {
  const sameSet =
    prevOrder.length === nextOrder.length &&
    prevOrder.every((id) => nextTop.has(id));
  if (!sameSet) return [];
  const orderChanged = prevOrder.some((id, i) => nextOrder[i] !== id);
  if (!orderChanged) return [];
  const out: FlipDelta[] = [];
  for (const id of nextOrder) {
    const dy = (prevTop.get(id) ?? 0) - (nextTop.get(id) ?? 0);
    if (dy !== 0 && Math.abs(dy) <= viewportHeight) out.push({ id, dy });
  }
  return out;
}

export function motionReduced(): boolean {
  if (typeof document === "undefined") return true;
  const root = document.documentElement;
  if (root.dataset.reduceMotion === "true" || root.dataset.perfMode === "true") return true;
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function animateEl(
  el: HTMLElement,
  keyframes: Keyframe[],
  duration: number,
  easing: string = HIG_EASE,
  hold = false
): Animation | null {
  if (typeof el.animate !== "function") return null;
  try {
    const anim = el.animate(keyframes, { duration, easing, fill: "both" });
    if (!hold) {
      // fill:"both" 播完不清理，终帧 transform 会永久残留：
      // transform 使元素成为 fixed 后代的包含块，底栏/输入框
      // 就以 shell 为底定位、错位到屏幕中段（真机实锤，边缘
      // 返回后底栏上移 2/3）。非 hold 动画播完即 cancel 撤掉
      // 填充效果；超时兜底防隐藏页动画暂停永不 finish。
      const clear = () => {
        try { anim.cancel(); } catch { /* 已取消 */ }
      };
      anim.finished.then(clear, clear);
      window.setTimeout(clear, duration + 200);
    }
    return anim;
  } catch {
    return null;
  }
}

/** 清掉动效在元素上留的全部内联样式与动画填充（见 animateEl）。 */
function clearMotionStyles(el: HTMLElement): void {
  el.getAnimations?.().forEach((a) => a.cancel());
  el.style.transform = "";
  el.style.opacity = "";
  el.style.position = "";
  el.style.zIndex = "";
  el.style.boxShadow = "";
  el.style.userSelect = "";
}

/** 完成回调只许跑一次：finished 与超时兜底会双触发。 */
function once(fn: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fn();
  };
}

/**
 * 页面推进/返回（HIG）：新页全宽滑入、旧页视差退到 -28% 变暗；
 * 返回反向。旧页用克隆体垫底（pointer-events none，播完即删），
 * 因为 render() 全量重建会销毁旧 DOM。tab 切换只淡入不滑页。
 */
export function playNavTransition(
  root: HTMLElement,
  clone: HTMLElement | null,
  kind: NavKind
): void {
  if (kind === "none") {
    clone?.remove();
    return;
  }
  const shell = root.querySelector<HTMLElement>(".mobile-shell");
  if (!shell) {
    clone?.remove();
    return;
  }
  if (motionReduced()) {
    clone?.remove();
    const body = root.querySelector<HTMLElement>(".mobile-im-body") ?? shell;
    animateEl(body, [{ opacity: 0 }, { opacity: 1 }], 120, "ease-out");
    return;
  }
  if (kind === "tab") {
    clone?.remove();
    const body = root.querySelector<HTMLElement>(".mobile-im-body") ?? shell;
    animateEl(
      body,
      [
        { opacity: 0, transform: "translate3d(0, 4px, 0)" },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      HIG_TAB_MS,
      "ease-out"
    );
    return;
  }
  if (!clone) {
    // 无克隆体（首帧/弹窗打开中）：只做新页滑入，不硬凑视差。
    animateEl(
      shell,
      [
        { transform: `translate3d(${kind === "push" ? 48 : -48}px, 0, 0)`, opacity: 0.6 },
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      kind === "push" ? HIG_PUSH_MS : HIG_POP_MS
    );
    return;
  }
  clone.classList.add("hig-nav-clone");
  clone.setAttribute("aria-hidden", "true");
  root.appendChild(clone);
  // 完成必须清 shell 内联样式+动画填充：只删克隆不清 shell，
  // 残留 transform/position 让 fixed 底栏以 shell 为包含块
  // 错位（真机：返回后底栏上移、下方大片白，切 tab 才恢复）。
  const cleanup = once(() => {
    clone.remove();
    clearMotionStyles(shell);
  });
  if (kind === "push") {
    clone.style.zIndex = "1";
    shell.style.position = "relative";
    shell.style.zIndex = "2";
    shell.style.boxShadow = "-12px 0 32px rgba(0, 0, 0, 0.18)";
    const a = animateEl(
      shell,
      [{ transform: "translate3d(100%, 0, 0)" }, { transform: "translate3d(0, 0, 0)" }],
      HIG_PUSH_MS,
      HIG_EASE,
      true
    );
    animateEl(
      clone,
      [
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
        { transform: "translate3d(-28%, 0, 0)", opacity: 0.82 },
      ],
      HIG_PUSH_MS,
      HIG_EASE,
      true
    );
    if (a) a.finished.then(cleanup, cleanup);
    else cleanup();
    window.setTimeout(cleanup, HIG_PUSH_MS + 120);
  } else {
    clone.style.zIndex = "2";
    clone.style.boxShadow = "-12px 0 32px rgba(0, 0, 0, 0.18)";
    shell.style.position = "relative";
    shell.style.zIndex = "1";
    animateEl(
      shell,
      [
        { transform: "translate3d(-28%, 0, 0)", opacity: 0.82 },
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      HIG_POP_MS,
      HIG_EASE,
      true
    );
    const a = animateEl(
      clone,
      [{ transform: "translate3d(0, 0, 0)" }, { transform: "translate3d(100%, 0, 0)" }],
      HIG_POP_MS,
      HIG_EASE,
      true
    );
    if (a) a.finished.then(cleanup, cleanup);
    else cleanup();
    window.setTimeout(cleanup, HIG_POP_MS + 120);
  }
}

/** 列表排序 FLIP + 新行淡入（AutoAnimate 的增删效果等价实现）。 */
export function playListFlip(
  root: HTMLElement,
  prevOrder: string[],
  prevTop: Map<string, number>
): void {
  if (motionReduced() || prevOrder.length === 0) return;
  const rows = Array.from(
    root.querySelectorAll<HTMLElement>(".wx-chat-row[data-chat-entry-id]")
  );
  if (rows.length === 0) return;
  const nextOrder = rows.map((r) => r.dataset.chatEntryId ?? "");
  const nextTop = new Map(rows.map((r) => [r.dataset.chatEntryId ?? "", r.getBoundingClientRect().top]));
  const byId = new Map(rows.map((r) => [r.dataset.chatEntryId ?? "", r]));
  for (const { id, dy } of flipDeltas(prevOrder, prevTop, nextOrder, nextTop, window.innerHeight)) {
    const row = byId.get(id);
    if (row) {
      animateEl(
        row,
        [{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
        HIG_FLIP_MS
      );
    }
  }
  // 新行（同列表上下文内出现）：淡入 + 上移 6px 落位。
  const prevSet = new Set(prevOrder);
  const overlap = nextOrder.some((id) => prevSet.has(id));
  if (!overlap) return;
  for (const row of rows) {
    if (!prevSet.has(row.dataset.chatEntryId ?? "")) {
      animateEl(
        row,
        [
          { opacity: 0, transform: "translate3d(0, 6px, 0)" },
          { opacity: 1, transform: "translate3d(0, 0, 0)" },
        ],
        200,
        "ease-out"
      );
    }
  }
}

export function captureChatRowPositions(root: HTMLElement): {
  order: string[];
  top: Map<string, number>;
} {
  const rows = Array.from(
    root.querySelectorAll<HTMLElement>(".wx-chat-row[data-chat-entry-id]")
  );
  return {
    order: rows.map((r) => r.dataset.chatEntryId ?? ""),
    top: new Map(rows.map((r) => [r.dataset.chatEntryId ?? "", r.getBoundingClientRect().top])),
  };
}

interface DragSample {
  y: number;
  t: number;
}

function velocity(samples: DragSample[]): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  const first = samples[Math.max(0, samples.length - 4)];
  const dt = last.t - first.t;
  return dt > 0 ? (last.y - first.y) / dt : 0;
}

/**
 * sheet 跟手下拉关闭（HIG）：抓手区（顶部 36px）按下跟手，
 * 遮罩同步变淡；过阈值/甩动关闭，否则弹簧回弹。可中途反悔。
 */
export function attachSheetDrag(root: HTMLElement, onDismiss: () => void): void {
  const card = root.querySelector<HTMLElement>(
    ".wx-mobile .inline-modal:not(.direct-fullscreen-overlay) .modal-card"
  );
  const overlay = card?.closest<HTMLElement>(".inline-modal");
  if (!card || !overlay || card.dataset.higSheetDrag === "1") return;
  card.dataset.higSheetDrag = "1";
  // 抓手必须是真实元素且 CSS 预先 touch-action:none：浏览器在
  // 手势开始时就按 touch-action 决定归属，pointerdown 后再改
  // 已太晚，竖拖会被判为滚动、pointercancel（真机实锤）。
  const grabber = document.createElement("div");
  grabber.className = "hig-sheet-grabber";
  grabber.setAttribute("aria-hidden", "true");
  card.prepend(grabber);
  grabber.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    ev.preventDefault();
    try { grabber.setPointerCapture(ev.pointerId); } catch { /* 旧 WebView 无捕获也继续 */ }
    card.getAnimations?.().forEach((a) => a.cancel());
    const startY = ev.clientY;
    const samples: DragSample[] = [{ y: ev.clientY, t: ev.timeStamp }];
    let dy = 0;
    let dragging = false;
    const move = (e: PointerEvent) => {
      dy = Math.max(0, e.clientY - startY);
      if (!dragging && dy < 4) return;
      dragging = true;
      samples.push({ y: e.clientY, t: e.timeStamp });
      card.style.transform = `translate3d(0, ${dy}px, 0)`;
      overlay.style.opacity = String(Math.max(0.25, 1 - dy / 420));
    };
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!dragging) return;
      samples.push({ y: e.clientY, t: e.timeStamp });
      const v = velocity(samples);
      if (shouldDismissSheet(dy, v)) {
        const height = card.getBoundingClientRect().height;
        const a = animateEl(
          card,
          [
            { transform: `translate3d(0, ${dy}px, 0)` },
            { transform: `translate3d(0, ${height + 24}px, 0)` },
          ],
          220,
          HIG_EASE,
          true
        );
        animateEl(overlay, [{ opacity: overlay.style.opacity || 1 }, { opacity: 0 }], 220, "ease-out", true);
        const done = once(() => onDismiss());
        if (a) a.finished.then(done, done);
        else done();
        window.setTimeout(done, 340);
      } else {
        card.style.transform = "";
        overlay.style.opacity = "";
        animateEl(
          card,
          [{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
          HIG_SHEET_SETTLE_MS
        );
      }
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  });
}

/**
 * 边缘左滑返回（HIG interactive pop）：左边缘 32px 起手、
 * 方向锁定后跟手位移整个会话页；过阈值/甩动完成返回，
 * 否则回弹。返回按钮保留作替代入口。
 */
export function attachEdgeBack(
  root: HTMLElement,
  onBack: () => void,
  targetSelector = ".mobile-shell"
): void {
  const shell = root.querySelector<HTMLElement>(targetSelector);
  if (!shell || shell.dataset.higEdgeBack === "1") return;
  shell.dataset.higEdgeBack = "1";
  shell.addEventListener(
    "pointerdown",
    (ev) => {
      if (ev.clientX > 32) return;
      if ((ev.target as HTMLElement | null)?.closest("input, textarea, select")) return;
      const startX = ev.clientX;
      const startY = ev.clientY;
      const samples: DragSample[] = [{ y: ev.clientX, t: ev.timeStamp }];
      let dx = 0;
      let locked: boolean | null = null;
      const move = (e: PointerEvent) => {
        const mx = e.clientX - startX;
        const my = e.clientY - startY;
        if (locked === null) {
          const decision = decideEdgeLock(mx, my);
          if (decision === "wait") return;
          if (decision === "abandon") {
            cleanup();
            return;
          }
          locked = true;
          e.preventDefault();
          shell.getAnimations?.().forEach((a) => a.cancel());
          shell.style.boxShadow = "-12px 0 32px rgba(0, 0, 0, 0.18)";
          shell.style.userSelect = "none";
        }
        dx = Math.max(0, mx);
        samples.push({ y: e.clientX, t: e.timeStamp });
        shell.style.transform = `translate3d(${dx}px, 0, 0)`;
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
      };
      const up = (e: PointerEvent) => {
        cleanup();
        if (!locked) return;
        // pointercancel 坐标不可靠（常为 0），不进速度样本。
        if (e.type !== "pointercancel") samples.push({ y: e.clientX, t: e.timeStamp });
        const v = velocity(samples);
        if (shouldCompleteEdgeBack(dx, v)) {
          const a = animateEl(
            shell,
            [
              { transform: `translate3d(${dx}px, 0, 0)` },
              { transform: "translate3d(100%, 0, 0)" },
            ],
            240,
            HIG_EASE,
            true
          );
          // 不清样式：onBack 可能异步重渲染（单聊关 overlay），
          // 先清会让已滑出的页面闪回一帧；旧元素随重渲染丢弃。
          const done = once(() => onBack());
          if (a) a.finished.then(done, done);
          else done();
          window.setTimeout(done, 360);
        } else {
          clearMotionStyles(shell);
          animateEl(
            shell,
            [{ transform: `translate3d(${dx}px, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }],
            HIG_SHEET_SETTLE_MS
          );
        }
      };
      window.addEventListener("pointermove", move, { passive: false });
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    },
    { passive: true }
  );
}
