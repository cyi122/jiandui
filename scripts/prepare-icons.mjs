// 舰队图标以 base64 文本入库（连接器推不了二进制）。
// 构建前解码并生成三端各尺寸图标，避免安卓/Windows 带旧图标。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const b64Path = join(root, "src-tauri/icons/icon.png.b64");
if (!existsSync(b64Path)) process.exit(0);

const png = Buffer.from(readFileSync(b64Path, "utf8").trim(), "base64");
const pngPath = join(root, "src-tauri/icons/icon.png");
writeFileSync(pngPath, png);

const tauriBin = join(root, "node_modules/.bin", process.platform === "win32" ? "tauri.cmd" : "tauri");
if (existsSync(tauriBin)) {
  execFileSync(tauriBin, ["icon", pngPath], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  console.log("[prepare-icons] generated platform icons from icon.png.b64");
} else {
  console.warn("[prepare-icons] tauri CLI not found, only decoded icon.png");
}

// 安卓自适应图标只显示前景中央约 2/3，源图本身又带白边，
// 直接用 tauri 生成的前景会让气泡缩成一小团（6X 实机确认）。
// 负 inset 把前景放大 1.25 倍，气泡占满图标，白底仍铺满。
const adaptiveIconPath = join(
  root,
  "src-tauri/icons/android/mipmap-anydpi-v26/ic_launcher.xml",
);
writeFileSync(
  adaptiveIconPath,
  `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <foreground>
    <inset android:drawable="@mipmap/ic_launcher_foreground" android:inset="-12%" />
  </foreground>
  <background android:drawable="@color/ic_launcher_background" />
</adaptive-icon>
`,
);
