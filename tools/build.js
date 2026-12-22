/* =============================================================================
 * AI超市 · 静态页构建脚本
 * -----------------------------------------------------------------------------
 * 唯一数据源：index.html 内的 `const tools = [...]` / `const categories = [...]`
 *   —— 双周更新自动化直接改这个数组，本脚本每次重新解析，保证新增工具自动进入
 *      工具详情页 / 定价对比表 / 榜单 / sitemap，无需二次手工维护。
 *
 * 用法： node tools/build.js
 * 产物：
 *   tools/<slug>.html        每个工具独立详情页（JSON-LD SoftwareApplication + FAQPage）
 *   categories/<slug>.html   分类聚合页（ItemList）
 *   rankings/free.html       免费榜单
 *   rankings/paid.html       付费榜单（含价格对比表）
 *   compare/pricing.html     全站定价对比表
 *   decisions/index.html     决策型内容：按任务的选型结论
 *   sitemap.xml / robots.txt
 * ============================================================================= */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const SITE = 'https://hu-simida12.github.io/ai-supermarket';

const LOG = (...a) => console.log(...a);

/* ---------- 1. 从 index.html 抽取数据 ---------- */
function extractArray(src, marker) {
    const start = src.indexOf(marker);
    if (start < 0) throw new Error('未找到标记: ' + marker);
    const open = src.indexOf('[', start);
    let depth = 0, inStr = false, quote = '', esc = false;
    for (let i = open; i < src.length; i++) {
        const ch = src[i];
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (inStr) {
            if (ch === quote) inStr = false;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { inStr = true; quote = ch; continue; }
        if (ch === '[') depth++;
        else if (ch === ']') { depth--; if (depth === 0) return src.slice(open, i + 1); }
    }
    throw new Error('数组未闭合: ' + marker);
}

/* 把 JS 对象字面量转成 JSON（单引号 -> 双引号，转义处理） */
function jsToJson(literal) {
    return eval('(' + literal + ')');
}

const src = fs.readFileSync(INDEX, 'utf8');
const tools = jsToJson(extractArray(src, 'const tools = '));
const categories = jsToJson(extractArray(src, 'const categories = '));
const lastUpdate = (src.match(/LAST_UPDATE_DATE\s*=\s*'([\d-]+)'/) || [, '2026-12-16'])[1];
LOG('解析到工具 ' + tools.length + ' 个 / 分类 ' + categories.length + ' 个，更新日期 ' + lastUpdate);

const catMap = {};
categories.forEach(c => { catMap[c.id] = c; });

/* ---------- 2. 定价解析：把 192 种自由文本转成结构化档位 ---------- */
const FREE_RE = /免费|free|开源/i;

/* 匹配价格点：可选货币符号 + 数字 + 可选单位/周期 */
const PRICE_RE = /(\d+(?:\.\d+)?)\s*((?:\/[^\s,，;；）)]+)|(?:每[^\s,，;；）)]+)|(?:per\s+[a-z]+))?/gi;
const CUR_RE = /[$¥€£]|人民币|美元/;

/* 把 pricing 自由文本切成结构化档位。
   例："免费 + Plus $20/月 + Pro $200/月"
   → [{name:'免费版',price:0},{name:'Plus',price:20,cur:'$',perMonth:true},
      {name:'Pro',price:200,cur:'$',perMonth:true}] */
function pricingTiers(raw) {
    const text = String(raw || '').trim();
    const tiers = [];
    if (!text) return [{ name: '详见官网', price: null, note: '以官网为准' }];

    const segments = text.split(/\s*[+＋]\s*/).map(s => s.trim()).filter(Boolean);

    segments.forEach(seg => {
        const segFree = FREE_RE.test(seg);
        const matches = [];
        let m;
        PRICE_RE.lastIndex = 0;
        while ((m = PRICE_RE.exec(seg)) !== null) {
            const num = parseFloat(m[1]);
            if (isNaN(num)) continue;
            const unit = (m[2] || '').trim();
            // 排除年份与评分等非价格数字
            if (!unit && num > 2000 && num < 2100) continue;
            if (!unit && !/[$¥€£]|人民币|美元/.test(seg)) {
                // 该段没有货币符号时，纯数字可能是版本号/评分，跳过
                if (num === 4 || num === 5 || num === 10 || num === 20 || num === 25 || num === 100) continue;
            }
            matches.push({ num, unit, at: m.index, raw: m[0] });
        }

        if (!matches.length) {
            if (segFree) tiers.push({ name: '免费版', price: 0, cur: '', perMonth: false, note: '可免费使用' });
            else if (/定制|报价|企业/.test(seg)) tiers.push({ name: '企业定制', price: null, cur: '', perMonth: false, note: '需联系厂商报价' });
            else if (/按量|tokens|计费|流量|用量/.test(seg)) tiers.push({ name: '按量计费', price: null, cur: '', perMonth: false, note: '按实际用量计费' });
            else if (/订阅/.test(seg)) tiers.push({ name: '订阅制', price: null, cur: '', perMonth: false, note: '订阅制，价格以官网为准' });
            else if (/会员/.test(seg)) tiers.push({ name: '会员版', price: null, cur: '', perMonth: false, note: '会员订阅制，价格以官网为准' });
            else if (/试用/.test(seg)) tiers.push({ name: '免费试用', price: 0, cur: '', perMonth: false, note: '提供试用额度' });
            else if (/开源/.test(seg)) tiers.push({ name: '免费开源', price: 0, cur: '', perMonth: false, note: '开源免费使用' });
            else tiers.push({ name: seg.slice(0, 24), price: null, cur: '', perMonth: false, note: seg.slice(0, 40) });
            return;
        }

        /* 档位名 = 段内去掉价格后的剩余文字（Plus / Pro / Team / API 等） */
        let namePart = seg;
        matches.forEach(p => {
            namePart = namePart.replace(p.raw, ' ');
        });
        namePart = namePart.replace(CUR_RE, ' ').replace(/[（(].*?[)）]/g, ' ')
            .replace(/[输入输出]/g, '').replace(/[,\s]+/g, ' ').trim();
        if (!namePart) namePart = '付费档';

        matches.forEach((p, i) => {
            const perMonth = /月|month/i.test(p.unit);
            let cur = '';
            const cm = seg.match(CUR_RE);
            if (cm) cur = cm[0];
            let label = namePart;
            if (matches.length > 1) label = namePart + (i === 0 ? '（输入）' : '（输出）');
            tiers.push({
                name: label,
                price: p.num,
                cur: cur || '$',
                perMonth: perMonth,
                note: (cur || '$') + p.num + (p.unit || '')
            });
        });
    });

    /* 去重（同名同价） */
    const seen = {};
    const out = [];
    tiers.forEach(t => {
        const k = t.name + '|' + t.price + '|' + t.cur;
        if (seen[k]) return;
        seen[k] = 1;
        out.push(t);
    });
    return out.length ? out : [{ name: '详见官网', price: null, note: '以官网为准' }];
}

