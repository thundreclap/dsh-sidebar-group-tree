# dsh-sidebar-group-tree

> DSH 0.4 sidebar plugin — Workspace → group → Session, with archive/delete/refresh in place.
> DSH 0.4 侧栏插件 —— 工作区 → 分组 → 会话三级列表，归档/删除/刷新齐全。

[English](#english) · [中文](#中文)

---

## English

### What it is

`dsh-sidebar-group-tree` is a Web GUI plugin for **DeepSeek Harness 0.4.0-rc.1** that replaces the sidebar's
flat *Workspace → Session* browser with a three-level tree:

```
Workspace            (official workspace list, unchanged)
└─ group             (your own folders, per Workspace)
   └─ Session        (official sessions, with status, time, and actions)
```

Everything the official browser does stays available — this plugin only changes how the list is drawn and
where Sessions are grouped. The package name inside the repository is `dsh-sidebar-groups`.

### Why it exists

The stock sidebar lists every Session under its Workspace. Once a Workspace holds dozens of conversations
(preparation notes, framework notes, plugin debugging, different apps…) the list becomes a pile. This plugin
adds named groups inside each Workspace, keeps the official Workspace membership as the source of truth, and
adds the missing per-row actions (archive, unarchive, delete) without taking over any official service.

### Highlights

- **Non-invasive shadowing.** It registers a *lower-priority* occupant (`priority: -1`) of the single
  `sidebar.workspaces` slot. The official `ui-workspace` occupant stays registered at priority `0` and every
  official Host service keeps running (session store, Workspace registry, dialogs, directory flow). If this
  plugin throws while rendering or is disabled, DSH falls back to the official browser automatically.
  The official occupant's child slots stay declared while it is shadowed. This plugin mirrors the current
  winners of `sidebar.workspaces.header.action`, `sidebar.workspaces.directoryFlow`,
  `sidebar.session.row.leading` and `sidebar.session.row.trailing` into relay slots it declares itself, and
  renders the contributors' own components, inject faces and locales in its tree. Session and Workspace
  menus also append actions other plugins contribute through `ctx.contextMenus.resolve()`, so extensions
  such as *open in app* keep working.
- **Per-Workspace groups.** Groups belong to one Workspace; the same group name can exist in different
  Workspaces. Sessions keep their official Workspace membership — grouping never moves a Session between
  Workspaces.
- **Three kinds of rows.** Named groups, a **Ungrouped** bucket, and an **Archived** bucket (shown only while
  "show archived" is on). Empty buckets stay hidden.
- **Every action in the row menu.** Open, rename (inline editor), archive / unarchive, file into a group,
  remove from a group, and permanent delete (for unarchived Sessions the delete item is *Archive and delete
  permanently*).
- **Persisted view preference.** The "show archived" checkbox is stored in the group document
  (`preferences.showArchived`) and restored after a reload or an app restart.
- **Refresh without restarting.** The toolbar has two buttons: **⟳ refresh data** (asks the Host for a fresh
  Session list and re-reads the group document — no page reload) and **↻ reload page** (full reload, no need
  to quit and restart DeepSeek Harness).
- **Host-side document, not browser storage.** Groups are read/written through one exact Fetch route
  (`/api/sidebar-groups`) by a Host plugin, validated and written atomically to a JSON file under DSH_HOME.
  Nothing depends on `localStorage` or on the changing Web GUI port.
- **Safe failure modes.** A corrupt or unreadable document degrades to an empty document with warnings shown
  in the sidebar instead of breaking the browser; a refused delete explains the Host error code in Chinese/English.
- **Small and dependency-free.** No bundled React copy (uses the page's shared module table), no icon library,
  theme variables only, English and Chinese strings built in.

### Features in detail

#### Workspace rows
- Fold / unfold the Workspace.
- **＋** starts a new conversation in that Workspace (official create path).
- Create a group in that Workspace; names are trimmed, limited to 80 characters, and may not duplicate another
  group in the same Workspace.
- The row menu (⋯ or right click) offers **Archive all conversations**, **Edit workspace…** (official 0.4
  dialog: rename and add/remove folders), and **Delete workspace…** (registration only; Sessions and files stay).
  Third-party `workspace` context-menu actions (for example **Show in folder**) are appended before the final
  delete item.
- The toolbar **＋** opens the official directory flow (`sidebar.workspaces.directoryFlow`; it falls back to
  `uiWorkspace.pickDirectory()` when no flow occupant exists), adopts the chosen directory as a Workspace, and
  opens a new Session in it — the official add-workspace behavior.

#### Group rows
- Fold / unfold, with a live count of visible Sessions.
- Rename and delete from the group's **⋯** menu. Deleting a group never deletes Sessions: their assignments are
  dropped and they return to the Ungrouped bucket.
- Ungrouped files are auto-deleted when the last Session leaves them.

#### Session rows
- Status dot, title, and a relative timestamp (`刚刚 / 3 分钟前 / 2 小时前 / 5 天前`), localized through the
  official translator.
- Official row extensions: a clock mark from the schedule plugin (`sidebar.session.row.leading`) appears beside
  the status dot on idle, non-archived rows; a change-request glyph (`sidebar.session.row.trailing`) appears
  after the timestamp. Both render the contributors' own components.
- Hover **⋯** menu:
  - **Open** the conversation;
  - **Pin / unpin** the conversation;
  - **Rename conversation** — an inline input replaces the row; Enter/✓ saves through the official
    Session-title service, Esc/× cancels;
  - **Mark as read / unread** (shown when the reading-status service is ready);
  - **Fork conversation**;
  - **Copy conversation ID**;
  - **Archive** / **Unarchive** (archiving stops running work through the official archive path);
  - **File into "…"** for every group in that Workspace, plus **Remove from group**;
  - **Archive and delete permanently** (not archived yet) or **Permanent delete** (already archived).
    A confirm dialog explains that running work stops, the Session is archived first, then its log and cached
    state are removed — irreversible. Host refusals are mapped to readable messages:
    `session-missing` → already gone, refresh; `session-retained` / `session-active` → the Host still holds
    it (close it or restart DSH); `session-running` → a turn is still running; `not-archived` → retry shortly.
  - Below its own items the menu appends the actions other plugins contribute to the official `session` context
    menu (`ctx.contextMenus.resolve()`), e.g. **Open in…** grouped actions. Labels, disabled state, danger
    styling and callbacks come from the official registry; nested items are shown indented under their parent
    label. The official ui-workspace actions this plugin already reproduces (pin, rename, read-state, fork,
    copy id, archive) are filtered out to avoid duplicates.
- Titles can be filtered from the toolbar; filtering matches titles only and hides empty groups.
- **Right-click a Session row** to open the same menu as the `⋯` button (the browser menu is suppressed).
- **Pinned Sessions** show a small pin marker next to the title; every row-menu entry carries its own line icon.
- **Typography follows the General → font-size (正文) setting** through `--dsh-content-font-size-secondary`
  and `--dsh-content-font-delta`; the terminal font-size stepper only sizes terminal cells, by design.

#### Toolbar
- Filter input, "show archived" toggle (persisted), relayed `header.action` buttons (for example the exec-host
  "add a folder on another machine" button when that plugin is installed), refresh data, reload page.

#### Document API
- `GET /api/sidebar-groups` → `{ doc, warnings }`.
- `POST /api/sidebar-groups` with `{ groups, assignments, preferences, revision }` → validated, normalized,
  revision-bumped, written atomically.
- Limits and normalizations: request ≤ 256 KiB, ≤ 500 groups, ≤ 5000 assignments, group name ≤ 80 chars,
  ids are `[A-Za-z0-9_-]{1,80}`, Session ids are `[A-Za-z0-9][A-Za-z0-9._:-]{0,199}`, duplicate group names inside
  one Workspace are dropped, orphan assignments are dropped, unknown fields are ignored, warnings are returned.
- Corrupt JSON, a wrong version, or a non-object document falls back to the empty document instead of crashing.

### How it works

```
Browser (client plugin)                    Host (local bundle)
────────────────────────                   ────────────────────
sidebar.workspaces  priority -1  ───────►  exact Fetch route /api/sidebar-groups
  Workspace → group → Session             validate → normalize → revision + 1
        │                                 atomic write (tmp + rename)
        └─ GET doc on mount, POST on     <DSH_HOME>/dsh-sidebar-groups/groups.v1.json
           every mutation
```

The client keeps one in-memory copy of the document, applies group/user gestures optimistically, and persists
the whole document. Concurrent writers (e.g. another bridge plugin) are handled by reading the file fresh on
the Host before each save; the Host always returns the accepted document.

The relay slots mirror only the current **winners** of the four official slots named above; each mirror
re-registers the contributor's component, inject face, locale, id, order and label, and a `slots/changed`
listener keeps the relays in step with plugin load/unload and shadowing. Entries that declare child slots or
store seats are skipped.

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

`DSH_HOME` falls back to `~/.dsh` when the Host process does not expose the variable.

### Requirements

- DeepSeek Harness desktop **0.4.0-rc.1** (Web GUI). `engines.dsh: ^0.4.0-rc.1`.
- Built on the 0.4 Workspace model: a Workspace can own several folders, and the workspace **⋯** menu opens the
  official **Edit workspace…** dialog (`uiWorkspace.editProject`) for renaming and adding/removing folders.
  **Add workspace** (toolbar ＋) uses the official directory picker; **Delete workspace…** only removes the
  registration through `workspaces.delete`. Workspace and group rows also open their menu on right click.
- Permanent deletion (`POST /api/session.delete`, archived-only) delegates to the official
  **`workspaceRegistry.deleteSession`**: it stops and reserves the deletion set, removes the log and
  projection cache including subagent descendants, and clears archive/pin/workspace references. No companion
  bundle is required.
- Client services use the 0.4 colon key `uiSession:sessionStatus` (the dotted legacy key stays as fallback).

### Install

1. Clone or copy this folder onto the DSH machine.
2. Install it as a **local bundle** into the active DSH profile (Desktop **Plugins** page → install a bundle
   from a local folder / the profile's local-bundle install action).
3. Enable **dsh-sidebar-groups** in Plugins. The sidebar is replaced immediately; no app restart needed.
4. To revert, disable the plugin in Plugins — the official browser comes back.

### Limits

- Groups are per Workspace; there is no cross-Workspace drag and drop.
- The document is a single JSON file with a document-level revision; there is no merge UI for conflicting edits.
- The page holds an in-memory copy: if another process rewrites the file while the page is open, the page's next
  save wins until the next refresh (press ⟳).
- UI strings cover English and Chinese only.
- Only the four official sidebar slots above are relayed. `sidebar.session.row.hover` (hover-card sections),
  `sidebar.workspaces.session.row.action` (official hover quick buttons) and the legacy
  `sidebar.workspaces.session.menu.item` are not relayed yet.
- Relayed contributions mount through this plugin's own relay entries. A contributor that declares child slots
  or a store seat is skipped, and an enabled `__unstable_enable_client_isolation` stylesheet is not re-scoped for
  the relayed copy.
- Appended context-menu actions are presentation views resolved from the official registry; nested actions are
  drawn inline instead of as the official floating submenu, and only `session` and `workspace` targets are
  augmented.

### Tests

```powershell
node test/host.test.mjs && node test/delete.test.mjs && node test/client.test.mjs
# host 17: normalization, routes (groups/rename/pin/delete), atomic write, HTTP round-trip, DSH_HOME fallback
# delete 10: archived-only purge, missing/not-archived refusals, cascade, unsafe paths, HTTP contract
# client 13: registration, relay mirroring, context-menu filtering, tree building, filters, menus, preferences, theme tokens
```

### License

MIT © 2026 Cai Zixin

---

## 中文

### 是什么

`dsh-sidebar-group-tree` 是 **DeepSeek Harness 0.4.0-rc.1** 的 Web GUI 插件，把侧栏原本扁平的
「工作区 → 会话」浏览区换成三级结构：

```
工作区               （官方工作区列表，行为不变）
└─ 分组              （每个工作区自己的文件夹）
   └─ 会话           （官方会话，保留状态点、时间、操作）
```

官方侧栏该有的能力都还在——这个插件只改“列表怎么画、会话归到哪”，不接管任何官方服务。仓库里的包名
仍是 `dsh-sidebar-groups`。

### 为什么做

官方侧栏把会话平铺在工作区下。一个工作区攒到几十个会话（复习资料、框架笔记、插件排错、不同项目……）
就是一堆平铺条目。这个插件给每个工作区加命名分组，工作区归属仍以官方为准，同时补齐了行级缺失的操作
（归档、取消归档、删除），并且不抢任何官方服务。

### 核心亮点

- **非侵入式影射**：以 `priority: -1` 注册到单占位 `sidebar.workspaces`，官方 `ui-workspace` 的 occupant
  仍以 `priority: 0` 注册、所有官方 Host 服务（会话存储、工作区注册表、目录选择、弹窗）照常运行；本插件
  渲染出错或被停用，DSH 会自动回退到官方浏览区。
  官方 occupant 被子影射后其子槽声明仍然存在。本插件把 `sidebar.workspaces.header.action`、
  `sidebar.workspaces.directoryFlow`、`sidebar.session.row.leading`、`sidebar.session.row.trailing` 的当前
  贡献者镜像到本插件自己声明的中转槽中，按原样渲染贡献者的组件、inject 与 locale；会话/工作区菜单还会
  通过 `ctx.contextMenus.resolve()` 追加其它插件的菜单动作（子项以内联缩进分组显示），例如「在应用中打开」。
- **按工作区分组**：分组属于某一个工作区，同名分组可以出现在不同工作区；会话的官方工作区归属不变，
  归组不搬工作区。
- **三种行**：命名分组、**未分组**桶、**已归档**桶（只在打开“显示归档”时出现）；空桶不显示。
- **行菜单操作齐全**：打开、重命名（行内编辑器）、归档/取消归档、归入分组、移出分组、永久删除
  （未归档时显示为“归档并永久删除”）。
- **偏好持久化**：“显示归档”写进分组文档的 `preferences.showArchived`，刷新或重启应用后自动恢复。
- **树缓存**：树构建按依赖 memo（`React.useMemo`），开关菜单、行内重命名草稿、刷新状态这类渲染不会重算整棵树。
- **菜单表面**：行菜单背景用官方深色表面 token `--dsw-alias-bg-layer-2` + `--dsw-elevation-prominent`，和原生二级菜单一致。
- **不用重启应用**：工具栏两个按钮——**⟳ 刷新数据**（重新向 Host 拉会话列表并重读分组文档，不刷新页面）、
  **↻ 重新加载页面**（完整重载，不用退出再用 DSH）。
- **存在 Host 侧**：分组通过一条精确 Fetch 路由（`/api/sidebar-groups`）读写，由 Host 插件校验后原子写入
  `DSH_HOME` 下的 JSON 文件；不依赖 `localStorage`，也不受 Web GUI 端口每次变化的影响。
- **失败可控**：文档损坏/读不到时退化为空文档并在侧栏显示警告，而不是把浏览区弄崩；删除被拒时会按
  `session-missing / session-retained / session-running / not-archived` 给出中英文可读原因。
- **轻量、无依赖**：不打包 React（复用页面共享模块表），不引图标库，只用主题变量；内置中英文文案。

### 功能细节

#### 工作区行
- 折叠/展开。
- **＋** 在该工作区新建会话（走官方创建路径）。
- 新建分组；名称会去空格、限 80 字符，同一工作区内不允许重名。
- 行菜单（⋯ 或右键）提供 **归档全部会话**、**编辑工作区…**（官方 0.4 对话框：改名、增删文件夹）、
  **删除工作区…**（只移除注册，会话和文件保留）。
  菜单末尾（最终删除项之前）追加其它插件的 `workspace` 菜单动作（例如「在文件夹显示」）。
- 工具栏 **＋** 打开官方目录流程（`sidebar.workspaces.directoryFlow` 的自适应选择器；没有贡献者时回退到
  `uiWorkspace.pickDirectory()`），把选中的目录添加为工作区，并在其中打开一个新会话（与官方添加工作区一致）。

#### 分组行
- 折叠/展开，实时显示可见会话数。
- 分组 **⋯** 菜单：重命名、删除。删除分组**不会删会话**：归属被清掉，会话回到“未分组”。
- 未分组桶在最后一个会话移走后自动消失。

#### 会话行
- 状态点、标题、相对时间（`刚刚 / 3 分钟前 / 2 小时前 / 5 天前`），走官方翻译器本地化。
- 官方行扩展：非归档且空闲的会话在状态点旁显示日程插件的时钟标记（`sidebar.session.row.leading`），
  时间后显示 forge 插件的变更请求图标（`sidebar.session.row.trailing`）；两者直接渲染贡献者自己的组件。
- 悬停 **⋯** 菜单：
  - **打开** 会话；
  - **置顶 / 取消置顶**；
  - **重命名会话**：行内输入框替换原行，Enter/✓ 走官方会话标题服务保存，Esc/× 取消；
  - **标记为已读 / 未读**（阅读状态服务就绪时显示）；
  - **创建分支**；
  - **复制会话 ID**；
  - **归档 / 取消归档**（归档会通过官方路径停止正在运行的工作）；
  - 列出该工作区里每个分组的 **归入「…」**，以及 **移出分组**；
  - **归档并永久删除**（尚未归档）或 **永久删除**（已归档）。确认框会说明：先停止运行中的工作、归档，
    再删除日志与缓存，不可恢复。宿主拒绝时按错误码给出可读原因：`session-missing` → 会话已不存在，请刷新；
    `session-retained` / `session-active` → 宿主仍占用（关掉窗口或重启 DSH）；`session-running` → 还有回合在跑；
    `not-archived` → 稍后再试。
  - 菜单末尾追加其它插件通过官方 `session` contextMenus 贡献的动作（`ctx.contextMenus.resolve()`），
    例如「在应用中打开」及子项（以内联缩进列表显示）；标签、禁用态、危险样式和回调都来自官方注册表。
    本插件已复刻的官方 ui-workspace 动作（置顶/重命名/已读/分支/复制/归档）会被过滤掉，避免重复。
- 工具栏过滤只匹配标题；过滤后空分组不显示。
- **右键会话行**直接打开和 `⋯` 完全相同的菜单（屏蔽浏览器默认菜单）。
- **置顶会话**会在标题旁显示小图钉标记；行菜单每一项都带对应的线性图标。
- **字号跟随「设置 → 通用 → 正文字号」**：通过 `--dsh-content-font-size-secondary` /
  `--dsh-content-font-delta` 缩放；「终端字号」按设计只影响终端单元格，不控制侧栏。

#### 工具栏
- 标题过滤输入框、显示归档开关（持久化）、中转的 `header.action` 按钮（例如安装 exec-host 后出现的“添加主机”）、
  刷新数据、重新加载页面。

#### 文档接口
- `GET /api/sidebar-groups` → `{ doc, warnings }`。
- `POST /api/sidebar-groups`，body `{ groups, assignments, preferences, revision }` → 校验、归一化、
  revision + 1、原子写入。
- 限制与归一化：请求 ≤ 256 KiB，分组 ≤ 500 个，归属 ≤ 5000 条，分组名 ≤ 80 字符，id 为
  `[A-Za-z0-9_-]{1,80}`，会话 id 为 `[A-Za-z0-9][A-Za-z0-9._:-]{0,199}`；同一工作区重名分组丢弃、
  孤儿归属丢弃、未知字段忽略；返回 warnings。
- 损坏的 JSON、错误版本或非对象文档会退化为空文档，不会崩。

### 工作原理

```
浏览器（client 插件）                        Host（本地 bundle）
──────────────────────                      ──────────────────
sidebar.workspaces priority -1 ───────────► 精确 Fetch 路由 /api/sidebar-groups
  工作区 → 分组 → 会话                       校验 → 归一化 → revision + 1
        │                                   原子写（临时文件 + rename）
        └─ 挂载时 GET，每次改动 POST        <DSH_HOME>/dsh-sidebar-groups/groups.v1.json
```

客户端内存里保存一份完整文档，操作先乐观更新再整体持久化；每次保存前 Host 会重新读文件再写，避免和
其它写入方（例如 Cherry 桥接插件）互相覆盖，并返回最终接受的文档。

中转槽只镜像上面四个官方槽当前的**生效贡献者**：每条镜像重新注册贡献者的组件、inject、locale、id、order
与 label，并用 `slots/changed` 监听插件加载/卸载与影射变化；声明了子槽或 store 座的条目会被跳过。

### 数据

`<DSH_HOME>/dsh-sidebar-groups/groups.v1.json`：结构同上方英文示例（version / revision / groups /
assignments / preferences）。Host 进程没有 `DSH_HOME` 时回退到 `~/.dsh`。

### 依赖与兼容

- 需要 DeepSeek Harness 桌面端 **0.4.0-rc.1**（`engines.dsh: ^0.4.0-rc.1`）。
- 基于 0.4 的工作区模型：一个工作区可拥有多个文件夹；工作区 **⋯** 菜单里的 **编辑工作区…** 打开官方对话框
  （`uiWorkspace.editProject`）来改名和增删文件夹；工具栏 **＋** 用官方目录选择器添加工作区；
  **删除工作区…** 只经 `workspaces.delete` 移除注册。工作区行和分组行也支持右键打开菜单。
- “永久删除”（`POST /api/session.delete`，仅已归档）委托给官方的 **`workspaceRegistry.deleteSession`**：
  停止并预留删除集合、删除日志与投影缓存（含子智能体后代），再清除归档/置顶/工作区归属引用——不再需要单独的删除插件。
- 客户端服务使用 0.4 的冒号键 `uiSession:sessionStatus`（旧的 点号键保留为回退）。

### 安装

1. 把本目录克隆/复制到运行 DSH 的机器；
2. 作为**本地 bundle**装进当前 DSH profile（桌面「插件」页从本地目录安装 bundle，或用 profile 的本地
   bundle 安装动作）；
3. 在「插件」里启用 **dsh-sidebar-groups**，侧栏立刻替换，不需要重启应用；
4. 想恢复官方侧栏：在「插件」里停用即可。

### 边界

- 分组只存在于单个工作区内，不支持跨工作区拖拽；
- 单个 JSON 文档 + 文档级 revision，没有冲突合并 UI；
- 页面持有内存副本：其它进程在你开着页面时重写文件，页面下一次保存会覆盖，直到你点 ⟳ 刷新；
- UI 文案只有中英文。
- 只中继了上面四个官方侧栏槽；`sidebar.session.row.hover`（悬停卡片分段）、
  `sidebar.workspaces.session.row.action`（官方悬停快捷按钮）与旧的 `sidebar.workspaces.session.menu.item`
  尚未接入。
- 中继条目挂在本插件自己的槽位上；声明了子槽或 store 座的贡献者会被跳过，贡献者若开启了
  `__unstable_enable_client_isolation` 样式隔离，中继后的副本不会自动重新归属作用域。
- 追加的 contextMenus 动作只是官方注册表的展示视图；嵌套项以内联方式显示而非官方浮层子菜单，且只增强
  `session` / `workspace` 两类目标。

### 测试

```powershell
node test/host.test.mjs && node test/delete.test.mjs && node test/client.test.mjs
# host 17 项：归一化、路由（分组/重命名/置顶/删除）、原子写、HTTP 往返、DSH_HOME 回退
# delete 10 项：仅归档可删、缺失/未归档拒绝、级联、危险路径、HTTP 契约
# client 13 项：注册、中转镜像、菜单过滤、树构建、过滤、菜单定位、偏好、主题 token
```

### 许可证

MIT © 2026 Cai Zixin
