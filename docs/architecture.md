# Spark Lance 架构与领域设计总览

> 规范术语定义见 [GLOSSARY.md](../GLOSSARY.md)，关键权衡见 [docs/adr/](./adr/0001-protocol-first-agent-integration.md)。

## 1. 领域分层总览

```text
Project（本地工作区，支持多根目录有序列表）
  └── Session（任务工作区，含 Draft / Active / Archived 生命周期；支持无 Project 的 Scratch Session）
        ├── 工作区上下文：主 cwd、附加根目录、Worktree 路径与分支（首条消息后锁定）
        ├── 运行态指示：idle | running | awaiting_approval | error | unread
        └── Tiling 布局树（2D 平铺面板）
              ├── Primary Chat（每 Session 固定 1 个，不可单独关闭）
              ├── Side Chat（可多开，默认空白上下文，可自由关闭）
              ├── Diff（单 Session 内单例，多仓库时按仓库分组）
              └── Terminal（单 Session 内单例，内部支持多 Tab）
```

---

## 2. 核心业务规则

### 2.1 多根目录 Project 与 Worktree 策略

- **多根目录 Project（[ADR-0002](./adr/0002-multi-root-projects.md)）**：
  - 一个 `Project` 持有有序的本地根目录列表 `roots[]`。
  - 启动 Agent 或新建 `Terminal` Tab 时，默认以**第 1 个根目录**作为主 `cwd`，其余根目录作为附加工作区目录传给外部 Agent。
  - 多根目录 Project 下**不显示 Worktree / Branch 选择 UI**，所有 Session 直接在本地目录运行。
- **单仓库 Project 的 Worktree 隔离（[ADR-0003](./adr/0003-session-scoped-worktree-lock.md)）**：
  - 仅当 Project 只有 1 个根目录且为 Git 仓库时，在 `Draft Session` 阶段提供 `Local` / `Worktree` 模式及基准分支选择器。
  - 发出第 1 条消息后立即创建托管 Worktree 并置 `envLocked = true`，后续禁止在同一 Session 内切换目录。
  - 新建的托管 worktree 位于 `<spark-lance-home>/worktrees/<sessionId>/<repoName>`。macOS 写入 `.metadata_never_index` 禁止 Spotlight 索引。worktree 检出命名分支 `spark/<slug>`。
  - 归档或删除 Session 时执行安全检查：若存在未提交改动或未合并提交，弹窗提示用户选择“保留 Worktree”或“强制清理”。

Spark Lance home 默认为 `~/.sparklance`，可在启动应用前通过 `SPARK_LANCE_HOME` 指定其他目录。`tools/` 是应用管理的工具目录，`worktrees/` 存放新建的托管 worktree。用户偏好保存在 `settings.json`，详见[配置文件与恢复](./settings.md)。项目和会话数据库、窗口状态、Provider 加密密钥和已确认的启动配置指纹保留在 Electron 的 `userData` 目录。已有 worktree 仍按会话记录中的原路径访问。

### 2.2 Draft、归档与删除语义

- **空 `Draft Session` 不落库**：新建但未发出首条消息、且未手动重命名或调整面板布局的 Draft 仅存在于内存；切走或退出应用时自动丢弃。
- **归档（Archive）**：停止该 Session 的活跃 Agent 流与 Terminal PTY 进程，按上述规则处理 Worktree，同时保留 SQLite 中的消息历史与布局记录，支持随时恢复查看。
- **删除 Project**：不删除磁盘上的任何代码目录；历史 Session 通过外键 `ON DELETE SET NULL` 降级保留为无所属 Project 的记录。

### 2.3 Panel 基数与跨面板联动（[ADR-0005](./adr/0005-singleton-tool-panels.md)）

| Panel 类型     | 单 Session 基数    | 可关闭 | 上下文与联动规则                                                                                                                |
| :------------- | :----------------- | :----- | :------------------------------------------------------------------------------------------------------------------------------ |
| `Primary Chat` | 固定 1 个          | 否     | 决定 Session 默认标题，承载主线对话                                                                                             |
| `Side Chat`    | 多例               | 是     | 默认空白对话历史，仅共享当前 Session 的工作目录 / Worktree                                                                      |
| `Diff`         | 单例               | 是     | 监听 Session 工作目录变更（多根目录按仓库分组）；点击文件/行号插入引用到当前活跃 Chat 输入框；重复触发“打开 Diff”时聚焦已有面板 |
| `Terminal`     | 单例（内部多 Tab） | 是     | 新建 Tab 默认落在主 `cwd`，支持在面板内切换 Project 的任意根目录；重复触发“打开 Terminal”时聚焦已有面板                         |

### 2.4 侧边栏状态指示

- 每个 Session 行展示轻量运行态：`idle`、`running`、`awaiting_approval`（等用户审批命令，高优高亮）、`error`、`unread`（后台跑完且用户尚未切过去查看）。

---