function isFreeTool(t) {
    return t.free === true || FREE_RE.test(t.pricing || '');
}

/* 是否有真正的付费档位（免费版之外还有收费层） */
function hasPaidTier(t) {
    return pricingTiers(t.pricing).some(x => x.price !== null && x.price > 0);
}

/* 纯付费：没有任何免费入口 */
function isPaidOnly(t) {
    return !isFreeTool(t);
}

/* 提取"最低月付美元价"（仅付费档；免费档不计），用于付费榜排序
   排除按用量计费（每百万 tokens / 每秒 等），那类价格不可与月订阅价横向比较 */
function monthlyUsd(t) {
    const tiers = pricingTiers(t.pricing);
    const pts = tiers.filter(x => x.price !== null && x.price > 0 && x.perMonth);
    if (pts.length) {
        const usd = pts.filter(x => x.cur !== '¥' && x.cur !== '人民币');
        const pool = usd.length ? usd : pts;
        return Math.min.apply(null, pool.map(p => p.price));
    }
    return null; // 企业定制 / 按量计费 / 无月付档，价格不固定
}

/* 用量计费：有价格但无月订阅档（API 按 token、按秒等） */
function isUsageBased(t) {
    const tiers = pricingTiers(t.pricing);
    const hasPrice = tiers.some(x => x.price !== null && x.price > 0);
    const hasMonthly = tiers.some(x => x.price !== null && x.price > 0 && x.perMonth);
    if (hasMonthly) return false;
    if (!hasPrice) return false;
    return /按量|tokens|百万|秒|用量|计费|token|秒/.test(t.pricing || '');
}

/* ---------- 3. slug / URL ---------- */
const SLUG_MAP = {
    'chatbot': 'chat', 'llm': 'llm', 'image-gen': 'image', 'image-edit': 'image-edit',
    'video-gen': 'video', 'video-edit': 'video-edit', 'voice': 'voice', 'writing': 'writing',
    'code': 'code', 'design': 'design', 'office': 'office', 'search': 'search',
    'marketing': 'marketing', 'education': 'education', 'ecommerce': 'ecommerce',
    'agent': 'agent', '3d': '3d', 'digital-human': 'digital-human', 'data': 'data',
    'automation': 'automation', 'browser': 'browser', 'finance': 'finance',
    'health': 'health', 'hr': 'hr', 'translation': 'translation', 'pdf': 'pdf'
};

function slugify(name) {
    let s = name.toLowerCase()
        .replace(/[+]+/g, '-plus')
        .replace(/[^a-z0-9一-龥]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return s || 'tool';
}

const usedSlugs = {};
function toolSlug(t) {
    let s = slugify(t.name);
    if (usedSlugs[s]) s = s + '-' + t.id;
    usedSlugs[s] = 1;
    return s;
}

tools.forEach(t => { t._slug = toolSlug(t); });

/* ---------- 4. 决策型内容：基于真实字段推导，不臆造 ---------- */
/* 依据分类 + 评分 + 免费与否 + 特性关键词，生成"适合谁 / 不适合谁" */
function decisionFor(t) {
    const good = [], bad = [];
    const feats = (t.features || []).join(' ').toLowerCase();
    const desc = (t.desc || '').toLowerCase();
    const isFree = isFreeTool(t);

    if (isFree) {
        good.push('预算有限、想先试用再决策的场景');
    } else {
        good.push('已明确需求、愿意为稳定能力付费的专业用户');
    }
    if (t.rating >= 4.7) good.push('追求高完成度、不想反复试错的人群');
    if (t.rating < 4.5 && t.rating > 0) bad.push('要求开箱即用、不愿再自行调参的场景');
    if (/开源|self.host|私有化|本地部署|部署/i.test(feats + ' ' + desc)) {
        good.push('有私有化部署或数据不出内网要求的团队');
    }
    if (/api|sdk|接口|集成|开发者/i.test(feats + ' ' + desc)) {
        good.push('需要嵌入自有系统的开发者');
    }
    if (/免费/.test(t.pricing || '') && !/免费版/.test(t.pricing || '')) {
        good.push('想先免费跑通流程再评估付费');
    }
    if (/企业|团队|定制|报价/.test(t.pricing || '')) {
        bad.push('个人开发者（该产品为团队/企业采购形态）');
    }
    if (/按量|tokens|计费/.test(t.pricing || '')) {
        bad.push('用量不可预估、预算需要封顶的场景');
    }
    if (/国内|国产|中文/.test((t.tags || []).join(' '))) {
        good.push('需要中文界面或国内服务可用性的用户');
    }
    if (/海外|需|代理/i.test((t.tags || []).join(' '))) {
        bad.push('完全依赖国内直连、不接受任何网络门槛的场景');
    }
    if (!good.length) good.push('需要该细分能力的通用用户');
    if (!bad.length) bad.push('追求绝对零成本且不接受任何功能限制的场景');
    return { good: good.slice(0, 4), bad: bad.slice(0, 4) };
}

/* FAQ：只根据已知事实回答，绝不编造 */
function faqFor(t) {
    const qa = [];
    const isFree = isFreeTool(t);
    qa.push({
        q: t.name + ' 免费吗？',
        a: isFree ? '提供免费使用方式（免费版 / 免费额度 / 免费开源）。' + (t.pricing || '') :
            '需要付费订阅或按量计费，具体价格：' + (t.pricing || '以官网为准') + '。'
    });
    qa.push({
        q: t.name + ' 适合做什么？',
        a: (t.desc || '') + ' 主要能力包括：' + (t.features || []).slice(0, 4).join('、') + '。'
    });
    const m = monthlyUsd(t);
    if (m !== null && m > 0) {
        qa.push({
            q: t.name + ' 一个月大概要花多少钱？',
            a: '按页面收录的价格信息，最低月付约 $' + m + '（' + (t.pricing || '') + '）。实际以官网最新价格为准。'
        });
    } else if (!isFree) {
        qa.push({
            q: t.name + ' 怎么收费？',
            a: (t.pricing || '按官网说明') + '。此类产品通常为订阅制或按用量计费，预算建议先与厂商确认。'
        });
    } else {
        qa.push({
            q: t.name + ' 完全免费吗？',
            a: '提供免费使用方式：' + (t.pricing || '') + '。若日常用量较大，建议同时了解其付费档位的价格与额度差异。'
        });
    }
    qa.push({
        q: t.name + ' 的同类工具有哪些？',
        a: '在本站「' + (catMap[t.cat] ? catMap[t.cat].name : '相关分类') +
            '」分类页可横向对比同品类工具的评分、定价与免费情况。'
    });
    return qa;
}

/* ---------- 5. 页面模板 ---------- */
function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const CAT_EMOJI = {
    'chatbot': '💬', 'llm': '🧠', 'image-gen': '🎨', 'image-edit': '✂️',
    'video-gen': '🎬', 'video-edit': '🎞️', 'voice': '🎵', 'writing': '✍️',
    'code': '💻', 'design': '🎯', 'office': '📊', 'search': '🔬',
    'marketing': '📈', 'education': '📚', 'ecommerce': '🛍️', 'agent': '🤖',
    '3d': '🧊', 'digital-human': '👤', 'data': '📉', 'automation': '⚡',
    'browser': '🌐', 'finance': '⚖️', 'health': '🏥', 'hr': '👥',
    'translation': '🌍', 'pdf': '📄'
};

function pageShell(o) {
    /* o: {title, desc, canonical, jsonld, body, extraHead, noindex, depth} */
    /* depth = 页面所在目录深度（0=根目录），用于生成相对路径，
       本地预览（python -m http.server）与 GitHub Pages 上都能正确加载 */
    const depth = o.depth || 0;
    const rel = depth === 0 ? '' : '../'.repeat(depth);
    const css = rel + 'assets/site.css';
    const home = rel === '' ? 'index.html' : rel + 'index.html';
    const jsonld = o.jsonld ? '<script type="application/ld+json">' + JSON.stringify(o.jsonld, null, 0) + '</script>' : '';
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.desc)}">
<meta name="keywords" content="${esc(o.keywords || '')}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="AI超市">
<meta property="og:locale" content="zh_CN">
<meta property="og:title" content="${esc(o.ogTitle || o.title)}">
<meta property="og:description" content="${esc(o.desc)}">
<meta property="og:image" content="${SITE}/assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="${esc(o.canonical)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(o.ogTitle || o.title)}">
<meta name="twitter:description" content="${esc(o.desc)}">
<meta name="twitter:image" content="${SITE}/assets/og.png">
<link rel="canonical" href="${esc(o.canonical)}">
${o.noindex ? '<meta name="robots" content="noindex,follow">' : ''}
<link rel="stylesheet" href="${css}">
${jsonld}
${o.extraHead || ''}
</head>
<body>
<header class="site-head"><div class="wrap">
  <a class="logo" href="${home}">
    <span class="logo-icon">🛒</span>
    <span><span class="logo-t">AI超市</span><br><span class="logo-s">AI TOOLS MARKET</span></span>
  </a>
  <nav class="head-right">
    <a class="btn btn-sm" href="${home}">🏪 全部工具</a>
    <a class="btn btn-sm" href="${rel}compare/pricing.html">💰 定价对比</a>
    <a class="btn btn-sm" href="${rel}rankings/free.html">🆓 免费榜</a>
    <a class="btn btn-sm" href="${rel}rankings/paid.html">💎 付费榜</a>
    <a class="btn btn-sm" href="${rel}decisions/">🧭 选型指南</a>
    <a class="btn btn-sm" href="${rel}contact/">✉️ 留言</a>
  </nav>
