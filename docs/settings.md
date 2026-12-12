# 配置文件与恢复

在 Settings 右上角的 `{}` 菜单选择 **Open Settings Folder**，用编辑器打开目录中的 `settings.json`。选择 **Reload Settings** 可以重新读取磁盘内容。默认路径为 `~/.sparklance/settings.json`，也可以在启动前设置 `SPARK_LANCE_HOME`。

## 配置示例

使用 UTF-8 标准 JSON，不支持注释或尾随逗号。相邻的 `settings.schema.json` 由应用自动生成。保留 `$schema` 字段可以在支持 JSON Schema 的编辑器里获得补全和错误提示。

```json
{
  "$schema": "./settings.schema.json",
  "appearance": {
    "theme": "dark"
  },
  "chat": {
    "followUpBehavior": "queue"
  },
  "shortcuts": {
    "toggleSidebar": ["Mod+B", "Mod+Shift+J"],
    "archiveSession": []
  },
  "providers": {
    "defaultProviderId": "codex",
    "overrides": {
      "codex": {
        "accent": "blue",
        "environment": [{ "name": "LANG", "value": "en_US.UTF-8" }]
      }
    }
  }
}
```

- 省略字段会使用内置默认值。主题支持 `system`、`light` 和 `dark`。发送方式默认使用 Enter，开启 `submitWithModEnter` 后用 Mod+Enter 发送。
- 回复过程中，`chat.followUpBehavior` 默认为 `queue`（排队），也可设为 `steer`（引导当前回复）。`shortcuts.submitMessage` 执行默认操作，`shortcuts.submitAlternate` 执行另一种操作。默认按键分别为 Enter 和 Mod+Enter，Shift+Enter 换行。未在回复时，默认的 Mod+Enter 仍可换行。开启 `submitWithModEnter` 后分别为 Mod+Enter 和 Mod+Shift+Enter，Enter 也可换行。
- 快捷键数组替换对应操作的整组默认绑定。空数组禁用该操作的快捷键。Mod 在 macOS 上表示 Command，在其他平台表示 Control。相同操作的等价按键只显示一次。不同操作的快捷键在作用范围重叠时不能冲突。
- 自定义发送和换行键的优先级高于 General 中的发送偏好。交换按键时应一起修改涉及的 `submitMessage`、`submitAlternate` 和 `insertLineBreak`，以免与另一项默认值冲突。
- `providers.overrides` 的每个条目代表已添加的 Provider。支持 `codex`、`claude`、`grok`、`pi`、`opencode` 和 `antigravity`。后两者默认分别启动本地的 `opencode acp` 和 `agy acp`。默认 Provider 必须存在且启用。添加条目不会自动安装工具或登录账号。
- 可设置 `enabled`、`displayName`、`accent`、`customCommand`、`customArgs`、`models` 和 `environment`。启动参数使用字符串数组。模型偏好包含 `id`、`favorite` 和 `hidden`。

## 本机密钥与启动确认

在 Providers 的 Environment 页录入密钥并标为 Secret。文件中仅保留类似 `{"name": "API_KEY", "secret": true}` 的引用，按 Provider 和变量名查找本机加密值。普通环境变量、启动参数和备份中的原始文本均可见，请勿在这些位置填写密钥。迁移到其他设备时需要重新添加本机密钥。若缺少对应的密钥，请先移除失效的引用，保存文件后通过界面重新录入。

外部改动引入未确认的自定义命令、参数或环境变量时，整份新配置会暂缓生效。先检查文件中的实际内容，确认来源可信后再使用 **Apply changes**。配置获准前，应用不会用新的启动参数检测版本或启动 Provider。已运行的会话不会因编辑配置被强制中断。

## 校验与恢复

| 情况                   | 行为                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| 首次启动且无配置       | 从当前应用的旧偏好和 `userData/acp-settings.json` 导入。已存在的配置文件优先，旧数据保留。 |
| 通过界面修改           | 主进程完成校验后写入同目录临时文件，再原子替换目标文件。                                   |
| 外部编辑保存           | 监听文件变化并防抖，整份校验通过后同时应用，更新 `settings.last-good.json`。               |
| 语法、类型或快捷键冲突 | 保留原文件，暂停界面写入，继续使用上一次有效配置。修正保存后自动恢复。                     |
| 启动时文件损坏         | 校验最近有效副本。如果副本不可用或需要重新确认，使用内置默认值。                           |
| 未识别字段             | 显示警告，保留字段，忽略其运行效果。                                                       |
| 文件已被其他编辑器修改 | 拒绝过时的保存操作。检查新值后再操作，Provider 编辑窗口需重新打开。                        |
| 删除配置文件           | 重新生成默认配置。要回到上一份有效内容，请先使用恢复功能。                                 |

**Restore Last Valid** 可以在加载失败或等待确认时恢复上一次有效配置。**Restore Defaults** 将配置恢复为默认值。两种操作都会先将现有文件另存为 `settings.backup-*.json`，不会删除项目、聊天历史或归档。加密值和启动确认信息独立保存在本机，复制 JSON 文件不会转移这些内容。

主题、发送偏好、快捷键与 Provider 由主进程的 `SettingsStore` 统一管理。界面通过 oRPC 读取快照、提交修改和接收变更通知。窗口位置、侧栏折叠状态、当前选择的 Provider、会话布局和归档记录仍属于本机运行状态或工作区数据。
