# PluralPier

**退款申请的截止时间从提前 48 小时改成了提前 2 小时。其他语言同步了吗？**

[在线审校台](https://cobalt-otter.github.io/pluralpier/) · [单文件离线版](https://github.com/cobalt-otter/pluralpier/releases/latest/download/pluralpier.html) · [命令行工具](https://github.com/cobalt-otter/pluralpier/releases/latest/download/pluralpier.mjs) · [English](README.md)

PluralPier 同时对照旧版原文、当前原文和一个语种的译文，找出原文已改而译文仍需确认的条目。浏览器、命令行和持续集成都使用同一套检查规则。无需账号、数据库或在线翻译服务。

[![艺术节购票页面的中英审校示例。原文对比高亮了 48 和 2，中文仍写着提前 48 小时](docs/workbench.zh-CN.png)](https://cobalt-otter.github.io/pluralpier/)

## 试一次真实的审校流程

1. 打开[艺术节示例](https://cobalt-otter.github.io/pluralpier/)，在顶部选择 **简体中文**。第一条选中的 `/tickets/refund` 语法正确，却沿用了旧的退款规则。把 **48** 改为 **2**，检查实时预览，再点 **批准并继续**。
2. 打开 `/booking/count`，分别试试 0、1、2 张票。中文可以写成 `{count, plural, =0 {尚未选票} other {已选 # 张票}}`。
3. 选择 `/booking/primary`。旧键名虽然已经停用，但它的原文与新键完全相同。确认语境合适后即可复用原译文。是否删除旧键需要单独决定。
4. 在 **编辑** 中检查已批准的更改和草稿。用 **导出 → 已核对的补丁** 保存批准项。需要稍后继续时，请同时下载原始项目。

**离开页面前先保存。** 当前会话只保存在内存中。草稿不会写入下载文件。重新打开项目后再导入补丁，即可恢复已批准的更改。完整译文导出保留未审校的其他条目，仍需检查整个文件。

## 自己的语言文件

选择 **打开文件 → 语言文件**，选取当前原文、译文和可选的旧版原文。源文件和译文使用 UTF-8 编码的严格 JSON 对象，叶节点为字符串。支持嵌套对象和包含点号的扁平键名。只读入当前原文和译文时，无法判断原文过去是否有过改动。

- **ICU** 模式检查占位符、参数类型、选择分支、精确数字条件、偏移量和标签。可以调整示例输入，查看不同语言的复数规则。
- **插值** 模式用于 `{{user.name}}` 等双大括号变量。普通文本模式保留字面大括号。
- **术语表** 接受由 `source` 和 `target` 组成的数组，可参考[示例](examples/festival.glossary.json)。匹配使用子串，建议由审校者判断。
- **键名** 使用 JSON Pointer。`/cart/total` 表示两层属性，`/cart.total` 表示属性名中有点号。斜杠写为 `~1`，波浪号写为 `~0`。

## 用命令行核对和应用补丁

下载[单文件命令行工具](https://github.com/cobalt-otter/pluralpier/releases/latest/download/pluralpier.mjs)和[示例包](https://github.com/cobalt-otter/pluralpier/releases/latest/download/festival-review.zip)，核对[校验值](https://github.com/cobalt-otter/pluralpier/releases/latest/download/SHA256SUMS.txt)后，把示例包中的 `examples` 目录放在工具旁。使用 Node.js 22.18 或更新版本，无需单独安装运行依赖。

```sh
node pluralpier.mjs check --project examples/festival.project.json --fail-on never
node pluralpier.mjs check --project examples/festival.project.json \
  --patch examples/festival.patch.json --fail-on warning
node pluralpier.mjs apply --project examples/festival.project.json \
  --source examples/festival.en.json --previous examples/festival.en.previous.json \
  --target examples/festival.zh-CN.json --patch examples/festival.patch.json \
  --out reviewed.json
```

初始示例包含 7 个错误和 8 个提醒。补丁修订 12 条译文并删除 2 个多余条目，最终文件有 46 条消息。若待修改的原文、旧版原文或译文已发生变化，应用会中止。输出必须使用新文件名。

| 命令 | 用途 |
| --- | --- |
| `init` | 用 `--source`、`--target`、`--from`、`--to` 和可选的 `--previous`、`--glossary`、`--syntax` 创建项目 |
| `check` | 输出文本、Markdown 或 JSON 报告，可指定 `--patch` 检查补丁应用后的全部条目 |
| `propose` | 根据 `--updated` 指定的译文生成补丁。用 `--approve /键名` 确认原文有变化但无需改译的条目，用 `--remove /键名` 明确允许移除的多余条目 |
| `apply` | 对照本次提供的输入核对每一项修改，写入独立译文文件，保留无关改动 |

`check` 默认遇到错误返回 1。使用 `--fail-on warning` 将提醒也列为未通过。输入、冲突或文件错误返回 2。只应用补丁不会解决其他未审校的问题，请同时运行全量检查。

## 使用边界

每个语言文件最多 8,388,608 个 UTF-16 代码单元、50,000 个属性。数组和重名属性不被接受。输出会保留原译文开头的 UTF-8 字节顺序标记。项目和补丁按 UTF-8 编码后各自不得超过 64 MiB，批准新修改前会核对合并后的结果。大型项目建议按功能模块分开处理。结构校验无法替代对语义的判断。

项目和补丁中包含产品文案，检查报告也会列出键名。分享前请确认内容可以公开。补丁能检查输入冲突，不能验证作者身份。

[本地构建与测试](CONTRIBUTING.md) · [审校台操作](docs/workbench.md) · [命令行指南](docs/cli.md) · [引擎与限制](docs/engine.md) · [第三方声明](THIRD_PARTY_NOTICES.md) · [MIT 许可证](LICENSE)