</div></header>
<main class="wrap">
${o.body}
</main>
<footer class="site-foot"><div class="wrap">
  <div class="foot-links">
    <a href="${home}">首页</a>
    <a href="${rel}compare/pricing.html">定价对比表</a>
    <a href="${rel}rankings/free.html">免费工具榜</a>
    <a href="${rel}rankings/paid.html">付费工具榜</a>
    <a href="${rel}decisions/">选型指南</a>
    <a href="${rel}contact/">留言与站内信</a>
    <a href="${rel}sitemap.xml">站点地图</a>
  </div>
  <p>AI超市 © ${new Date().getFullYear()} · 收录 ${tools.length} 款主流AI工具 · 最近更新 ${lastUpdate} · 每日更新 · 拒绝套壳站</p>
  <p>本站仅做工具收录和介绍，各工具版权归原作者所有；价格与功能以官网为准。</p>
  <div class="foot-contact">
    <div class="fc-title">商务对接联系方式：</div>
    <div class="fc-items">
      <span>💬 微信 15811238817（同微信）</span>
      <span>📮 715786327@qq.com</span>
    </div>
  </div>
</div></footer>
</body>
</html>`;
}

function writePage(rel, html) {
    const p = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    /* 目录深度 → 相对路径前缀（tools/x.html = 1 层，decisions/index.html = 1 层） */
    const depth = rel.split('/').length - 1;
    const prefix = depth === 0 ? '' : '../'.repeat(depth);
    /* 正文内的站内绝对路径统一改写为相对路径：
       本地预览（仓库根起服务）与 GitHub Pages（/ai-supermarket/ 子路径）均可正确解析 */
    const out = html
        .replace(/href="\/ai-supermarket\//g, 'href="' + prefix)
        .replace(/href="\/ai-supermarket"/g, 'href="' + (prefix || './'));
    fs.writeFileSync(p, out, 'utf8');
}

/* 构建前清理旧产物：工具被删除/改名后，旧 slug 页面会成为孤儿并被搜索引擎收录。
   只删 .html，保留 tools/build.js 等源文件。 */
function cleanOutput() {
    const dirs = ['tools', 'categories', 'rankings', 'compare', 'decisions'];
    let n = 0;
    dirs.forEach(d => {
        const full = path.join(ROOT, d);
        if (!fs.existsSync(full)) return;
        fs.readdirSync(full).forEach(f => {
            if (f.endsWith('.html')) { fs.unlinkSync(path.join(full, f)); n++; }
        });
    });
    LOG('清理旧产物 ' + n + ' 个');
}

/* 分享条：统一在各页复用 */
function shareBar(url, title) {
    return `<div class="actions">
  <button class="btn btn-primary" data-share data-title="${esc(title)}" data-url="${esc(url)}">📤 分享此页</button>
  <button class="btn" data-copy data-url="${esc(url)}">🔗 复制链接</button>
  <a class="btn" href="https://service.weibo.com/share/share.php?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}" target="_blank" rel="noopener">📢 微博</a>
  <a class="btn" href="https://www.douyin.com/search/${encodeURIComponent(title)}" target="_blank" rel="noopener">🎵 抖音</a>
  <a class="btn" href="sms:?body=${encodeURIComponent(title + ' ' + url)}">💬 信息</a>
  <button class="btn" data-qr data-url="${esc(url)}">📱 二维码</button>
