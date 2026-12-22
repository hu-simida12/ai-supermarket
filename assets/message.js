/* =============================================================================
 * AI超市 · 联系方式 / 留言 / 站内信 脚本
 * -----------------------------------------------------------------------------
 * 纯静态站无后端，留言与站内信均以 GitHub Issues 作为存储层：
 *   - 访客留言 → 一个 issue（带 label: message）
 *   - 站方回复 → 该 issue 的评论，前端读取后展示为"站内信"线程
 *   - 提交方式：预填跳转 GitHub 新建 issue 页面（无需任何后端与 token）
 *   - 读取方式：GitHub 公开 API（匿名可读，无需 token）
 * 本地同时保存一份到 localStorage，保证"我的留言"可离线查看与追踪回复状态。
 * ============================================================================= */
(function () {
    'use strict';

    var CONFIG = {
        owner: 'hu-simida12',
        repo: 'ai-supermarket',
        label: 'message',
        email: '715786327@qq.com',
        wechat: '15811238817',
        phone: '15811238817'
    };
    window.AISUP_CONTACT = CONFIG;

    var API = 'https://api.github.com/repos/' + CONFIG.owner + '/' + CONFIG.repo;
    var LS_KEY = 'aisup_my_messages';

    /* ---------- 工具：格式化 ---------- */
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function timeAgo(iso) {
        var d = new Date(iso);
        var s = Math.floor((Date.now() - d.getTime()) / 1000);
        if (s < 60) return '刚刚';
        if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
        if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
        if (s < 2592000) return Math.floor(s / 86400) + ' 天前';
        var y = d.getFullYear(), m = d.getMonth() + 1, dd = d.getDate();
        return y + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
    }
    function toast(msg, ms) {
        var t = document.getElementById('mbToast');
        if (!t) {
            t = document.createElement('div');
            t.id = 'mbToast';
            t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#1e293b;border:1px solid #334155;color:#e2e8f0;padding:11px 20px;border-radius:99px;font-size:.86rem;z-index:9999;box-shadow:0 6px 24px rgba(0,0,0,.4);opacity:0;transition:opacity .25s;pointer-events:none;max-width:88vw;text-align:center';
            document.body.appendChild(t);
        }
        t.textContent = msg;
        requestAnimationFrame(function () { t.style.opacity = '1'; });
        clearTimeout(window.__mbToastT);
        window.__mbToastT = setTimeout(function () { t.style.opacity = '0'; }, ms || 2600);
    }
    window.mbToast = toast;

    function copy(text) {
        if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
        return new Promise(function (res, rej) {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;left:-9999px';
            document.body.appendChild(ta);
            ta.select();
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (e) { }
            document.body.removeChild(ta);
            ok ? res() : rej();
        });
    }
    window.mbCopy = copy;

    /* ---------- 留言类型 ---------- */
    var TYPES = [
        { id: 'suggest', name: '工具收录建议', icon: '➕', desc: '推荐值得收录的 AI 工具，或申请修改已有条目' },
        { id: 'report', name: '错误反馈', icon: '🐞', desc: '链接失效、定价过期、描述有误等' },
        { id: 'cooperate', name: '商务合作', icon: '🤝', desc: '广告投放、联盟推广、付费收录等' },
        { id: 'other', name: '其他反馈', icon: '💬', desc: '使用体验、功能建议、吐槽都可以' }
    ];
    window.MB_TYPES = TYPES;

    /* ---------- 构造 GitHub 新建 issue 链接（预填正文） ---------- */
    function buildIssueUrl(form) {
        var typeName = (TYPES.filter(function (t) { return t.id === form.type; })[0] || TYPES[3]).name;
        var lines = [];
        lines.push('## ' + typeName + '（来自 AI超市 留言板）');
        lines.push('');
        lines.push('**留言人：** ' + (form.name || '匿名') + (form.contact ? '　`' + form.contact + '`' : ''));
        lines.push('**来源页面：** ' + (form.page || '未知'));
        lines.push('**提交时间：** ' + new Date().toLocaleString('zh-CN'));
        lines.push('');
        lines.push('---');
        lines.push('');
        lines.push(form.content);
        lines.push('');
        lines.push('---');
        lines.push('');
        lines.push('<!-- 由 AI超市留言板自动生成；站方回复将直接显示为站内信 -->');
        lines.push('<!-- 联系方式：' + (form.contact || '未留') + ' -->');
        var body = lines.join('\n');
        return 'https://github.com/' + CONFIG.owner + '/' + CONFIG.repo +
            '/issues/new?title=' + encodeURIComponent('[' + typeName + '] ' + (form.content || '').slice(0, 40)) +
            '&labels=' + encodeURIComponent(CONFIG.label) +
            '&body=' + encodeURIComponent(body);
    }
    window.mbBuildIssueUrl = buildIssueUrl;

    /* ---------- 本地保存"我的留言" ---------- */
    function readMine() {
        try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch (e) { return []; }
    }
    function saveMine(list) {
        try { localStorage.setItem(LS_KEY, JSON.stringify(list.slice(0, 20))); } catch (e) { }
    }
    function addMine(rec) {
        var list = readMine();
        list.unshift(rec);
        saveMine(list);
    }
    window.mbReadMine = readMine;

    /* ---------- 渲染"我的留言"（本地） ---------- */
    function renderMine() {
        var box = document.getElementById('mbMineBox');
        if (!box) return;
        var list = readMine();
        if (!list.length) {
            box.innerHTML = '<div class="mb-empty">还没有提交过留言。提交后可在这里追踪站方回复。</div>';
            return;
        }
        box.innerHTML = list.map(function (m) {
            var st = m.replies && m.replies.length
                ? '<span class="mb-badge ok">已回复 ' + m.replies.length + ' 条</span>'
                : '<span class="mb-badge wait">待回复</span>';
            return '<div class="mb-item">' +
                '<div class="mb-item-hd"><span class="mb-badge">' + esc(m.typeName) + '</span>' + st +
                '<span class="mb-time">' + esc(m.time) + '</span></div>' +
                '<div class="mb-item-body">' + esc(m.content) + '</div>' +
                (m.replies && m.replies.length ? m.replies.map(function (r) {
                    return '<div class="mb-reply"><b>' + esc(r.author) + '</b><span>' + esc(r.time) + '</span><p>' + esc(r.text) + '</p></div>';
                }).join('') : '') +
                (m.issueUrl ? '<a class="mb-link" href="' + esc(m.issueUrl) + '" target="_blank" rel="noopener">在 GitHub 查看完整对话 →</a>' : '') +
                '</div>';
        }).join('');
    }
    window.mbRenderMine = renderMine;

    /* ---------- 读取公开留言（GitHub Issues 公开 API） ---------- */
    function fetchPublicMessages(cb) {
        /* 超时保护：8 秒内无响应即按失败处理，避免永远停在"加载中" */
        var done = false;
        var timer = setTimeout(function () {
            if (!done) { done = true; cb(null); }
        }, 8000);
        fetch(API + '/issues?state=all&labels=' + CONFIG.label + '&per_page=30')
            .then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(function (list) {
                if (done) return;
                done = true; clearTimeout(timer);
                if (!Array.isArray(list)) { cb([]); return; }
                cb(list.filter(function (i) { return !i.pull_request; }));
            })
            .catch(function () {
                if (done) return;
                done = true; clearTimeout(timer);
                cb(null);
            });
    }
    window.mbFetchPublic = fetchPublicMessages;

    function renderPublic(list) {
        var box = document.getElementById('mbPublicBox');
        if (!box) return;
        if (list === null) {
            box.innerHTML = '<div class="mb-empty">留言列表暂时无法加载（GitHub API 限流或网络问题），可稍后刷新。' +
                '<br>急事可直接联系：微信 15811238817 · 邮箱 715786327@qq.com</div>';
            return;
        }
        if (!list.length) {
            box.innerHTML = '<div class="mb-empty">还没有公开留言，来做第一个留言的人吧 👇</div>';
            return;
        }
        box.innerHTML = list.map(function (i) {
            var title = esc(i.title || '').replace(/^\[[^\]]+\]\s*/, '');
            var body = esc(i.body || '').replace(/<!--[\s\S]*?-->/g, '').replace(/^##.*$/gm, '').replace(/---/g, '').trim();
            var replies = i.comments || 0;
            return '<div class="mb-item">' +
                '<div class="mb-item-hd"><span class="mb-badge">' + esc((i.labels && i.labels[0] && i.labels[0].name) || '留言') + '</span>' +
                (replies ? '<span class="mb-badge ok">已回复 ' + replies + ' 条</span>' : '') +
                '<span class="mb-time">' + timeAgo(i.created_at) + '</span></div>' +
                '<div class="mb-item-body">' + title + '</div>' +
                (body ? '<div class="mb-item-body muted">' + body.slice(0, 400) + (body.length > 400 ? '…' : '') + '</div>' : '') +
                '</div>';
        }).join('');
    }

    /* ---------- 读取某条留言的回复（站内信） ---------- */
    function refreshReplies() {
        var mine = readMine();
        if (!mine.length) return;
        var pending = mine.filter(function (m) { return m.number && (!m.replies || !m.replies.length); });
        if (!pending.length) {
            /* 已有回复的也重新拉一次，保持最新 */
            pending = mine.filter(function (m) { return m.number; });
            if (!pending.length) return;
        }
        pending.forEach(function (m) {
            fetch(API + '/issues/' + m.number + '/comments')
                .then(function (r) { return r.json(); })
                .then(function (cs) {
                    if (!Array.isArray(cs) || !cs.length) return;
                    m.replies = cs.map(function (c) {
                        return { author: c.user ? c.user.login : '站方', text: c.body, time: timeAgo(c.created_at) };
                    });
                    saveMine(mine);
                    renderMine();
                })
                .catch(function () { });
        });
    }
    window.mbRefreshReplies = refreshReplies;

    /* ---------- 表单提交 ---------- */
    function handleSubmit(e) {
        e.preventDefault();
        var form = e.target;
        var content = (form.content.value || '').trim();
        if (content.length < 5) { toast('留言内容太短了，至少 5 个字'); return; }
        if (content.length > 3000) { toast('留言内容过长，请精简到 3000 字以内'); return; }

        /* 蜜罐字段：正常用户看不到，机器人会填 */
        if (form.website && form.website.value) { toast('提交失败'); return; }

        var data = {
            type: form.type.value,
            typeName: (TYPES.filter(function (t) { return t.id === form.type.value; })[0] || TYPES[3]).name,
            name: (form.name.value || '').trim(),
            contact: (form.contact.value || '').trim(),
            content: content,
            page: location.href,
            time: new Date().toLocaleString('zh-CN')
        };

        var url = buildIssueUrl(data);
        data.issueUrl = url;
        addMine(data);
        renderMine();

        /* 打开 GitHub 预填页面，用户确认后即发布 */
        var w = window.open(url, '_blank', 'noopener');
        if (!w) {
            toast('浏览器拦截了新窗口，请允许弹窗后重试');
        } else {
            toast('已打开 GitHub 留言页，确认内容后点「Submit new issue」即发布');
        }
    }
    window.mbHandleSubmit = handleSubmit;

    /* ---------- 复制联系方式 ---------- */
    function bindCopy(sel, value, label) {
        document.querySelectorAll(sel).forEach(function (b) {
            b.addEventListener('click', function () {
                copy(value).then(function () { toast('✅ ' + label + '已复制：' + value); })
                    .catch(function () { toast('复制失败，请手动记录：' + value); });
            });
        });
    }

    /* ---------- 启动 ---------- */
    function boot() {
        var form = document.getElementById('mbForm');
        if (form) form.addEventListener('submit', handleSubmit);

        bindCopy('[data-copy-wx]', CONFIG.wechat, '微信号');
        bindCopy('[data-copy-mail]', CONFIG.email, '邮箱');

        /* 类型切换时更新说明 */
        var typeSel = document.getElementById('mbType');
        var typeDesc = document.getElementById('mbTypeDesc');
        if (typeSel && typeDesc) {
            var updateDesc = function () {
                var t = TYPES.filter(function (x) { return x.id === typeSel.value; })[0];
                if (t) typeDesc.textContent = t.icon + ' ' + t.desc;
            };
            typeSel.addEventListener('change', updateDesc);
            updateDesc();
        }

        /* 预填：?type=report&tool=ChatGPT */
        var q = new URLSearchParams(location.search);
        if (q.get('type') && typeSel) typeSel.value = q.get('type');
        if (q.get('tool')) {
            var c = document.getElementById('mbContent');
            if (c && !c.value) c.value = '关于「' + q.get('tool') + '」的反馈：';
        }
        if (q.get('from')) {
            var c2 = document.getElementById('mbContent');
            if (c2 && !c2.value) c2.value = '（来自 ' + q.get('from') + '）';
        }

        renderMine();
        fetchPublicMessages(renderPublic);
        refreshReplies();

        /* 每 90 秒刷新一次公开留言与回复状态 */
        setInterval(function () {
            fetchPublicMessages(renderPublic);
            refreshReplies();
        }, 90000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
