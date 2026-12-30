// 顶部/左侧分类栏的动态识别：分类只来自用户实际添加的内容。
// 全部恒在（调用方负责）；群聊看有没有群，平台看有没有该平台账号，
// API/CLI 看有没有外部成员。删掉某类最后一个，分类随之消失，
// 排序/隐藏偏好与当前选中也同步清理，重新添加时按新分类显示。

export interface ChatFilterProviderLike {
  id: string;
  enabled: boolean;
}

export interface ChatFilterAccountLike {
  providerId: string;
}

export interface ChatFilterPrefsLike {
  order: string[];
  hidden: string[];
}

/**
 * 有账号的平台 id，按平台目录顺序。
 * 没添加过账号的平台不出现；账号全删掉的平台自动消失。
 * 停用/不支持的平台不出现（其账号在列表里同样不展示）。
 */
export function dynamicChatFilterProviderIds(
  providers: readonly ChatFilterProviderLike[],
  accounts: readonly ChatFilterAccountLike[],
  isUnsupported: (providerId: string) => boolean
): string[] {
  const present = new Set(accounts.map((a) => a.providerId));
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const prov of providers) {
    if (!prov.enabled) continue;
    if (!present.has(prov.id)) continue;
    if (isUnsupported(prov.id)) continue;
    if (seen.has(prov.id)) continue;
    seen.add(prov.id);
    ids.push(prov.id);
  }
  return ids;
}

/** 偏好只保留当前仍存在的分类，去重；分类删掉后偏好不残留。 */
export function pruneChatFilterPrefs(
  prefs: ChatFilterPrefsLike,
  validIds: ReadonlySet<string>
): ChatFilterPrefsLike {
  const keep = (list: string[]) => {
    const seen = new Set<string>();
    return list.filter((id) => {
      if (id === "all" || !validIds.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  };
  return { order: keep(prefs.order), hidden: keep(prefs.hidden) };
}

/** 当前选中分类已被删掉（或从未存在）时回落到「全部」。 */
export function resolveDynamicChatFilter(
  selected: string,
  validIds: ReadonlySet<string>
): string {
  return selected === "all" || validIds.has(selected) ? selected : "all";
}