## 3. SQLite 数据模型草案（[ADR-0004](./adr/0004-sqlite-local-persistence.md)）

聊天界面和原生 Agent 会话分别恢复。主进程将每轮提问与回复写入 `session_messages`，按 Session 和 Panel 读取。刷新窗口时，渲染进程先接收历史记录，再继续接收当前回复的增量事件。审批请求只在活跃请求期间有效。

回复快照的 `version: 2` 用 `parts[]` 记录正文、思考、工具、计划和审批的出现顺序。相邻且消息 ID 相同的文本增量合并，工具按本轮的 `toolCallId` 原位更新，审批按 `requestId` 独立处理。只有主进程中活跃的请求可以操作。磁盘快照会关闭未完成的审批，旧格式按原界面的思考、工具、正文顺序读取。Chat 和 Side Chat 共用同一套展示逻辑，按面板分别维护阅读位置和展开状态。

Harness 管理原生上下文。主进程通过 `agent_sessions` 记录可恢复的 ACP 会话 ID。重新连接时，按适配器声明的能力优先使用 `session/resume`，其次使用 `session/load`。加载阶段的历史回放不重复写入聊天界面。两项能力都缺失时，重启后仍可查看本地记录，后续提问会创建新上下文。

```sql
CREATE TABLE projects (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  default_env_mode TEXT NOT NULL DEFAULT 'local', -- 'local' | 'worktree'
  position         INTEGER NOT NULL,
  created_at_ms    INTEGER NOT NULL,
  updated_at_ms    INTEGER NOT NULL,
  archived_at_ms   INTEGER
);

CREATE TABLE project_roots (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,
  path       TEXT NOT NULL,
  PRIMARY KEY (project_id, position)
);

CREATE TABLE sessions (
  id             TEXT PRIMARY KEY,
  project_id     TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title          TEXT NOT NULL,
  env_mode       TEXT NOT NULL DEFAULT 'local',   -- 'local' | 'worktree'
  env_locked     INTEGER NOT NULL DEFAULT 0,
  cwd            TEXT,                            -- Scratch Session 为 NULL
  worktree_path  TEXT,
  branch         TEXT,
  layout_json    TEXT NOT NULL,                   -- 序列化 TilingNode 与面板注册表实例
  active_panel_id TEXT NOT NULL,
  created_at_ms  INTEGER NOT NULL,
  updated_at_ms  INTEGER NOT NULL,
  archived_at_ms INTEGER
);

CREATE TABLE session_messages (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  panel_id    TEXT NOT NULL,                      -- 关联 Primary Chat 或某个 Side Chat
  role        TEXT NOT NULL,                      -- 'user' | 'assistant' | 'system'
  content     TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE TABLE agent_sessions (
  session_id     TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  panel_id       TEXT NOT NULL,
  provider_id    TEXT NOT NULL,
  cwd            TEXT NOT NULL,
  acp_session_id TEXT NOT NULL,
  PRIMARY KEY (session_id, panel_id, provider_id, cwd)
);
```

---

## 4. 进程边界（`src/shared/contract.ts`）

- **Main 进程**：
  - 持有 SQLite 连接与版本化迁移；
  - 负责原生目录选择弹窗（`dialog.showOpenDialog`）、Git 信息读取与 `WorktreeManager`；
  - 负责外部 Coding Agent 协议适配器（ACP / CLI Bridge）与流式取消、命令审批转发；
  - 负责 `Terminal` PTY 生命周期管理与文件变更 / Git Diff 监听。
- **Renderer 进程**：
  - 侧边栏两级树（`Scratch` + `Project → Session`）及状态徽标；
  - `SessionProvider` 注入当前 Session 的 `cwd`、`roots`、`envLocked` 与活跃 Chat 引用回调；
  - 复用 `lib/tiling` 渲染 2D 平铺网格与 `workbench-panel-registry.ts`（扩展 `singleton` 与 `closable` 约束）。

---

## 5. 三阶段实施路线

1. **阶段 1：骨架与本地持久化**
   - 主进程接入 SQLite + 迁移、`dialog.showOpenDialog` 选目录、扩展 `contract.ts`。
   - 侧边栏从扁平 `Tab` 升级为 `Scratch` + `Project → Session`（先仅跑 `local` 模式），接入内存态 `Draft Session` 与持久化 `TilingNode`。
2. **阶段 2：单仓库 Worktree 隔离**
   - 主进程实现 `WorktreeManager`（托管路径、`.metadata_never_index`、`spark/<slug>` 分支、脏检查）。
   - Draft Composer 增加 `Local / Worktree` + 分支选择器与首轮锁定交互。
3. **阶段 3：工具面板与协议接入**
   - 扩展 `panelRegistry` 上线单例 `Diff`（多仓分组 + 代码引用）与单例多 Tab `Terminal`。
   - 接入外部 Agent 协议（ACP / CLI Bridge），打通命令审批与后台 Session 状态提醒。
