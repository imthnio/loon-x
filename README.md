# X 去广告 Loon 插件

删除 X（Twitter）网页版时间线中的推广推文、推广账号与推广趋势，并拦截广告上报请求。

思路参考 [Reukix/mitmhub](https://github.com/Reukix/mitmhub) 的 `x-adblock` 预设（过滤 GraphQL 时间线推广条目 + 拦截 `/1.1/promoted_content/*` 广告上报），脚本为本仓库独立实现。

## 重要：原生 X App 无效

原生 X App 对 `api.twitter.com` / `api.x.com` 做了证书固定，普通 Loon 的 CA 证书会被 App 拒绝，无法解密时间线响应，脚本删不掉内嵌在 GraphQL 响应里的推广推文。mitmhub 能处理 App 流量，靠的是 CVE-2026-114015 畸形证书注入绕过 Apple TLS 校验，这不是 Loon 插件能实现的能力。

因此：

- **主推版 `X-NoAds.lpx`**：只 MitM `x.com` / `twitter.com` / `mobile.twitter.com`，对 Safari 网页版、添加到主屏幕的 X 网页 App 有效；不碰 api 域名，不影响原生 App 联网。
- **实验版 `X-NoAds-App.lpx`**：额外 MitM api 域名，供有 CVE 证书注入等特殊环境或想自行测试 App 的用户。普通环境可能导致 App 刷不出时间线，异常时立即停用。不要与主推版同时启用。
- 域名拦截规则（`ads.twitter.com` 等）在两个版本中都生效，对原生 App 也能拦广告上报域名，但删不掉时间线推广推文。

## 一键导入 Loon

主推版（Loon 3.5.1(983) 及以上，新版语法）：

```text
loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2Fimthnio%2Floon-x%2Fmain%2FPlugins%2FX-NoAds.lpx
```

网页通用链接：

```text
https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2Fimthnio%2Floon-x%2Fmain%2FPlugins%2FX-NoAds.lpx
```

插件直链（在 Loon「配置 → 插件 → +」里粘贴也可以）：

```text
https://raw.githubusercontent.com/imthnio/loon-x/main/Plugins/X-NoAds.lpx
```

旧版 Loon（3.5.1(982) 及更早）：

```text
loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2Fimthnio%2Floon-x%2Fmain%2FPlugins%2FX-NoAds-Legacy.lpx
```

App 实验版：

```text
loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2Fimthnio%2Floon-x%2Fmain%2FPlugins%2FX-NoAds-App.lpx
```

## 使用前提

1. Loon 中开启复写（Rewrite）、脚本（Script）与 MitM。
2. 已安装 Loon CA 证书，并在「设置 → 通用 → 关于本机 → 证书信任设置」中开启完全信任。
3. 导入插件后，在 Safari 打开 x.com 或使用主屏幕网页 App，刷新时间线。
4. 插件包含 QUIC 拒绝规则，强制 x.com / twitter.com 走 TCP 以便 MitM 解密，属正常现象。

## 工作原理

- `[Script]`：过滤 `x.com/i/api/graphql/*` 与 `/i/api/2/timeline/*` 响应，递归删除 `entryId` 以 `promoted` 开头或带 `promotedMetadata` 的条目，并清理删空的模块空壳。只按结构化字段判定，普通推文正文含 promoted 不会误删；无广告或解析失败时原样放行。
- `[Rewrite]`：`promoted_content` 广告上报请求直接返回空 JSON。
- `[Rule]`：拒绝 `ads.twitter.com`、`ads-api.twitter.com`、`ads.x.com`，并拒绝 x.com / twitter.com 的 QUIC 流量。

## 测试

```sh
node tests/x-noads.test.js
```

覆盖混合时间线过滤、无广告原样放行、异常输入兜底、推广趋势过滤。

## 文件

- `Plugins/X-NoAds.lpx`：主推版（新版语法）
- `Plugins/X-NoAds-Legacy.lpx`：旧版 Loon 兼容
- `Plugins/X-NoAds-App.lpx`：App 实验版
- `Scripts/x-noads.js`：响应过滤脚本
- `tests/x-noads.test.js`：Node 测试