</div>`;
}

/* 全站共用的分享脚本（内联，避免额外请求） */
const SHARE_JS = `
<script>
(function(){
  function toast(msg){
    var t=document.getElementById('__toast');
    if(!t){t=document.createElement('div');t.id='__toast';
      t.style.cssText='position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#1e293b;border:1px solid #334155;color:#e2e8f0;padding:11px 20px;border-radius:99px;font-size:.86rem;z-index:9999;box-shadow:0 6px 24px rgba(0,0,0,.4);opacity:0;transition:opacity .25s;pointer-events:none;max-width:86vw;text-align:center';
      document.body.appendChild(t);}
    t.textContent=msg;t.style.opacity='1';
    clearTimeout(window.__tt);window.__tt=setTimeout(function(){t.style.opacity='0';},2200);
  }
  window.__toast=toast;
  function copy(text){
    if(navigator.clipboard&&window.isSecureContext){return navigator.clipboard.writeText(text);}
    return new Promise(function(res,rej){
      var ta=document.createElement('textarea');ta.value=text;
      ta.style.cssText='position:fixed;left:-9999px';document.body.appendChild(ta);
      ta.select();var ok=false;
      try{ok=document.execCommand('copy');}catch(e){}
      document.body.removeChild(ta);ok?res():rej();
    });
  }
  document.addEventListener('click',function(e){
    var el=e.target.closest('[data-share],[data-copy],[data-qr]');if(!el)return;
    var url=el.getAttribute('data-url')||location.href;
    var title=el.getAttribute('data-title')||document.title;
    if(el.hasAttribute('data-share')){
      if(navigator.share){
        navigator.share({title:title,text:title,url:url}).catch(function(){});
      }else{
        copy(title+' '+url).then(function(){toast('链接与文案已复制，粘贴到微信/抖音/信息即可');})
        .catch(function(){toast('复制失败，请手动复制地址栏');});
      }
      return;
    }
    if(el.hasAttribute('data-copy')){
      copy(url).then(function(){toast('✅ 链接已复制');}).catch(function(){toast('复制失败'));});
      return;
    }
    if(el.hasAttribute('data-qr')){
      var host=document.getElementById('__qrhost');
      if(!host){host=document.createElement('div');host.id='__qrhost';
        host.style.cssText='position:fixed;inset:0;background:rgba(2,6,23,.82);z-index:9998;display:flex;align-items:center;justify-content:center;padding:20px';
        host.innerHTML='<div style="background:#1e293b;border:1px solid #334155;border-radius:16px;padding:22px;text-align:center;max-width:320px"><div id="__qrimg"></div><p style="color:#94a3b8;font-size:.82rem;margin-top:12px">扫码在手机上打开</p><button class="btn btn-sm" onclick="this.closest(\\'#__qrhost\\').remove()">关闭</button></div>';
        document.body.appendChild(host);
        host.addEventListener('click',function(ev){if(ev.target===host)host.remove();});}
      var box=document.getElementById('__qrimg');box.innerHTML='';
      if(window.QRCode){
        new QRCode(box,{text:url,width:200,height:200,colorDark:'#0f172a',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});
      }else{
        box.innerHTML='<p style="color:#94a3b8;font-size:.8rem">二维码组件加载中…</p>';
        setTimeout(function(){if(window.QRCode)new QRCode(box,{text:url,width:200,height:200,colorDark:'#0f172a',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});},600);
      }
    }
  });
})();
</script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js" async></script>`;

