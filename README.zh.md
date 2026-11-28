# mdv — 文集 markdown viewer

Mithril + [MiniGFM](https://github.com/OblivionOcean/MiniGFM)，Omarchy 风格深色主题，引用块仿 TDesktop。
第一阶段：md 渲染组件 + 配色 + 剪贴板采集。（MDI 平铺 / nav pill 留到下一阶段。）

[English](README.md)

## 从 Telegram Desktop 采集消息

```sh
T_ME=https://t.me/dsuse/23927 ./tools/clip.mjs & ./tools/tg-copy.sh; kill %1
```

选择 index.json.NAV_LOGOS: https://icones.js.org/collection/fa-brands

鼠标悬停在 TG 消息上按 **Ctrl+D**。`tg-copy.sh`（keyd **临时**绑定）会右键，并用 `↓×N` + 回车依次选第 6 项（复制链接）、
第 5 项（复制文本）。`clip.mjs` 用 `wl-paste --watch` 监听剪贴板并落盘：

1. 复制到 `t.me/…/ID` 链接时，把 ID 记为"待用"，10 秒内有效；
2. 下一条复制的 text/html 转成 md（TG 消息头 `[日期] 作者…` / `> 回复` / `[ N 张图片 ]` 丢弃，blockquote → `<details>`）。
   必须有**标题**，否则忽略：
   - 第一行含 `《书名::分类》`（行内任意位置）→ **整行移除**（标题行之前可有纯 `#tag` 行，保留在正文）；或
   - 文尾有 `##书名::分类`（`##` 后接非空白）→ 移除该标记。
   `::分类` 可省略（缺省 `all`）。存到 `doc/<分类>/<书名>.md`，同名覆盖。
3. 标签**同行**写在正文开头：`#id:ID #pic:N 正文…`（N = 消息图片数；正文以引用/列表/标题等块开头时才另起一行）。
4. **退出时**（Ctrl-C / `kill`）统一生成 `doc/index.json`，格式平铺：`{"T_ME":"https://t.me/dsuse/{id}", "all":[书名…], "杂谈":[…]}`——字符串值是配置变量（环境变量，目前是 `T_ME` = 示例链接或带 `{id}` 的模板），数组值是分类。新文档在下次退出后才出现在 viewer 里。

准备 / 注意

- `sudo usermod -aG keyd $USER`（重新登录），或用 sudo 运行。需要 `keyd` ≥ 2.4、`wl-clipboard`、`node` ≥ 20。
- 菜单序号：`LINK=6 TEXT=5 ./tools/tg-copy.sh`；换键：`./tools/tg-copy.sh control.f9`。
- **Ctrl-C 与 `( a & b )`：** `( … )` 子 shell 里放后台的命令会忽略 SIGINT，所以 `(tg-copy & clip)` 下 Ctrl-C 只会停掉
  `clip.mjs`，keyd 绑定会留着。请用上面的写法（`tg-copy.sh` 在前台，`clip.mjs` 作为 job）。若已残留：`keyd bind reset`。
- 绑定期间所有窗口的 Ctrl+D 都被占用（终端的 EOF 也是）。

## 查看

```sh
python3 -m http.server 8765      # ES module + fetch 需要 http，不能 file://
# http://localhost:8765/?doc=all/c3&theme=gruvbox      （右上角月亮图标：主题 select）
```

- **主题**（取自 `~/.local/share/omarchy/themes/*/colors.toml`，见 `src/themes.css`）：深色 `ristretto`（默认）、`tokyo-night`、`gruvbox`、`osaka-jade`；浅色 `rose-pine`、`flexoki-light`。右上角月亮图标选择，选择会被记住（`localStorage`），`?theme=` 仅临时覆盖。
- **Nav**：每篇文档一个 pill（`?doc=<分类>/<书名>`），按分类标签分组。在 nav 上滚轮 = 上一篇 / 下一篇；拖动底边按“行”调高度（双击恢复 1 行；会记住）。尾部显示 **余下N项**（看不到的 pill 数），点击展开 / 收起（带动画，最高 60vh）。
- **搜索**：`Ctrl K` 聚焦搜索框，用 `<datalist>` 补齐标题；回车打开完全匹配或第一个部分匹配。
- `<details>` = 可折叠引用：超过 4 行才折叠（渐隐 + chevron），展开和收起都有动画；展开后仅增加 ≤3 行则默认展开，更长则默认折叠（计入 TLDR 计数）；带 `open` 则默认展开；`<summary>` 作为标题。
- **TLDR**（收起前的 pill）：`TLDR:N 隐去长段` 隐去页面中 N 个已折叠长块的正文（标题与箭头保留）；默认关闭，记住选择（`localStorage` `mdv.tldr`）；默认展开的块豁免。
- `#tag`、`#id:123`、`#pic:3` 渲染成 pill；`#id:N` 链接到 `T_ME`。`#q:N`（被引用消息 id）是 pill，点击打开第一个标签为 `#id:N` 的那篇文档（等同 nav pill）；没收录该文档时变暗，点击改为经 `T_ME` 打开 Telegram 消息。`?T_ME=https://t.me/dsuse/23927` 可覆盖配置。
- `src/md.js`：`m(MdView, {src})`。示例文档：`doc/all/c3…c6.md`。
