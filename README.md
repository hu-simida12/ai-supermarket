# 🛒 AI超市 · AI TOOLS MARKET

> 主流 AI 工具一站式导航 —— **333 款**主流 AI 工具，按任务分类，含定价对比与选型结论。
> 每日更新 · 拒绝套壳站。

**线上地址**：https://hu-simida12.github.io/ai-supermarket/
（由 GitHub Pages 自动部署，仓库 `hu-simida12/ai-supermarket`，分支 `main`）

---

## 一、这是什么

一个**单文件主站 + 静态页矩阵**的 AI 工具导航站：

| 模块 | 位置 | 说明 |
|---|---|---|
| 主站 | `index.html` | 单文件应用，工具数据内嵌在 `const tools = [...]` |
| 工具详情页 | `tools/<slug>.html` | **333 个**，每款一页，含定价档位表、选型结论、FAQ |
| 分类聚合页 | `categories/<slug>.html` | **26 个**，按品类横向对比评分/定价/免费情况 |
| 免费榜单 | `rankings/free.html` | 免费可用工具排行 |
| 付费榜单 | `rankings/paid.html` | 按月订阅价从低到高排序，用量计费类单列 |
| 定价对比表 | `compare/pricing.html` | 全站 333 款价格横向对比 |
| 选型指南 | `decisions/index.html` | 按任务（16 类需求）给出选型结论 |
| 联系与留言 | `contact/index.html` | 联系方式、留言板、站内信 |
| 联盟跳转页 | `go.html` | 记录 90 天 ref cookie 后跳转，防参数丢失 |
| 开放数据 | `data/tools.json` | 结构化工具数据，可供外部/Agent 调用 |
| 站点地图 | `sitemap.xml` + `robots.txt` | 收录 365 条 URL |

---

## 二、联系方式与留言机制

| 渠道 | 值 |
|---|---|
| 微信 | **15811238817**（同微信） |
| 电话 / 短信 | 15811238817 |
| 邮箱 | **715786327@qq.com** |

### 留言 / 站内信如何工作（无后端方案）

纯静态站没有服务端，留言与站内信借 **GitHub Issues 作存储层**：

```
访客填表 → 跳转 GitHub 预填 issue 页 → 确认提交 → 留言进入仓库 Issues
                                                        ↓
                        页面用公开 API 读取（匿名可读，无需 token）
                            ↓                    ↓
                     公开留言板展示        issue 评论 = 站方回复 = 站内信
```

- **留言提交**：`assets/message.js` 生成 GitHub 新建 issue 的预填 URL（标题带类型前缀、自动带 `labels=message`、正文含留言人/来源页面/提交时间），用户确认后即发布
- **公开留言板**：读取 `GET /repos/hu-simida12/ai-supermarket/issues?labels=message`，所有访客可见
- **站内信**：本地 `localStorage` 键 `aisup_my_messages` 记录本人留言，并每 90 秒拉取对应 issue 的评论，回复自动出现在「站内信」区块
- **防垃圾**：蜜罐字段（`#mbWebsite`）+ 长度校验（5–3000 字）
- **降级**：API 8 秒超时或失败时显示备用联系方式（微信/邮箱）

> 站方回复方式：在 GitHub 仓库对应 issue 下评论即可，前端会自动显示。

### 入口位置

| 位置 | 内容 |
|---|---|
| 侧边栏底部 | 留言板链接 + 复制微信号 + 发邮件 |
| 页脚 | 微信 / 邮箱 / 电话 + 留言板入口 |
| 工具详情弹层 | 「📝 反馈此工具」（自动预填工具名跳留言页） |
| 静态页导航 | 所有页面顶栏均有「✉️ 留言」 |

---

## 三、唯一数据源（重要）

**`index.html` 内的 `const tools = [...]` 是唯一数据源。**

双周更新任务直接向该数组追加新工具（id 从当前最大值顺延），**所有静态页由构建脚本从该数组自动派生**，无需二次手工维护：

```bash
node tools/build.js
```

构建脚本会重新生成 `tools/`、`categories/`、`rankings/`、`compare/`、`decisions/`、`contact/`、`sitemap.xml`、`robots.txt`、`data/tools.json` 共 364 个文件。

> ⚠️ **改动 tools 数组后必须重跑构建脚本**，否则静态页与主站数据会不一致。
> 联系页由 `templates/contact.html` 生成，其中的 `{{TOOL_COUNT}}` / `{{LAST_UPDATE}}` 占位符会被自动替换 —— 改联系页请改模板，不要改 `contact/index.html`（会被覆盖）。

### 工具记录字段格式

```js
{ id:1, name:'ChatGPT', vendor:'OpenAI', cat:'chatbot', rating:4.9,
  desc:'一句话简介',
  features:['特性1','特性2'],
  pricing:'免费 + Plus $20/月 + Pro $200/月',
  website:'https://chat.openai.com',
  tags:['热门','多模态','免费'],
  hot:true, free:true }
```

