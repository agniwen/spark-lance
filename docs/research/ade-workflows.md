# 从并行任务到验收改动

2026-12-13

**先让用户知道哪个 Session 在等自己，再让用户看清这一轮改了什么。** 这两步决定了用户能否放心切换任务。测试和提交已有 Terminal 可用，可以稍后补专门的操作入口。

## 第一优先级

### 哪个任务需要我处理

[未读状态](../../src/renderer/src/components/page/sessions/chat-unread.tsx)按对话面板独立记录。只要 Primary Chat 或任意 Side Chat 还有未读回复，侧栏就显示一个蓝点，不显示数量。悬停会话行时，归档按钮在原位替换蓝点，移开后恢复。

[侧栏待办](../../src/renderer/src/components/page/sessions/sessions-workspace.tsx#L209-L216)目前只标出待回答的问题。下一步应单独汇总需要审批和必须回答的请求，让用户能从其他 Session 直达原 Panel，处理后再查看下一项。仅当请求在当前窗口不可见时发[桌面通知](https://zed.dev/docs/ai/agent-panel#get-notified)。

### 这一轮改了什么

[聊天记录](../../src/renderer/src/components/page/sessions/chat-activity.tsx#L20-L61)可展示单次工具返回的修改，[工作区 Diff](../../src/main/git.ts#L189-L225)只展示未提交的变化。如果 Agent 已提交，工作区干净也可能有代码待审。

在每个仓库记录[每轮开始和结束时的快照](https://github.com/egoist/waku/blob/10bcd728c9b2f07d664cfece3c8c870d3418ddd2/crates/waku-core/src/checkpoint.rs#L38-L118)。Diff 支持切换[本轮、未提交和相对基准分支的改动](https://github.com/pingdotgg/t3code/blob/5c02dd6482a79deddaeed20b3cec47375a15ae05/docs/user/diffs.md#diff-pane)。多个 Panel 同时写入时标明时间范围，避免把全部变化归给某个 Agent。

[Cite](../../src/renderer/src/components/page/sessions/session-diff-pane.tsx#L395-L398) 目前只插入相对路径。让用户选中代码行，带上仓库、路径和原文，把多处[批注](https://github.com/pingdotgg/t3code/blob/5c02dd6482a79deddaeed20b3cec47375a15ae05/docs/user/diffs.md#inline-review-comments)一起发回指定 Chat。先支持只读审阅，再做[逐块撤回](https://zed.dev/docs/ai/agent-panel#reviewing-changes)。撤回前检查后续编辑，遇到冲突保留现场。

## 第二优先级

- **复现问题。** [输入框](../../src/renderer/src/components/page/sessions/chat-composer.tsx)目前发送文本。增加[文件搜索、终端选区和截图](https://zed.dev/docs/ai/agent-panel#adding-context)，按实际能力开放图片输入。
- **接续已有任务。** 当前可以[恢复已绑定的会话](../../src/main/acp/manager.ts#L1175-L1203)。增加会话全文搜索、[导入 CLI 对话和发现原生命令](https://github.com/egoist/waku/blob/main/CHANGELOG.md#0116)。对 Codex、Antigravity、Claude Code、Grok、Pi 和 OpenCode 分别检查列举、读取历史和续聊能力。只能读取历史时明确标成只读。
- **验证与交付。** 在现有 [Terminal 和 Git 接口](../../src/shared/contract.ts#L400-L434)上增加[项目脚本](https://github.com/pingdotgg/t3code/blob/5c02dd6482a79deddaeed20b3cec47375a15ae05/docs/user/t3-json.md)。在当前 Worktree 重跑测试，保存命令、退出码和失败输出。通过后按仓库选择提交内容、推送并[创建 PR、跟踪检查](https://github.com/pingdotgg/t3code/blob/5c02dd6482a79deddaeed20b3cec47375a15ae05/docs/user/source-control.md#create-review-and-merge-pull-requests)，让失败结果能直接发回原 Chat。

## 多方案对比

[Side Chat](../architecture.md#L44) 与主对话共享工作目录，适合讨论和复核。需要两个 Agent 独立实现时，[为同一任务创建独立的 Worktree](https://t3.codes/docs/thread-sidebar)，每个方案从同一组基准提交开始，使用相同的验收脚本。并排展示改动和测试结果，由用户选择合入哪个方案。等分轮审阅和测试结果可用后再做这一步。
