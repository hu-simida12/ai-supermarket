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
| 联盟跳转页 | `go.html` | 记录 90 天 ref cookie 后跳转，防参数丢失 |
| 开放数据 | `data/tools.json` | 结构化工具数据，可供外部/Agent 调用 |
| 站点地图 | `sitemap.xml` + `robots.txt` | 收录 364 条 URL |

---

## 二、唯一数据源（重要）

**`index.html` 内的 `const tools = [...]` 是唯一数据源。**

双周更新任务直接向该数组追加新工具（id 从当前最大值顺延），**所有静态页由构建脚本从该数组自动派生**，无需二次手工维护：

```bash
node tools/build.js
```

构建脚本会重新生成 `tools/`、`categories/`、`rankings/`、`compare/`、`decisions/`、`sitemap.xml`、`robots.txt`、`data/tools.json` 共 367 个文件。

> ⚠️ **改动 tools 数组后必须重跑构建脚本**，否则静态页与主站数据会不一致。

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

## 三、商业化开关（集中配置）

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

## 四、分享与转发

主站与所有静态页均支持：

- **📤 系统分享**：手机 / Pad / 新版 PC 浏览器调起原生分享面板（`navigator.share`）
- **🔗 复制链接**：一键复制
- **📝 复制文案**：工具名 + 简介 + 链接，适合粘贴到微信/抖音评论区
- **💬 微信 / 🎵 抖音 / 📢 微博 / 💬 信息**：定向跳转（微信与抖音采用"复制 + 引导"通用做法，避免被平台拦截）
- **📱 二维码**：PC/Pad 分享到手机的最佳路径
- 工具卡片内的 **📤 分享** 按钮分享该工具的**独立页链接**（带独立 OG 封面图）

快捷键：按 `S` 打开分享面板。

---

## 五、渠道归因与统计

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

## 六、SEO 与结构化数据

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

## 七、本地开发

```bash
# 构建静态页
node tools/build.js

# 本地预览
python -m http.server 8080
# 打开 http://localhost:8080/
```

---

## 八、免责声明

本站仅做工具收录和介绍，各工具版权归原作者所有。价格与功能信息收录自公开渠道，随厂商调整而变化，**请以官网最新信息为准**。本站与各工具厂商无推广关系。

**拒绝套壳站**：本站只收录工具官方站点，不收录镜像站、套壳站与低质仿冒站。
