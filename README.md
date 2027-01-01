# X 去广告 Loon 插件

删除 X（Twitter）网页版时间线中的推广推文、推广账号与推广趋势，并拦截广告上报请求。

思路参考 [Reukix/mitmhub](https://github.com/Reukix/mitmhub) 的 `x-adblock` 预设（过滤 GraphQL 时间线推广条目 + 拦截 `/1.1/promoted_content/*` 广告上报），脚本为本仓库独立实现。

## 重要：原生 X App 无效

原生 X App 对 `api.twitter.com` / `api.x.com` 做了证书固定，普通 Loon 的 CA 证书会被 App 拒绝，无法解密时间线响应，脚本删不掉内嵌在 GraphQL 响应里的推广推文。mitmhub 能处理 App 流量，靠的是 CVE-2026-114015 畸形证书注入绕过 Apple TLS 校验，这不是 Loon 插件能实现的能力。

因此：

- **主推版 `X-NoAds.lpx`**：只 MitM `x.com` / `twitter.com` / `mobile.twitter.com`，对 Safari 网页版、添加到主屏幕的 X 网页 App 有效；不碰 api 域名，不影响原生 App 联网。
- **实验版 `X-NoAds-App.lpx`**：额外 MitM api 域名，供有 CVE 证书注入等特殊环境或想自行测试 App 的用户。普通环境可能导致 App 刷不出时间线，异常时立即停用。不要与主推版同时启用。
- 域名拦截规则（`ads.twitter.com` 等）在两个版本中都生效，对原生 App 也能拦广告上报域名，但删不掉时间线推广推文。
- **App · mitmhub 分流版 `X-NoAds-App-Mitmhub.lpx`**：借 [mitmhub](https://github.com/Reukix/mitmhub) 的 CVE-2026-114015 免 CA 解密让原生 App 也能去广告，见下方专节。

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

## 原生 App 去广告：mitmhub 分流版

原理与 mitmhub 官方的 Surge 分流相同，只是把分流端换成 Loon：Loon 不解密 X 流量，只把 `api.x.com`、`api.twitter.com`、`x.com`、`twitter.com` 等域名转给局域网（或 Tailscale）里运行 mitmhub 的机器，由 mitmhub 用畸形叶证书完成与 App 的 TLS 握手并过滤推广条目，App 本体不注入代码。

成立条件（缺一不可）：

1. iOS/iPadOS 未修复 CVE-2026-114015（27.3.1、18.7.13、17.7.12 已修复，修复后此路不通）。
2. 一台手机能直达的机器（同一局域网的 Mac 最稳；Tailscale 需用 Loon 内置 Tailscale 节点做代理链，手机上单独开 Tailscale App 会与 Loon 抢 VPN）上运行 mitmhub 的 CVE 模式并启用其 x-adblock 模块，安装与启动方法见 mitmhub 仓库 README。mitmhub 无鉴权，只放局域网/Tailscale，不要暴露公网。
3. mitmhub 所在机器的出站网络能到达 X（直达或经它自己的代理），且不再被其他工具二次 MITM。
4. Loon 主配置里先添加 http 节点，名字必须叫 `mitmhub`，服务器填那台机器的局域网/Tailscale 地址，端口填 mitmhub 代理端口，并开启始终使用 CONNECT（`always-use-connect=true`）。插件不能定义节点，这一步只能在主配置做。
5. Loon 的 MitM 主机名里不能包含 x.com / twitter.com 及其子域（双重解密会让 App 先看到 Loon 证书而被证书固定拒绝）；不要与 `X-NoAds.lpx`、`X-NoAds-App.lpx` 同时启用。

导入链接：

```text
loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2Fimthnio%2Floon-x%2Fmain%2FPlugins%2FX-NoAds-App-Mitmhub.lpx
```

注意：mitmhub 机器关机、睡眠或不可达时，X App 的 API 会直接连不上（不只是广告回来）；App 若对证书做独立公钥固定而非依赖系统信任校验，mitmhub 会自动透传，App 正常但广告仍在。是否生效以真机实测为准。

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
node tests/qa-simulator.test.js
```

覆盖混合时间线过滤、无广告原样放行、异常输入兜底、推广趋势过滤，以及插件格式/URL 矩阵、真实 GraphQL 结构、Loon 运行时模拟、误杀与性能对抗。

## 文件

- `Plugins/X-NoAds.lpx`：主推版（新版语法）
- `Plugins/X-NoAds-Legacy.lpx`：旧版 Loon 兼容
- `Plugins/X-NoAds-App.lpx`：App 实验版
- `Plugins/X-NoAds-App-Mitmhub.lpx`：App · mitmhub 分流版
- `Scripts/x-noads.js`：响应过滤脚本
- `tests/x-noads.test.js`：Node 单元测试
- `tests/qa-simulator.test.js`：Loon 环境模拟 QA
