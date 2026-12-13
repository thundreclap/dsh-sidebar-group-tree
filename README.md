# dsh-sidebar-groups（侧栏三级分组）

## English

A DeepSeek Harness (DSH) 0.3.0-rc.1 Web GUI plugin that turns the sidebar's Workspace → Session browser into a three-level **Workspace → group → Session** tree. It shadows the shipped `sidebar.workspaces` occupant with a lower-priority registration, so the official `ui-workspace` services stay mounted; per-Workspace groups live in one Host-side JSON file, and the row menu offers open / archive / file-into-group / archive-and-delete / permanent-delete plus refresh controls.

把 DSH 官方侧栏的“工作区 → 会话”浏览区换成 **工作区 → 分组 → 会话** 三级列表，兼容 DSH `0.3.0-rc.1`。

## 它是怎么接进去的

DSH 的 `sidebar.workspaces` 是一个 **single slot**：多个注册按 priority 从低到高竞争同一个格子，**priority 最低的渲染**，同优先级会直接报错。官方 `ui-workspace` 用默认优先级 0 注册浏览区；本插件用 `priority: -1` 注册自己的浏览区，因此：

- 官方 `ui-workspace` 行**仍然加载**，`ctx.uiWorkspace`、`workspaces`、会话右键菜单等官方服务都还在；
- 只有它的**浏览器视图**被本插件影射（shadow）掉，换成三级列表。

## 功能

- 工作区行：折叠/展开、计数、悬停菜单（新建会话、新建分组）；
- 分组行（每个工作区各一套）：新建 / 重命名 / 删除 / 折叠、计数；
- 会话行：状态点、标题、相对时间、悬停“⋯”菜单（打开、归档/取消归档、归入分组、取消归组、永久删除）；
- 顶部：标题过滤、显示已归档开关、刷新分组数据。
- “显示已归档”的选择会存进分组文档（`preferences.showArchived`），重启后自动恢复。
- 顶部工具栏右侧两个小按钮：**⟳ 刷新数据**（重新拉取 Host 会话列表 + 重读分组文件，不重载页面）、**↻ 重新加载页面**（等价于浏览器刷新，不用重启应用；插件相关改动通常按一下这个就够）。

分组归属存于 `<DSH_HOME>/dsh-sidebar-groups/groups.v1.json`（Host 精确 Fetch 路由 `/api/sidebar-groups`，GET/POST，校验 + 原子写）。归档/置顶/新建会话/删除仍走官方 Host 服务；删除用的是 `dsh-session-delete` 的 `/api/session.delete` 路由（若没装该插件，菜单项会提示而不会损坏数据）。

## 已知边界

- 接管视图意味着**官方浏览区的子槽位不渲染**（行尾 action、schedule 时钟标记等外部注入的行装饰不会出现）；工作区树形嵌套、拖拽排序、搜索、批量操作这些官方交互也未实现。
- 折叠状态只保存在当前页面内存里，刷新后展开。
- 分组是查看层数据：不移动文件、不改会话工作区、不碰会话日志；删组只清归属。
- 渲染异常时浏览区为空（槽位条目崩溃会 abdicate），停用插件立即恢复官方浏览区。

## 卸载

Plugins 页停用/移除 `dsh-sidebar-groups` 即可恢复官方浏览区；分组 JSON 保留，重新启用后恢复。