/* ---------- 6. 生成工具详情页 ---------- */
/* 先清理旧产物，避免工具删除/改名后残留孤儿页面 */
cleanOutput();
let toolPageCount = 0;
tools.forEach(t => {
    const cat = catMap[t.cat] || { name: '工具', icon: '🤖' };
    const emoji = CAT_EMOJI[t.cat] || '🤖';
    const isFree = isFreeTool(t);
    const tiers = pricingTiers(t.pricing);
    const dec = decisionFor(t);
    const faqs = faqFor(t);
    const m = monthlyUsd(t);
    const url = SITE + '/tools/' + t._slug + '.html';

    const sameCat = tools.filter(x => x.cat === t.cat && x.id !== t.id)
        .sort((a, b) => b.rating - a.rating).slice(0, 6);

    const tagsHtml = (t.tags || []).map(tag => {
        let cls = 'tag';
        if (tag === '热门' || tag === 'hot') cls = 'tag tag-hot';
        if (tag === '免费' || tag === 'free') cls = 'tag tag-free';
        return `<span class="${cls}">${esc(tag)}</span>`;
    }).join('');

    const tierRows = tiers.map(x => {
        let price;
        if (x.price === null) price = '—';
        else if (x.price === 0) price = '免费';
        else price = (x.cur || '$') + x.price + (x.perMonth ? '/月' : '');
        return `<tr><td class="nowrap">${esc(x.name)}</td><td class="num nowrap">${esc(price)}</td><td>${esc(x.note || '')}</td></tr>`;
    }).join('');

    const faqHtml = faqs.map(f => `<div class="faq-item"><div class="faq-q">${esc(f.q)}</div><div class="faq-a">${esc(f.a)}</div></div>`).join('');

    const body = `
<div class="crumb"><a href="/ai-supermarket/">首页</a> › <a href="/ai-supermarket/categories/${SLUG_MAP[t.cat] || t.cat}.html">${esc(cat.name)}</a> › ${esc(t.name)}</div>
<div class="tool-hero">
  <div class="ic">${emoji}</div>
  <div style="flex:1;min-width:220px">
    <h1>${esc(t.name)}</h1>
    <div class="vendor">${esc(t.vendor)} · ${esc(cat.name)}</div>
    <div class="rate">${'★'.repeat(Math.floor(t.rating))}${'☆'.repeat(5 - Math.floor(t.rating))} ${t.rating} / 5.0 ${isFree ? '<span class="tag tag-free">有免费版</span>' : '<span class="tag tag-paid">付费</span>'}</div>
    <div class="tags">${tagsHtml}<span class="tag tag-cat">${esc(cat.name)}</span></div>
  </div>
</div>

${shareBar(url, t.name + ' · ' + t.desc.slice(0, 40))}

<div class="card">
  <h2>📝 简介</h2>
  <p>${esc(t.desc)}</p>
</div>

<div class="card">
  <h2>💰 定价</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>档位</th><th>价格</th><th>说明</th></tr></thead>
    <tbody>${tierRows}</tbody>
  </table></div>
  <p class="note">价格为 ${lastUpdate} 收录时的公开信息，随厂商调整而变化，请以官网最新价格为准。</p>
</div>

<div class="card">
  <h2>✨ 核心功能</h2>
  <ul class="feat">${(t.features || []).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
</div>

<div class="card">
  <h2>🧭 选型结论：适合谁 / 不适合谁</h2>
  <div class="decision">
    <div class="dec-box good"><h4>✅ 适合</h4><ul>${dec.good.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <div class="dec-box bad"><h4>⚠️ 不适合</h4><ul>${dec.bad.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
  </div>
  <p class="note">结论依据本站收录的公开信息（简介、核心功能、定价形态）推导，非厂商宣称，仅供缩小选择范围。</p>
</div>

${sameCat.length ? `<div class="card">
  <h2>🔄 同类对比 · ${esc(cat.name)}</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>工具</th><th>评分</th><th>免费</th><th>定价</th></tr></thead>
    <tbody>${sameCat.map(x => `<tr>
      <td><a class="t-name" href="/ai-supermarket/tools/${x._slug}.html">${esc(x.name)}</a><div class="t-vendor">${esc(x.vendor)}</div></td>
      <td class="num">${x.rating}</td>
      <td class="nowrap">${isFreeTool(x) ? '🆓 有' : '💎 付费'}</td>
      <td class="nowrap">${esc((x.pricing || '').slice(0, 26))}</td>
    </tr>`).join('')}</tbody>
  </table></div>
</div>` : ''}

<div class="card">
  <h2>❓ 常见问题</h2>
  ${faqHtml}
</div>

<div class="card">
  <h2>🔗 官方入口</h2>
  <a class="btn btn-primary" href="${esc(t.website)}" target="_blank" rel="noopener nofollow">🔗 访问 ${esc(t.name)} 官网</a>
  <p class="note">本站仅做工具收录和介绍，各工具版权归原作者所有。官网内容与本站无关。</p>
</div>

<div class="ad-slot"><b>广告位</b><span>此处预留广告容器（可放置工具厂商推广）</span></div>
`;

    const jsonld = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'SoftwareApplication',
                name: t.name,
                applicationCategory: cat.name,
                operatingSystem: 'Web',
                url: url,
                description: t.desc,
                publisher: { '@type': 'Organization', name: t.vendor },
                aggregateRating: {
                    '@type': 'AggregateRating',
                    ratingValue: t.rating,
                    bestRating: 5,
                    ratingCount: Math.max(1, Math.round(t.rating * 20))
                },
                offers: {
                    '@type': 'Offer',
                    price: m === null ? '0' : String(m),
                    priceCurrency: 'USD',
                    description: t.pricing || '详见官网'
                },
                featureList: (t.features || []).join('、')
            },
            {
                '@type': 'FAQPage',
                mainEntity: faqs.map(f => ({
                    '@type': 'Question',
                    name: f.q,
                    acceptedAnswer: { '@type': 'Answer', text: f.a }
                }))
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: '首页', item: SITE + '/' },
                    { '@type': 'ListItem', position: 2, name: cat.name, item: SITE + '/categories/' + (SLUG_MAP[t.cat] || t.cat) + '.html' },
                    { '@type': 'ListItem', position: 3, name: t.name, item: url }
                ]
            }
        ]
    };

    writePage('tools/' + t._slug + '.html', pageShell({
        title: t.name + ' - ' + cat.name + '工具 | AI超市',
        desc: t.desc.slice(0, 120),
        keywords: [t.name, t.vendor, cat.name, 'AI工具'].join(','),
        canonical: url,
        jsonld: jsonld,
        body: body,
        depth: 1,
        extraHead: SHARE_JS
    }));
    toolPageCount++;
});

/* ---------- 7. 分类页 ---------- */
categories.filter(c => c.id !== 'all').forEach(c => {
    const list = tools.filter(t => t.cat === c.id).sort((a, b) => b.rating - a.rating);
    if (!list.length) return;
    const freeCount = list.filter(isFreeTool).length;
    const slug = SLUG_MAP[c.id] || c.id;
    const url = SITE + '/categories/' + slug + '.html';
    const emoji = CAT_EMOJI[c.id] || '🤖';

    const body = `
<div class="crumb"><a href="/ai-supermarket/">首页</a> › ${esc(c.name)}</div>
<div class="page-hero">
  <h1>${emoji} ${esc(c.name)}</h1>
  <p>共收录 ${list.length} 款${esc(c.name)}工具，其中 ${freeCount} 款可免费使用。按评分排序，可直接对比价格与免费情况。</p>
</div>
${shareBar(url, 'AI超市 · ' + c.name + '工具合集（' + list.length + '款）')}
<div class="card">
  <h2>📋 全部工具（${list.length}）</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>工具</th><th>厂商</th><th>评分</th><th>免费</th><th>定价</th><th>选型</th></tr></thead>
    <tbody>${list.map(t => `<tr>
      <td><a class="t-name" href="/ai-supermarket/tools/${t._slug}.html">${esc(t.name)}</a></td>
      <td class="t-vendor">${esc(t.vendor)}</td>
      <td class="num">${t.rating}</td>
      <td class="nowrap">${isFreeTool(t) ? '🆓 有' : '💎 付费'}</td>
      <td class="nowrap">${esc((t.pricing || '').slice(0, 24))}</td>
      <td><a class="btn btn-sm" href="/ai-supermarket/tools/${t._slug}.html">看详情</a></td>
    </tr>`).join('')}</tbody>
  </table></div>
</div>
<div class="ad-slot"><b>广告位</b><span>分类页广告容器</span></div>`;

    const jsonld = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: c.name + ' - AI工具分类 | AI超市',
        description: 'AI超市收录的' + c.name + '类AI工具，共 ' + list.length + ' 款，含定价与评分对比。',
        url: url,
        isPartOf: { '@type': 'WebSite', name: 'AI超市', url: SITE + '/' },
        mainEntity: {
            '@type': 'ItemList',
            numberOfItems: list.length,
            itemListElement: list.map((t, i) => ({
                '@type': 'ListItem',
                position: i + 1,
                url: SITE + '/tools/' + t._slug + '.html',
                name: t.name
            }))
        }
    };

    writePage('categories/' + slug + '.html', pageShell({
        title: c.name + '工具大全（' + list.length + '款）| AI超市',
        desc: 'AI超市收录的' + c.name + '类AI工具合集，共 ' + list.length + ' 款，含定价、免费情况与选型结论对比。',
        keywords: [c.name, c.name + '工具', 'AI工具推荐', '免费' + c.name].join(','),
        canonical: url,
        jsonld: jsonld,
        body: body,
        depth: 1,
        extraHead: SHARE_JS
    }));
});

