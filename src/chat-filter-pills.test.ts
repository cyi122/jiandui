// @ts-ignore - @types/node not installed; test runs via tsc emit + node
import assert from "node:assert/strict";
import {
  dynamicChatFilterProviderIds,
  pruneChatFilterPrefs,
  resolveDynamicChatFilter,
} from "./chat-filter-pills";

const providers = [
  { id: "muse", enabled: true },
  { id: "instinct", enabled: true },
  { id: "grok", enabled: true },
  { id: "hark", enabled: true },
  { id: "off", enabled: false },
  { id: "legacy", enabled: true },
];
const unsupported = (id: string) => id === "legacy";

// 只添加了 Muse + Grok：只显示这两类，没添加的 Instinct/Hark 不出现。
{
  const accounts = [{ providerId: "grok" }, { providerId: "muse" }, { providerId: "muse" }];
  assert.deepEqual(dynamicChatFilterProviderIds(providers, accounts, unsupported), ["muse", "grok"]);
}
// 删除同步：Grok 账号删光，Grok 分类消失；全删光只剩「全部」（调用方恒加）。
{
  assert.deepEqual(
    dynamicChatFilterProviderIds(providers, [{ providerId: "muse" }], unsupported),
    ["muse"]
  );
  assert.deepEqual(dynamicChatFilterProviderIds(providers, [], unsupported), []);
}
// 停用/不支持的平台即使有账号也不出分类；未知 providerId 不臆造分类。
{
  const accounts = [{ providerId: "off" }, { providerId: "legacy" }, { providerId: "ghost" }];
  assert.deepEqual(dynamicChatFilterProviderIds(providers, accounts, unsupported), []);
}
// 偏好清理：删掉的分类从排序/隐藏里同步移除，重复项去重，all 不进偏好。
{
  const pruned = pruneChatFilterPrefs(
    { order: ["grok", "muse", "grok", "all"], hidden: ["instinct", "muse"] },
    new Set(["all", "group", "muse"])
  );
  assert.deepEqual(pruned, { order: ["muse"], hidden: ["muse"] });
}
// 选中分类被删 -> 回落全部；仍存在/全部保持不变。
{
  const valid = new Set(["all", "group", "muse", "external"]);
  assert.equal(resolveDynamicChatFilter("grok", valid), "all");
  assert.equal(resolveDynamicChatFilter("muse", valid), "muse");
  assert.equal(resolveDynamicChatFilter("all", valid), "all");
}
console.log("chat-filter-pills tests passed");