可选扩展字段（缺失时自动降级，不影响构建）：

| 字段 | 作用 |
|---|---|
| `sponsored:true` | **付费位**：卡片与详情页显示「推广」标签 |
| `aff:'xxx'` | **联盟参数**：该工具单独的联盟子渠道（默认用全局 `affRef`） |

---

## 四、商业化开关（集中配置）

全部在 `index.html` 的 `AISUP_CONFIG` 对象中，改一处即可全局生效：

```js
var CONFIG = {
    affRef: 'aisup',      // 联盟标识
    affEnabled: false,    // 联盟开关：true 时外链走 go.html 记录归因
    adsEnabled: false,    // 广告开关：true 时填充真实广告代码
    adCode: '',           // 广告代码片段
    channels: { ... },    // 渠道白名单
    channelCounter: true  // 渠道公共计数（visitor-badge）
};
```

### 广告位容器（已预留 3 处）

| 位置 | DOM id |
|---|---|
| 列表顶部 | `#adTopSlot` |
| 列表底部 | `#adBottomSlot` |
| 页脚 | `#adFooterSlot` |

静态页也各有 1 个 `.ad-slot` 容器。默认只显示占位说明，不会误投。

---

## 五、分享与转发

主站与所有静态页均支持：

- **📤 系统分享**：手机 / Pad / 新版 PC 浏览器调起原生分享面板（`navigator.share`）
- **🔗 复制链接**：一键复制
- **📝 复制文案**：工具名 + 简介 + 链接，适合粘贴到微信/抖音评论区
- **💬 微信 / 🎵 抖音 / 📢 微博 / 💬 信息**：定向跳转（微信与抖音采用"复制 + 引导"通用做法，避免被平台拦截）
- **📱 二维码**：PC/Pad 分享到手机的最佳路径
- 工具卡片内的 **📤 分享** 按钮分享该工具的**独立页链接**（带独立 OG 封面图）

快捷键：按 `S` 打开分享面板。

---

## 六、渠道归因与统计

### 埋点方式

分享链接带 `utm_source`，取值：

```
wechat_moments   wechat_groups   wechat_official
douyin   xiaohongshu   bilibili   zhihu   weibo   seo   direct
```

- 统一存于 `localStorage` 键 **`aisup_src`**（首次触点优先，后续分享不覆盖，避免渠道抖动）
- 来源详情（utm_medium / utm_campaign / referrer / 时间戳）存于 `aisup_src_detail`
- 未在白名单的 utm_source 一律归为 `direct`，避免脏数据
- 无 utm 时按 `document.referrer` 自动识别抖音/小红书/B站/知乎/微信/搜索引擎

### 统计口径（两层）

| 层 | 口径 | 用途 |
|---|---|---|
| 本机统计 | `localStorage`，仅当前设备 | 本机访问趋势 |
| **渠道公共计数** | 每个渠道独立 `visitor-badge` page_id，**所有用户共享** | **真实跨设备分渠道数据** |

页脚「📋 详细统计」面板中的「📣 渠道来源统计」即展示渠道公共计数与占比。

全站访问量另见 GitHub 仓库 `Insights → Traffic`（覆盖 PC/手机/微信内浏览器等所有端口）。

> 本页不引入 Google Analytics / 百度统计等第三方统计脚本，也不需要 ICP 备案域名。

---

## 七、SEO 与结构化数据

- `og:image` / `twitter:image`：`assets/og.png`（1200×630，Edge 无头渲染生成，源文件 `tools/og-cover.html`）
- 主站 JSON-LD：`WebSite` + `SearchAction` + `ItemList`
- 工具页 JSON-LD：`SoftwareApplication`（含 `aggregateRating`、`offers`）+ `FAQPage` + `BreadcrumbList`
- 分类页 JSON-LD：`CollectionPage` + `ItemList`
- 定价对比页 JSON-LD：`Dataset`
- 每页独立 canonical / description / OG 标签

重新生成封面图：

```bash
msedge --headless --disable-gpu --screenshot="<repo>/assets/og.png" --window-size=1200,630 --hide-scrollbars "file:///<repo>/tools/og-cover.html"
```

---

## 八、本地开发

```bash
# 构建静态页
node tools/build.js

# 本地预览
python -m http.server 8080
# 打开 http://localhost:8080/
```

---

## 九、免责声明

本站仅做工具收录和介绍，各工具版权归原作者所有。价格与功能信息收录自公开渠道，随厂商调整而变化，**请以官网最新信息为准**。本站与各工具厂商无推广关系。

**拒绝套壳站**：本站只收录工具官方站点，不收录镜像站、套壳站与低质仿冒站。
