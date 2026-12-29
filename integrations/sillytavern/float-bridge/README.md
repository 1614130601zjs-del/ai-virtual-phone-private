# Float · 角色卡互传（SillyTavern 扩展）

该扩展与 Float 使用同一份 `float-sillytavern-card-transfer` JSON 推送包互传角色卡。

## 安装

将本目录复制到：

`SillyTavern/data/<user>/extensions/float-bridge`

重新加载酒馆扩展后启用 **Float · 角色卡互传**。

## 酒馆 → Float

1. 在扩展面板刷新角色列表。
2. 勾选要传出的角色卡。
3. 点击「导出所选到 Float」，保存生成的 JSON 推送包。
4. 在 Float 的角色画布中选择导入文件，导入该推送包。

## Float → 酒馆

1. 在 Float 的角色画布中打开「PUSH ST」，选择角色并生成推送包。
2. 在酒馆扩展面板点击「导入 Float 推送包」，选择刚生成的 JSON。
3. 扩展调用 SillyTavern 的 `characterCards.import` 接口导入角色；有头像数据时会生成带 `chara` 元数据的 PNG，否则使用 JSON 导入。

## 数据范围

- 只传角色卡和头像。
- 不传世界书、正则脚本、变量、聊天记录或其他资源。
- 保留角色卡 JSON 中未识别的字段。
- 不使用 Supabase、云端配对码、访问令牌或共享数据库；传输文件由用户在两端选择。