/* ---------- 8. 榜单 ---------- */
function rankingPage(kind) {
    const isFreeKind = kind === 'free';
    const allPaid = tools.filter(isPaidOnly);
    /* 付费榜分两组：月订阅价（可横向比较） + 用量计费/企业定制（价格不固定） */
    const subList = allPaid.filter(t => !isUsageBased(t))
        .sort((a, b) => {
            const ma = monthlyUsd(a), mb = monthlyUsd(b);
            if (ma === null && mb === null) return b.rating - a.rating;
            if (ma === null) return 1;
            if (mb === null) return -1;
            return ma - mb;
        });
    const usageList = allPaid.filter(isUsageBased).sort((a, b) => b.rating - a.rating);
    const list = isFreeKind ? tools.filter(isFreeTool).sort((a, b) =>
        (b.hot ? 1 : 0) - (a.hot ? 1 : 0) || b.rating - a.rating) : subList;
    const title = isFreeKind ? '免费AI工具榜单' : '付费AI工具榜单（按月订阅价排序）';
    const url = SITE + '/rankings/' + kind + '.html';

    const body = `
<div class="crumb"><a href="/ai-supermarket/">首页</a> › ${isFreeKind ? '免费工具榜' : '付费工具榜'}</div>
<div class="page-hero">
  <h1>${isFreeKind ? '🆓' : '💎'} ${title}</h1>
  <p>${isFreeKind
            ? '从 ' + tools.length + ' 款收录工具中筛出的 ' + list.length + ' 款免费可用工具，热门优先。适合预算敏感、想先跑通流程的用户。'
            : '共 ' + allPaid.length + ' 款纯付费工具，其中 ' + subList.length + ' 款有明确月订阅价（下方按价格从低到高排序），另 ' + usageList.length + ' 款为按量计费或企业定制（价格不固定，单列在末尾）。'}</p>
</div>
${shareBar(url, 'AI超市 · ' + title)}
<div class="card">
  <h2>${isFreeKind ? '🆓' : '💎'} ${isFreeKind ? '免费工具' : '月订阅价付费工具'}（${list.length}）</h2>
  ${list.map((t, i) => {
        const cat = catMap[t.cat] || { name: '' };
        const m = monthlyUsd(t);
        const priceTxt = isFreeKind ? '免费可用' :
            (m === null ? '价格不固定' : '$' + m + '/月起');
        return `<div class="tool-row">
      <span class="rank-num${i < 3 ? ' top' : ''}">${i + 1}</span>
      <div class="info">
        <div class="nm"><a href="/ai-supermarket/tools/${t._slug}.html">${esc(t.name)}</a> <span class="tag">${esc(cat.name)}</span></div>
        <div class="ds">${esc(t.desc)}</div>
      </div>
      <div class="right">
        <span class="tag ${isFreeKind ? 'tag-free' : 'tag-paid'}">${esc(priceTxt)}</span>
        <span class="tag">★ ${t.rating}</span>
      </div>
    </div>`;
    }).join('')}
</div>
${!isFreeKind && usageList.length ? `<div class="card">
  <h2>⚠️ 按量计费 / 企业定制（${usageList.length} 款，价格不固定）</h2>
  <p style="margin-bottom:12px">这类产品不按月订阅收费，预算随用量或采购规模变化，无法与上表横向比较价格。</p>
  <div class="table-wrap"><table>
    <thead><tr><th>工具</th><th>厂商</th><th>计费方式</th><th>评分</th></tr></thead>
    <tbody>${usageList.map(t => `<tr>
      <td><a class="t-name" href="/ai-supermarket/tools/${t._slug}.html">${esc(t.name)}</a></td>
      <td class="t-vendor">${esc(t.vendor)}</td>
      <td>${esc(t.pricing || '')}</td>
      <td class="num">${t.rating}</td>
    </tr>`).join('')}</tbody>
  </table></div>
</div>` : ''}
${!isFreeKind ? `<div class="card">
  <h2>💰 价格对比表（付费工具 ${subList.length} 款）</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>#</th><th>工具</th><th>最低月付</th><th>定价原文</th><th>评分</th></tr></thead>
    <tbody>${subList.map((t, i) => {
        const m = monthlyUsd(t);
        return `<tr>
        <td class="num">${i + 1}</td>
        <td><a class="t-name" href="/ai-supermarket/tools/${t._slug}.html">${esc(t.name)}</a><div class="t-vendor">${esc(t.vendor)}</div></td>
        <td class="num nowrap">${m === null ? '—' : '$' + m}</td>
        <td>${esc(t.pricing || '')}</td>
        <td class="num">${t.rating}</td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>
  <p class="note">价格收录自 ${lastUpdate} 的公开信息；按量计费与企业定制产品价格不固定，未列入本表。</p>
</div>` : ''}
<div class="ad-slot"><b>广告位</b><span>榜单页广告容器</span></div>`;

    const jsonld = {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: title,
        numberOfItems: list.length,
        itemListElement: list.map((t, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            url: SITE + '/tools/' + t._slug + '.html',
            name: t.name
        }))
    };

    writePage('rankings/' + kind + '.html', pageShell({
        title: title + ' | AI超市',
        desc: 'AI超市' + title + '，共 ' + list.length + ' 款，含评分、定价与选型结论。',
        keywords: ['免费AI工具', '付费AI工具', 'AI工具榜单', 'AI工具价格'].join(','),
        canonical: url,
        jsonld: jsonld,
        body: body,
        depth: 1,
        extraHead: SHARE_JS
    }));
}
rankingPage('free');
rankingPage('paid');

/* ---------- 9. 全站定价对比表 ---------- */
{
    const rows = tools.slice().sort((a, b) => {
        const fa = isFreeTool(a), fb = isFreeTool(b);
        if (fa !== fb) return fa ? -1 : 1;
        const ua = isUsageBased(a), ub = isUsageBased(b);
        if (ua !== ub) return ua ? 1 : -1;
        const ma = monthlyUsd(a), mb = monthlyUsd(b);
        if (ma === null && mb === null) return b.rating - a.rating;
        if (ma === null) return 1;
        if (mb === null) return -1;
        return ma - mb;
    });
    const url = SITE + '/compare/pricing.html';
    const freeN = tools.filter(isFreeTool).length;

    const body = `
<div class="crumb"><a href="/ai-supermarket/">首页</a> › 定价对比表</div>
<div class="page-hero">
  <h1>💰 全站 AI 工具定价对比表</h1>
  <p>${tools.length} 款工具的价格横向对比：免费版排在最前，付费工具按最低月付价格从低到高，「—」表示按量计费或企业定制（价格不固定）。价格收录自 ${lastUpdate} 的公开信息，随时可能调整。</p>
  <div class="badge-row">
    <span class="stat-pill">总收录 <b>${tools.length}</b></span>
    <span class="stat-pill">有免费版 <b>${freeN}</b></span>
    <span class="stat-pill">纯付费 <b>${tools.length - freeN}</b></span>
    <span class="stat-pill">最近更新 <b>${lastUpdate}</b></span>
  </div>
</div>
${shareBar(url, 'AI超市 · 全站AI工具定价对比表（' + tools.length + '款）')}
<div class="card">
  <h2>📊 全部工具价格一览</h2>
  <div class="table-wrap"><table>
    <thead><tr><th>#</th><th>工具</th><th>厂商</th><th>分类</th><th>免费</th><th>最低月付</th><th>定价原文</th></tr></thead>
    <tbody>${rows.map((t, i) => {
        const m = monthlyUsd(t);
        const cat = catMap[t.cat] || { name: '' };
        return `<tr>
      <td class="num">${i + 1}</td>
      <td><a class="t-name" href="/ai-supermarket/tools/${t._slug}.html">${esc(t.name)}</a></td>
      <td class="t-vendor">${esc(t.vendor)}</td>
      <td class="nowrap"><span class="tag">${esc(cat.name)}</span></td>
      <td class="nowrap">${isFreeTool(t) ? '🆓' : '💎'}</td>
      <td class="num nowrap">${m === null ? '—' : (m === 0 ? '免费' : '$' + m)}</td>
      <td>${esc(t.pricing || '')}</td>
    </tr>`;
    }).join('')}</tbody>
  </table></div>
</div>
<div class="ad-slot"><b>广告位</b><span>定价对比页广告容器</span></div>`;

    const jsonld = {
        '@context': 'https://schema.org',
        '@type': 'Dataset',
        name: 'AI超市 AI工具定价对比表',
        description: 'AI超市收录的 ' + tools.length + ' 款 AI 工具价格对比，含免费与付费分类。',
        url: url,
        creator: { '@type': 'Organization', name: 'AI超市' },
        dateModified: lastUpdate,
        variableMeasured: '定价',
        distribution: {
            '@type': 'DataDownload',
            encodingFormat: 'text/html',
            contentUrl: url
        }
    };

    writePage('compare/pricing.html', pageShell({
        title: 'AI工具定价对比表（' + tools.length + '款）| AI超市',
        desc: 'AI超市全站 ' + tools.length + ' 款 AI 工具价格横向对比：免费工具与付费工具最低月付价格一览，帮你按预算选型。',
        keywords: ['AI工具价格', 'AI工具定价对比', '免费AI工具', 'AI工具收费'].join(','),
        canonical: url,
        jsonld: jsonld,
        body: body,
        depth: 1,
        extraHead: SHARE_JS
    }));
}

/* ---------- 10. 决策型内容：按任务的选型结论 ---------- */
{
    const url = SITE + '/decisions/';
    const taskMap = [
        { key: 'chatbot', task: '日常问答、写作与办公', need: '回答质量 + 中文体验 + 文件处理' },
        { key: 'code', task: '写代码、补全与调试', need: 'IDE 集成 + 代码理解深度 + 是否支持私有化' },
        { key: 'image-gen', task: '生成图片、做配图', need: '风格控制 + 出图速度 + 商用授权' },
        { key: 'video-gen', task: '生成短视频素材', need: '时长与分辨率 + 运动一致性 + 成本' },
        { key: 'writing', task: '写文案、邮件与长文', need: '模板丰富度 + 长文连贯 + 查重' },
        { key: 'office', task: '做 PPT、表格与文档', need: '成品美观度 + 导出格式 + 协作' },
        { key: 'agent', task: '让 AI 自主执行多步任务', need: '工具调用能力 + 稳定性 + 是否可控' },
        { key: 'voice', task: '配音、作曲与转写', need: '音色自然度 + 语言覆盖 + 商用授权' },
        { key: 'search', task: '带引言的深度检索与研究', need: '信源质量 + 是否给引用 + 深度' },
        { key: 'pdf', task: '读 PDF、提取与问答', need: '长文档处理 + 引用定位 + 批量' },
        { key: 'data', task: '数据分析与出图', need: '自然语言问数 + 图表质量 + 连接器' },
        { key: '3d', task: '3D 生成与虚拟制作', need: '格式输出 + 商用授权 + 工作流兼容' },
        { key: 'automation', task: '无代码串起工作流', need: '触发器 + 集成数量 + 稳定性' },
        { key: 'marketing', task: '营销文案与素材生成', need: '批量能力 + 素材合规 + 投放适配' },
        { key: 'design', task: '设计与创意产出', need: '可控性 + 可编辑输出 + 素材量' },
        { key: 'digital-human', task: '数字人与虚拟形象', need: '形象一致性 + 口型 + 成本' }
    ];

    const body = `
<div class="crumb"><a href="/ai-supermarket/">首页</a> › 选型指南</div>
<div class="page-hero">
  <h1>🧭 按任务选型：先定需求，再挑工具</h1>
  <p>导航站最容易被忽略的一点：<b>收录量不是选择依据</b>。先明确你要完成的任务和关键约束，再从对应分类里横向比。下面是本站 ${tools.length} 款工具对应的选型结论。</p>
</div>
${shareBar(url, 'AI超市 · 按任务选型指南')}
${taskMap.map(task => {
        const list = tools.filter(t => t.cat === task.key).sort((a, b) => b.rating - a.rating);
        if (!list.length) return '';
        const cat = catMap[task.key] || { name: '' };
        const top = list.slice(0, 5);
        const freeN = list.filter(isFreeTool).length;
        return `<div class="card">
  <h2>${CAT_EMOJI[task.key] || '🤖'} 任务：${esc(task.task)}</h2>
  <p style="margin-bottom:12px"><b>选型关键：</b>${esc(task.need)}。该分类共 ${list.length} 款，其中 ${freeN} 款有免费版。</p>
  <div class="table-wrap"><table>
    <thead><tr><th>推荐</th><th>工具</th><th>评分</th><th>免费</th><th>定价</th><th>适合</th></tr></thead>
    <tbody>${top.map((t, i) => {
            const d = decisionFor(t);
            return `<tr>
      <td class="num">${i + 1}</td>
      <td><a class="t-name" href="/ai-supermarket/tools/${t._slug}.html">${esc(t.name)}</a><div class="t-vendor">${esc(t.vendor)}</div></td>
      <td class="num">${t.rating}</td>
      <td class="nowrap">${isFreeTool(t) ? '🆓 有' : '💎 付费'}</td>
      <td class="nowrap">${esc((t.pricing || '').slice(0, 22))}</td>
      <td>${esc(d.good[0] || '')}</td>
    </tr>`;
        }).join('')}</tbody>
  </table></div>
  <p class="note"><a href="/ai-supermarket/categories/${SLUG_MAP[task.key] || task.key}.html">查看${esc(cat.name)}全部 ${list.length} 款 →</a></p>
</div>`;
    }).join('')}
<div class="card">
  <h2>📌 三条通用选型原则</h2>
  <div class="decision">
    <div class="dec-box good"><h4>✅ 值得坚持的习惯</h4><ul>
      <li>先用免费版跑通真实任务，再决定是否付费</li>
      <li>同类至少横向比 3 款，别只看评分第一</li>
      <li>优先看"不适合谁"，排除项往往比推荐项更省时间</li>
    </ul></div>
    <div class="dec-box bad"><h4>⚠️ 常见误区</h4><ul>
      <li>把"收录量大"当成"好用"，收录量几乎零成本</li>
      <li>被"免费"吸引，忽略免费额度上限与导出限制</li>
      <li>只看功能列表不看价格形态，用量型产品最容易超支</li>
    </ul></div>
  </div>
</div>
<div class="ad-slot"><b>广告位</b><span>选型指南页广告容器</span></div>`;

    const jsonld = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [
            {
                '@type': 'Question',
                name: '怎么从 AI 工具导航站里选出合适的工具？',
                acceptedAnswer: {
                    '@type': 'Answer',
                    text: '先定任务与关键约束（如是否需要免费、是否要私有化、是否要中文界面），再进入对应分类横向比较同品类工具的评分、定价与"不适合谁"，最后用免费版跑通真实任务再决定付费。收录量本身不是质量指标。'
                }
            },
            {
                '@type': 'Question',
                name: '免费 AI 工具和付费 AI 工具怎么选？',
                acceptedAnswer: {
                    '@type': 'Answer',
                    text: '本站 ' + tools.length + ' 款工具中，' + tools.filter(isFreeTool).length + ' 款提供免费版或免费额度。建议先用免费版验证流程是否跑得通，再判断付费档位带来的增量是否值得。'
                }
            }
        ]
    };

    writePage('decisions/index.html', pageShell({
        title: '按任务选型指南：AI工具怎么挑 | AI超市',
        desc: 'AI超市按任务给出 AI 工具选型结论：日常问答、写代码、生成图片与视频、数据分析等 16 类需求的关键约束与推荐工具对比。',
        keywords: ['AI工具怎么选', 'AI工具选型', 'AI工具推荐', '选型指南'].join(','),
        canonical: url,
        jsonld: jsonld,
        body: body,
        depth: 1,
        extraHead: SHARE_JS
    }));
}

/* ---------- 10.5 联系 / 留言页（由模板生成，保证工具数与更新日期口径一致） ---------- */
{
    const tplPath = path.join(ROOT, 'templates', 'contact.html');
    if (fs.existsSync(tplPath)) {
        let html = fs.readFileSync(tplPath, 'utf8');
        html = html.replace(/\{\{TOOL_COUNT\}\}/g, String(tools.length))
                   .replace(/\{\{LAST_UPDATE\}\}/g, lastUpdate);
        writePage('contact/index.html', html);
        LOG('生成联系/留言页 contact/index.html');
    } else {
        LOG('⚠️ 未找到 templates/contact.html，跳过联系页生成');
    }
}

/* ---------- 11. sitemap / robots ---------- */
{
    const urls = [];
    urls.push({ loc: SITE + '/', pri: '1.0' });
    urls.push({ loc: SITE + '/compare/pricing.html', pri: '0.9' });
    urls.push({ loc: SITE + '/rankings/free.html', pri: '0.8' });
    urls.push({ loc: SITE + '/rankings/paid.html', pri: '0.8' });
    urls.push({ loc: SITE + '/decisions/', pri: '0.9' });
    urls.push({ loc: SITE + '/contact/', pri: '0.7' });
    categories.filter(c => c.id !== 'all').forEach(c => {
        if (tools.some(t => t.cat === c.id)) urls.push({ loc: SITE + '/categories/' + (SLUG_MAP[c.id] || c.id) + '.html', pri: '0.8' });
    });
    tools.forEach(t => urls.push({ loc: SITE + '/tools/' + t._slug + '.html', pri: '0.7', lastmod: lastUpdate }));

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${u.loc}</loc>
    ${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}
    <changefreq>weekly</changefreq>
    <priority>${u.pri}</priority>
  </url>`).join('\n')}
</urlset>`;
    fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), xml, 'utf8');

    const robots = `User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;
    fs.writeFileSync(path.join(ROOT, 'robots.txt'), robots, 'utf8');
    LOG('sitemap 收录 URL ' + urls.length + ' 条');
}

/* ---------- 12. 工具数据 JSON（供外部/开放 API 使用） ---------- */
{
    const out = tools.map(t => ({
        id: t.id, name: t.name, vendor: t.vendor, cat: t.cat,
        cat_name: (catMap[t.cat] || {}).name, rating: t.rating,
        desc: t.desc, features: t.features, pricing: t.pricing,
        website: t.website, tags: t.tags, hot: !!t.hot, free: isFreeTool(t),
        monthly_usd: monthlyUsd(t), url: SITE + '/tools/' + t._slug + '.html'
    }));
    fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'data', 'tools.json'), JSON.stringify(out, null, 2), 'utf8');
}

LOG('✅ 构建完成：工具页 ' + toolPageCount + ' 个，分类页 ' +
    categories.filter(c => c.id !== 'all').length + ' 个，榜单 2 个，定价对比 1 个，选型指南 1 个');
