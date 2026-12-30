# dsh-sidebar-group-tree

> DSH 0.4 sidebar plugin — the official Workspace browser + per-Workspace named groups.
> DSH 0.4 侧栏插件 —— 官方工作区浏览区 + 每个工作区自己的命名分组。

[English](#english) · [中文](#中文)

---

## English

### What it is

`dsh-sidebar-group-tree` is a Web GUI plugin for **DeepSeek Harness 0.4** (package name `dsh-sidebar-groups`).
The sidebar is the **official `ui-workspace` Workspace browser**, taken as vendored source and built unchanged except for
one added layer: each Workspace can have named groups, so Sessions are shown as

```
Workspace            (official Workspace row)
└─ group             (your named group, per Workspace)
   └─ Session        (official Session row unchanged)
```

Everything the official browser provides comes from the official code: full-text Session search, view options (group by
Workspace / Workspace tree / flat, order by manual or recency, archived filter), drag reordering of Workspaces and
Sessions, hover cards, status dots, row quick actions, overflow (`+N more`), blank New-Session row, collapsed rail,
keyboard shortcuts, the shared context-menu popup, and all official extension slots. Groups are the only added UI:
a group document stored on the Host, group rows inside the official tree, group dialogs, and extra context-menu
actions.

### How it is built

- The official `@deepseek-ai/dsh-client-ui-workspace` client sidebar source (`WorkspaceBrowser`, `Rows`,
  `WorkspacePicker`, `tree`, `stores`, dialogs, CSS modules and tiny util modules) is vendored under
  [src/vendor](src/vendor). It is MIT-licensed; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the
  licence files in `src/vendor`.
- `scripts/build-client.mjs` bundles our source with **esbuild** into `lib/client.js`, using the same
  `window.__ModuleLoader__.load({ id, factory })` format as other client plugins. At runtime it only `require`s
  shared page modules (`react`, `react/jsx-runtime`, `@deepseek-ai/dsh-client-ui-primitives/client`,
  `@deepseek-ai/dsh-client-store`).
- Our entry (`src/client/index.tsx`) registers the vendored official browser at `priority: -1` on the single
  `sidebar.workspaces` slot, **reusing the official entry's inject face, view store and locale**. The official
  plugin stays loaded and keeps providing its overlays, dialogs, shortcuts and the view store; its occupant is
  shadowed. If this plugin is disabled, the official browser takes over automatically.
- The six official child slots (`directoryFlow`, `header.action`, `session.row.action`, `session.row.leading`,
  `session.row.trailing`, `session.row.hover`) are declared under our own relay slot names and mirrored from the
  official slot winners, so third-party contributions render in our tree unchanged.
- Menus are the official shared context-menu popup (`ctx.contextMenus`). Our additions are registered as
  contributions: new group, group rename/delete, assign/ungroup, and permanent Session delete. The official
  ui-workspace actions and other plugins' actions are therefore all present unchanged.
- Group rows and dialogs live in `src/client/GroupRows.tsx`, `src/client/GroupDialogs.tsx`,
  `src/client/GroupTree.tsx` (render wiring), `src/client/group-tree-core.js` (pure partition/count plan) and
  `src/client/groups.js` / `groups-core.js`; there is no custom stylesheet. Group rows reuse the official
  `Rows.module.css` row markup/classes and official chevron-down/right group-state icons (hover: official triangle arrow), plus context-menu icons; dialogs reuse the
  official `EditProjectDialog.module.css` name-input/error styles, `WorkspaceBrowser.module.css` delete-action
  class and the shared `Modal`/`Button` primitives. The edits inside the vendored official tree are limited to a
  small `SessionTree` call into `GroupTree` (group partition lives in our module now), group props/dialog mount
  and the relay slot names. See the diff comments in
  `src/vendor/ui-workspace/rows/WorkspaceBrowser.tsx`.

### Features

**Official features kept** (from the vendored official browser): full-text Session search with snippets and
highlights; view options menu (Workspace / Workspace tree / flat list, manual / recent order, archived filter with
show-all / archived-only); Workspace and Session drag reordering; Workspace add flow with the adaptive directory
picker; hover cards; statuses; row hover actions (pin, archive); overflow `+N more`; blank New-Session row; rail
mode; keyboard shortcuts; all official context menus and extension slots.

**Added by this plugin:**
- Named groups inside each Workspace. Same-name groups may exist in different Workspaces; Workspace membership is
  never changed by grouping.
- **New group** in the Workspace context menu (right click or `⋯`), with a name dialog; names are trimmed, limited
  to 80 characters, and unique inside one Workspace.
- **Rename** and **Delete group** in the group row's context menu (right click or `⋯`). Deleting a group never
  deletes Sessions; they move back to the Ungrouped bucket.
- **File into "…"** / **Remove from group** in the Session context menu. Sessions without a group appear under the
  fixed Ungrouped bucket whenever the Workspace has at least one named group.
- Group rows are collapsible and show official `IconChevronDownOutlineRegular` when open / `IconChevronRightOutlineRegular` when collapsed (the official hover triangle arrow still appears on hover); the collapsed state is local to the page (not persisted). Group rows follow the
  official Workspace expansion: collapsing a Workspace hides its group rows and Sessions (no empty groups), and
  expanding it shows them again. Selecting a Session never prevents collapsing its group: the current Session's
  group auto-expands only while it has no explicit collapse choice, and a reveal request forces it open.
- The group layer applies inside the official Workspace and Workspace-tree views. Flat view and search results
  stay exactly official (no group rows); sorting, archived filtering and Workspace expansion stay official, and
  Sessions inside a group follow the official order.
- **Permanent delete** in the Session context menu, through the official archive path plus the Host
  `POST /api/session.delete` route (archived-only; see `lib/index.js`). Refusals are shown as a notice with the
  mapped reason.
- The official View options menu has its own persisted archive filter; the old `showArchived` preference in
  the group document is no longer used by the UI.
- Group name dialog and deletion confirmation use the shared `Modal` / `Button` primitives with the official
  dialog input/error/delete-action CSS classes (same look as the official Edit workspace / rename dialogs).

### Data

`<DSH_HOME>/dsh-sidebar-groups/groups.v1.json`

```json
{
  "version": 1,
  "revision": 3,
  "groups": [
    { "id": "g-native", "workspaceId": "…", "name": "DSH 原生", "order": 1 },
    { "id": "g-cherry", "workspaceId": "…", "name": "Cherry Studio 调用", "order": 2 }
  ],
  "assignments": { "003e3daf-…": "g-cherry" },
  "preferences": { "showArchived": false }
}
```

Host routes (unchanged): `GET /api/sidebar-groups` → `{ ok, doc }`; `POST /api/sidebar-groups` with the whole
document → validated, normalized, revision-bumped, written atomically; `POST /api/session.rename`,
`POST /api/session.pin`, `POST /api/session.delete`. Limits: request ≤ 256 KiB, ≤ 500 groups, ≤ 5000
assignments, group/workspace/session id patterns as in `lib/index.js`, group name ≤ 80 chars, duplicate names in
one Workspace and orphan assignments dropped with warnings. `DSH_HOME` falls back to `~/.dsh`.

### Requirements

- DeepSeek Harness desktop **0.4.0-rc.1** or later (`engines.dsh: ^0.4.0-rc.1`; verified on 0.4.0-rc.2).
- The official `ui-workspace` and `context-menu` plugins must be loaded (they are part of the default 0.4
  profile). The official plugin keeps providing its dialogs, toast/overlay entries and the view store.
- Building/developing needs Node.js and pnpm (dev dependencies: esbuild, clsx, fuzzysort). The committed
  `lib/client.js` is the built artifact and is all the runtime loads.

### Install

1. Clone or copy this folder onto the DSH machine.
2. Install it as a local bundle in the active DSH profile (Plugins → install a bundle from a local folder).
3. Enable **dsh-sidebar-groups**. The sidebar switches immediately; no app restart needed. Disabling it restores
   the official browser.

### Development and tests

```powershell
pnpm install                      # esbuild / clsx / fuzzysort (dev only)
node scripts/build-client.mjs     # builds lib/client.js from src/client + src/vendor
node --test test                  # host 17 + delete 10 + client 11 = 38 tests
```

The client tests cover group document helpers, the custom group plan (counts, ungrouped bucket, collapsed
Workspace), the auto-expand/collapse policy, the group store (fetch-backed save/load/error paths), relay
mirroring of all six official slots, and the built bundle's shape/loader evaluation. Do not edit `lib/client.js`
by hand; edit `src/client` or the vendored source and rebuild. On a DSH upgrade, re-check the vendored official
source against the new `dsh-client-ui-workspace` package and update `src/vendor/ui-workspace`.

### Limits

- Groups live only in the Workspace and Workspace-tree views; flat view and search results are official and
  ungrouped. Sorting/archived filtering/order remain official.
- Session drag reordering works inside the same custom group (or the same Ungrouped bucket); it does not change
  group assignment. Use the Session menu's File into / Remove from group for that.
- Group collapse state is page-local; group document changes from another writer are not watched. Reload the
  page to pick up external writes. The page still wins on its next save (same host-side whole-document
  semantics as before).
- Group dialogs use the official dialog CSS and shared primitives, but their fields/flow (group name, delete
  confirmation) are this plugin's; Session rename and other official dialogs come from the official plugin.
- This plugin still needs its Host half (`lib/index.js`); the permanent-delete route is unchanged.

### License

MIT © 2026 Cai Zixin. Vendored official `@deepseek-ai/dsh-client-ui-workspace` and tiny util modules are MIT;
see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

## 中文

### 是什么

`dsh-sidebar-group-tree` 是 **DeepSeek Harness 0.4** 的 Web GUI 插件（包名 `dsh-sidebar-groups`）。侧栏主体是
**官方 `ui-workspace` 的工作区浏览区**：把官方源码 vendor 进本仓库后原样构建，只在其上叠加一层「工作区 →
命名分组 → 会话」的分组层：

```
工作区               （官方工作区行）
└─ 分组              （每个工作区自己的命名分组）
   └─ 会话           （官方会话行，不变）
```

官方的能力全部来自官方代码：会话全文搜索（带摘要与高亮）、视图选项（按工作区 / 工作区树 / 单列表，手动 /
最近排序，归档筛选）、工作区与会话拖拽排序、官方添加工作区流程、hover 卡片、状态点、行内快捷按钮、溢出
「展开其余 N 个会话」、空白新会话行、折叠成 rail、快捷键、官方共享右键菜单与全部官方扩展槽。插件只额外
提供分组：Host 侧分组文档、官方树里的分组行、分组对话框、归组相关的菜单动作。

### 实现方式

- 官方 `@deepseek-ai/dsh-client-ui-workspace` 客户端侧栏源码（`WorkspaceBrowser`、`Rows`、`WorkspacePicker`、
  `tree`、`stores`、对话框、CSS 模块与少量 util）vendor 在 [src/vendor](src/vendor)，MIT 许可（见
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 `src/vendor` 内的 LICENSE）。
- `scripts/build-client.mjs` 用 **esbuild** 把 `src/client` + `src/vendor` 打成 `lib/client.js`，格式仍是
  `window.__ModuleLoader__.load({ id, factory })`；运行时只 `require` 页面共享模块（`react`、
  `react/jsx-runtime`、`@deepseek-ai/dsh-client-ui-primitives/client`、`@deepseek-ai/dsh-client-store`）。
- 我们的入口（`src/client/index.tsx`）以 `priority: -1` 注册 vendored 官方浏览区到 `sidebar.workspaces`，
  **复用官方 entry 的 inject face、视图 store 与 locale**。官方插件仍处于 active，继续提供它的弹窗、overlay、
  快捷键与视图 store；其 occupant 被本插件影射。停用本插件后官方浏览区自动回来。
- 官方 6 个子槽（`directoryFlow`、`header.action`、`session.row.action`、`session.row.leading`、
  `session.row.trailing`、`session.row.hover`）用本插件自己声明的中转槽承接，并镜像官方槽当前的 winners，
  第三方贡献原样渲染。
- 菜单使用官方共享 popup（`ctx.contextMenus`）。本插件只注册自己的贡献项：新建分组、重命名/删除分组、
  归入/移出分组、永久删除会话。官方 ui-workspace 的动作和其它插件的动作全部原样出现。
- 分组行、对话框、分组文档 store 位于 `src/client/GroupRows.tsx`、`GroupDialogs.tsx`、`GroupTree.tsx`（渲染接线）、
  `group-tree-core.js`（纯分区/计数计划）、`groups.js` / `groups-core.js`，**没有自定义样式表**：分组行复用官方
  `Rows.module.css` 的行结构/类名与官方分组状态图标（展开 `IconChevronDownOutlineRegular` / 折叠 `IconChevronRightOutlineRegular`，悬停时官方三角箭头）及菜单图标；对话框复用官方 `EditProjectDialog.module.css` 的
  输入框/错误样式、`WorkspaceBrowser.module.css` 的删除按钮样式与共享 `Modal`/`Button`；对 vendored 官方树的改动
  已收敛为 `SessionTree` 里调用 `GroupTree` 的一小段接线、分组 props/对话框挂载与中转槽名，见
  `src/vendor/ui-workspace/rows/WorkspaceBrowser.tsx` 的注释。

### 功能

**保留的官方能力**：会话全文搜索（摘要/高亮）、视图选项（工作区/工作区树/单列表、手动或最近排序、归档
筛选：隐藏归档/全部对话/仅显示已归档）、工作区与会话拖拽排序、官方添加工作区流程（自适应目录选择器）、
hover 卡片、状态点、行内快捷按钮（置顶/归档）、「展开其余 N 个会话」、空白新会话行、rail、快捷键、官方菜单
与全部官方扩展槽。

**本插件新增**：
- 每个工作区内的命名分组；不同工作区可以有同名分组，归组不改变会话的工作区归属。
- 工作区菜单（右键或 `⋯`）里的 **新建分组**，带名称对话框；名称去空格、≤ 80 字符、同工作区不重名。
- 分组行菜单（右键或 `⋯`）里的 **重命名**、**删除分组**。删除分组不删会话，会话回到“未分组”。
- 会话菜单里的 **归入“…”** 与 **移出分组**。工作区只要定义了命名分组，未归属的会话就显示在固定的“未分组”
  桶里。
- 分组行可折叠/展开，展开显示官方 `IconChevronDownOutlineRegular`、折叠显示官方 `IconChevronRightOutlineRegular`（悬停时仍显示官方三角箭头）；折叠状态是页面本地状态，不持久化。分组行跟随官方 Workspace 展开状态：折叠工作区时
  分组行与会话一起隐藏（不再出现空分组 0 条），展开后恢复。选中会话不妨碍折叠其所在分组：当前会话的分组
  仅在没有显式折叠选择时自动展开，显式折叠会保留；只有 reveal 请求会强制展开。
- 分组层只作用于官方的“按工作区 / 按工作区树”视图；**单列表**和**搜索结果**完全保持官方行为（没有分组行）；
  排序、归档筛选、工作区展开仍由官方控制，分组内会话跟随官方顺序。
- 会话菜单里的 **永久删除**：先走官方归档路径，再调 Host 的 `POST /api/session.delete`（仅已归档，见
  `lib/index.js`）；拒绝时按错误码给出通知原因。
- 官方视图选项有自己持久化的归档筛选；分组文档里的 `showArchived` 旧偏好不再被界面使用。
- 分组名称对话框与删除确认使用共享的 `Modal` / `Button` 原语，并采用官方对话框的输入框/错误/删除按钮 CSS 类
  （与官方编辑工作区、重命名对话框同一外观）。

### 数据

路径与格式不变：`<DSH_HOME>/dsh-sidebar-groups/groups.v1.json`（version / revision / groups / assignments /
preferences），Host 路由不变：`GET /api/sidebar-groups`、`POST /api/sidebar-groups`（整份文档，校验归一化、
revision + 1、原子写）、`POST /api/session.rename`、`POST /api/session.pin`、`POST /api/session.delete`。
校验限制同 `lib/index.js`（≤ 256 KiB、≤ 500 组、≤ 5000 归属、组名 ≤ 80 字符、id 规则等）；`DSH_HOME` 缺失时
回退 `~/.dsh`。

### 依赖

- DeepSeek Harness 桌面端 **0.4.0-rc.1** 及以上（`engines.dsh: ^0.4.0-rc.1`，在 0.4.0-rc.2 上实测）。
- 需要官方 `ui-workspace` 与 `context-menu` 插件处于加载状态（0.4 默认 profile 自带）；官方插件继续提供弹窗、
  toast/overlay 与视图 store。
- 开发/构建需要 Node.js 与 pnpm（devDependencies：esbuild、clsx、fuzzysort）。运行时只加载提交的
  `lib/client.js`。

### 安装

1. 把本目录克隆/复制到运行 DSH 的机器；
2. 作为本地 bundle 装进当前 DSH profile（插件页从本地目录安装）；
3. 启用 **dsh-sidebar-groups**，侧栏立刻生效，无需重启；停用即恢复官方浏览区。

### 开发与测试

```powershell
pnpm install                      # 仅开发依赖：esbuild / clsx / fuzzysort
node scripts/build-client.mjs     # 从 src/client + src/vendor 生成 lib/client.js
node --test test                  # host 17 + delete 10 + client 11 = 38 项
```

客户端测试覆盖分组成员文档函数、分组分区计划（计数、未分组桶、折叠工作区）、自动展开/折叠策略、分组 store（基于
fetch 的保存/读取/失败路径）、6 个官方槽的中转移镜像，以及构建产物与 `__ModuleLoader__` 加载。**不要手改 `lib/client.js`**；改 `src/client` 或 vendored 源码后重新
构建。DSH 升级时对照新版 `dsh-client-ui-workspace` 更新 `src/vendor/ui-workspace`。

### 边界

- 分组只在“按工作区 / 按工作区树”视图里显示；单列表与搜索结果保持官方行为、不显示分组。
- 会话拖拽排序在同一分组（或同一个“未分组”桶）内有效，不改变归属；归组请用会话菜单里的归入/移出。
- 分组折叠状态是页面本地状态；不监听外部写入的分组文档，其它进程改写后请刷新页面；
  页面下一次保存仍会整份覆盖（Host 仍是整份文档语义）。
- 分组对话框的字段与流程（分组名、删除确认）属于本插件，但控件/样式使用官方对话框 CSS 与共享 primitives；
  会话重命名等其它官方对话框来自官方插件。
- 仍需本插件的 Host 半（`lib/index.js`）；永久删除路由语义不变。

### 许可证

MIT © 2026 Cai Zixin。vendored 的官方 `@deepseek-ai/dsh-client-ui-workspace` 与少量 util 模块同样是 MIT，
详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
