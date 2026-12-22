window.__ModuleLoader__.load({
  id: '@yiqirq/dsh-remote-client',
  factory(require) {
    var React = require('react');
    var h = React.createElement;
    var useState = React.useState;
    var useEffect = React.useEffect;
    var API = '/remote-dsh/api';
    var box = '1px solid rgba(128,128,128,0.4)';
    var btnBase = { border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 13 };
    var S = {
      wrap: { display: 'flex', flexDirection: 'column', height: '100%', fontFamily: 'system-ui,sans-serif', fontSize: 13, color: 'inherit', padding: 8, boxSizing: 'border-box' },
      title: { fontWeight: 600, fontSize: 15, marginBottom: 8 }, row: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 },
      hint: { opacity: 0.65, fontSize: 12, marginBottom: 8 }, err: { color: '#e5484d', fontSize: 12, marginBottom: 8, whiteSpace: 'pre-wrap' },
      ask: { border: '1px solid rgba(74,108,247,0.6)', borderRadius: 6, padding: 10, marginBottom: 8 }, frame: { flex: 1, border: 0, width: '100%', minHeight: 200, marginTop: 8 },
      bar: { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', borderBottom: '1px solid rgba(128,128,128,0.3)' }, label: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11, opacity: 0.7 },
      select: { flex: 1, minWidth: 0, padding: '6px 8px', background: 'rgba(0,0,0,0.2)', color: 'inherit', border: box, borderRadius: 4 },
      btn: Object.assign({ padding: '6px 14px', background: 'rgba(74,108,247,0.9)', color: '#fff' }, btnBase), btn2: Object.assign({ padding: '6px 12px', background: 'rgba(128,128,128,0.3)', color: 'inherit' }, btnBase), btn3: Object.assign({ padding: '2px 8px', background: 'rgba(128,128,128,0.3)', color: 'inherit', fontSize: 11 }, btnBase),
      log: { maxHeight: 160, overflow: 'auto', fontFamily: 'ui-monospace,Consolas,monospace', fontSize: 11, background: 'rgba(0,0,0,0.15)', borderRadius: 4, padding: 6, marginBottom: 8, whiteSpace: 'pre-wrap' },
      version: { fontSize: 11, marginBottom: 8, padding: '6px 8px', border: box, borderRadius: 4, lineHeight: 1.5 }, spin: { display: 'inline-block', width: 12, height: 12, border: '2px solid rgba(128,128,128,0.35)', borderTopColor: 'currentColor', borderRadius: '50%', animation: 'dshrc-spin 0.8s linear infinite' },
      ok: { color: '#2e9e5b' }, bad: { color: '#e5484d' }, dHead: { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid rgba(128,128,128,0.3)' }, dTitle: { flex: 1, fontWeight: 600, fontSize: 15 },
      dClose: { border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: '2px 8px', borderRadius: 4, opacity: 0.7 }, dBody: { padding: '12px 14px', overflow: 'auto', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' },
      overlay: { position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)' },
      dialog: { position: 'relative', zIndex: 1, width: 'min(560px, 92vw)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', background: 'var(--dsw-color-bg-container, #fff)', color: 'var(--dsw-color-text-primary, #1f2329)', borderRadius: 10, boxShadow: '0 12px 40px rgba(0,0,0,0.3)', fontFamily: 'system-ui,sans-serif', fontSize: 13, overflow: 'hidden' },
      modal: { width: 'min(560px, 92vw)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', background: 'var(--dsw-color-bg-container, #fff)', color: 'var(--dsw-color-text-primary, #1f2329)', borderRadius: 10, boxShadow: '0 12px 40px rgba(0,0,0,0.3)', fontFamily: 'system-ui,sans-serif', fontSize: 13, overflow: 'hidden' },
      mHead: { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid rgba(128,128,128,0.3)', fontWeight: 600 }, mBody: { padding: '12px 14px', overflow: 'auto' },
      prog: { border: box, borderRadius: 4, padding: '6px 8px', marginBottom: 8, fontSize: 11 }, progHead: { display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4, fontWeight: 600 }, progSlow: { fontWeight: 400, opacity: 0.7 },
      progRow: { display: 'flex', alignItems: 'center', gap: 6, lineHeight: '16px' }, progName: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, progMs: { width: 44, textAlign: 'right', fontFamily: 'ui-monospace,Consolas,monospace', opacity: 0.8 },
      progBarWrap: { width: 60, height: 5, background: 'rgba(128,128,128,0.25)', borderRadius: 3, overflow: 'hidden' }, progBar: { height: '100%', background: 'rgba(74,108,247,0.85)' }, progNote: { marginTop: 4, opacity: 0.6, fontFamily: 'ui-monospace,Consolas,monospace', whiteSpace: 'pre-wrap' },
    };
    var ROW = { display: 'flex', gap: 8, marginTop: 8 };
    var HINT = { same: '版本一致', 'remote-newer': '远端更新 → 建议手动更新桌面端', 'remote-older': '本地更新 → 建议在服务器上更新 DSH' };
    var BUSY = ['probing', 'installing', 'starting', 'takeover', 'applying', 'leaving', 'restarting'];
    var SHOW_PROGRESS = ['takeover', 'confirm-takeover', 'confirm-restart-remote', 'applying', 'restarting', 'restarted', 'leaving', 'need-restart'];
    // Open state for the modal dialog, shared by the sidebar entry and the shell.overlay occupant.
    var dialogOpen = false, dialogSubs = [];
    function setDialogOpen(next) { dialogOpen = next === true; dialogSubs.slice().forEach(function (fn) { try { fn(dialogOpen); } catch (_e) {} }); }
    function useDialogOpen() {
      var pair = useState(dialogOpen), set = pair[1];
      useEffect(function () { dialogSubs.push(set); return function () { dialogSubs = dialogSubs.filter(function (fn) { return fn !== set; }); }; }, []);
      return pair[0];
    }
    // Sidebar entry: opens the modal instead of selecting a main panel. A native capture listener stops the row's own click (mouse and Enter/Space).
    function ICON() {
      var ref = { el: null };
      function open(e) { if (e && typeof e.preventDefault === 'function') e.preventDefault(); if (e && typeof e.stopPropagation === 'function') e.stopPropagation(); setDialogOpen(true); }
      useEffect(function () {
        var el = ref.el, button = el && typeof el.closest === 'function' ? el.closest('button') : null;
        if (!button || typeof button.addEventListener !== 'function') return;
        button.addEventListener('click', open, true);
        return function () { button.removeEventListener('click', open, true); };
      }, []);
      return h('span', { ref: function (el) { ref.el = el; }, onClick: open, style: { display: 'inline-flex' } },
        h('svg', { width: 20, height: 20, viewBox: '0 0 20 20', fill: 'none' }, h('circle', { cx: 10, cy: 10, r: 8, stroke: 'currentColor', strokeWidth: 1.5 }), h('path', { d: 'M10 6v4l3 3', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' })));
    }
    // Readable Chinese error text; unknown technical detail stays in parentheses.
    var ERROR_TABLE = [['Connection timed out', '连接超时'], ['Operation timed out', '操作超时'], ['timed out', '操作超时'], ['Connection refused', '连接被拒绝'], ['Could not resolve hostname', '无法解析主机名'], ['No route to host', '无法路由到该主机'], ['Host key verification failed', '主机密钥校验失败'], ['Permission denied', '没有权限'], ['No such file or directory', '文件或目录不存在'], ['request body too large', '请求内容过大'], ['cross-origin request refused', '拒绝跨域请求'], ['request failed', '请求失败']];
    function errText(e) {
      var msg = (e && e.message ? String(e.message) : String(e == null ? '' : e)).trim(), m;
      if ((m = /^([A-Za-z_$][\w$]*) is not defined$/.exec(msg))) return '内部错误：' + m[1] + ' 未定义';
      if ((m = /^([A-Za-z_$][\w$]*) is not a function$/.exec(msg))) return '内部错误：' + m[1] + ' 不是函数';
      if ((m = /^Cannot read propert(?:y|ies) of (?:undefined|null) \(reading '([^']+)'\)$/.exec(msg))) return '内部错误：读取 ' + m[1] + ' 时对象为空';
      if ((m = /Cannot set propert(?:y|ies) of (?:undefined|null) \(setting '([^']+)'\)$/.exec(msg))) return '内部错误：设置 ' + m[1] + ' 时对象为空';
      if (/^(?:TypeError: )?Failed to fetch$/.test(msg) || /^NetworkError/.test(msg) || /^Load failed$/.test(msg)) return '无法连接本地服务，请确认桌面端仍在运行';
      if (/Unexpected token|is not valid JSON/i.test(msg)) return '返回数据格式异常';
      for (var i = 0; i < ERROR_TABLE.length; i++) {
        var key = ERROR_TABLE[i][0], at = msg.toLowerCase().indexOf(key.toLowerCase());
        if (at >= 0) return msg.slice(0, at) + ERROR_TABLE[i][1] + msg.slice(at + key.length);
      }
      if (msg && !/[\u4e00-\u9fff]/.test(msg)) return '操作失败（' + msg + '）';
      return msg || '未知错误';
    }
    function call(method, params) {
      var init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: method, params: params || {} }) };
      return fetch(API, init).then(function (res) { return res.json(); }).then(function (body) {
        if (!body.ok) throw new Error(errText(body.error || '请求失败'));
        return body.result;
      });
    }    function helpersOf(st) {
      var setPhase = st[2][1], setSteps = st[3][1], setErr = st[5][1];
      function push(line) { setSteps(function (prev) { return prev.concat([line]); }); }
      function run(method, params, ok, fail) { setErr(''); call(method, params || {}).then(ok).catch(function (e) { setErr(errText(e)); setPhase(fail || 'idle'); }); }
      return { push: push, run: run };
    }
    // Steps are { text, state: 'doing'|'ok'|'bad', detail? }; the connect modal
    // renders a live checklist (spinner / check / cross) as the flow advances.
    function begin(st, text) { st[3][1](function (prev) { return prev.concat([{ text: text, state: 'doing' }]); }); }
    function mark(st, state, detail) {
      var s = st[3][0], set = st[3][1];
      if (!s.length) return;
      var tail = s[s.length - 1];
      if (tail && tail.state === 'doing') set(s.slice(0, -1).concat([{ text: tail.text, state: state || 'ok', detail: detail || tail.detail }]));
    }
    function failOf(st, e) { mark(st, 'bad'); st[5][1](errText(e)); st[2][1]('idle'); }
    // The shell caches its URL once and has no restart IPC; the Host relaunches it.
    function restartShell(hp, setPhase, after) {
      hp.push('正在重启桌面端…窗口会自行重新打开。'); hp.run('restart-shell', {}, function (r) {
        if (!r || r.ok !== true) { hp.push('自动重启失败' + (r && r.reason ? '（' + r.reason + '）' : '') + '，请手动关闭并重新打开桌面端。'); setPhase('need-restart'); return; }
        hp.push('已重启。' + (after || '')); setPhase('restarted');
      }, 'restarting');
    }    function connectionOf(st, hp) {
      var alias = st[1][0], setPhase = st[2][1], setUrl = st[4][1], setOfficial = st[8][1];
      function startHost(target) {
        setPhase('starting');
        return call('start', { alias: target }).then(function (r) {
          mark(st, 'ok');
          hp.push(r.started ? '已启动，等待日志中的 URL' : '已在运行，复用日志中的 URL');
          hp.push('本地转发端口 ' + (new URL(r.url)).port + ' → 远端 ' + r.remotePort);
          setOfficial(''); setUrl(r.url); setPhase('ready');
        });
      }
      function connect() {
        if (!alias) return;
        setOfficial(''); setUrl(''); st[3][1]([]); setPhase('probing'); st[5][1]('');
        begin(st, 'SSH 连接 ' + alias + ' …');
        call('probe', { alias: alias }).then(function (p) {
          mark(st, 'ok');
          hp.push('dsh 路径: ' + (p.dshPath || '未找到'));
          if (p.missing) { begin(st, '远端没有安装 dsh，准备安装…'); setPhase('ask-install'); return; }
          begin(st, p.running ? '远端 web 已在运行（pid ' + p.pid + '），准备复用' : '远端 web 未运行，准备启动');
          startHost(alias).catch(function (e) { failOf(st, e); });
        }).catch(function (e) { failOf(st, e); });
      }
      function install() {
        setPhase('installing');
        call('install', { alias: alias }).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || '安装失败');
          hp.push('安装完成: ' + r.dshPath); mark(st, 'ok'); begin(st, '启动远端 web…');
          return startHost(alias);
        }).catch(function (e) { failOf(st, e); });
      }
      function disconnect() {
        call('stop', { alias: alias }).catch(function () { /* ignore */ });
        setOfficial(''); setUrl(''); setPhase('idle'); st[3][1]([]);
      }
      return { connect: connect, install: install, disconnect: disconnect };
    }
    // The token URL IS the official login link and its origin hosts the official
    // settings page, so the Host derives both; this entry may not require siblings.
    function officialOf(st, hp) {
      var alias = st[1][0], setErr = st[5][1], setOfficial = st[8][1];
      function info() { return call('login-info', { alias: alias }).then(function (r) { if (!r || !r.link) throw new Error('远端还没有连接，请先点「连接」。'); return r; }); }
      function copyLogin() {
        info().then(function (r) {
          if (typeof navigator === 'undefined' || !navigator.clipboard || !navigator.clipboard.writeText) throw new Error('当前环境不支持剪贴板，请从上方地址栏手动复制登录链接。');
          return navigator.clipboard.writeText(r.link);
        }).then(function () { setErr(''); hp.push('已复制官方登录链接（含 token，请当作密码保管）。'); }).catch(function (e) { setErr(errText(e)); });
      }
      function openOfficial() {
        info().then(function (r) {
          if (!r.entry) throw new Error('远端没有给出可打开的官方入口。');
          setOfficial(r.entry); setErr(''); hp.push('已打开官方入口：在应用内点「设置 → 远程连接」。');
        }).catch(function (e) { setErr(errText(e)); });
      }
      return { copyLogin: copyLogin, openOfficial: openOfficial, backHome: function () { setOfficial(''); } };
    }    function takeoverOf(st, hp) {
      var alias = st[1][0], setPhase = st[2][1], setErr = st[5][1];
      var setVerdict = st[6][1], setProbe = st[7][1], verdict = st[6][0], probe = st[7][0];
      // Local and remote are mutually exclusive: entering the remote ends this
      // local session. The saved choice is only read by the Host during boot, so
      // the last step is always a relaunch, never a navigation of this window.
      function probeTakeover(restart) {
        st[3][1]([]); setPhase('takeover');
        hp.push(restart ? '停止远端 dsh web 并重新启动以取得新 token…' : '检查接管条件：建立临时隧道、认证远程 Host、读取启动清单…');
        hp.run('takeover', { alias: alias, restart: restart === true }, function (r) {
          if (r.needsRestart) { setProbe(r); hp.push('远端 web 在运行，但启动 token 已无法取回。'); setPhase('confirm-restart-remote'); return; }
          setVerdict(r.verdict); setProbe(r);
          hp.push('远端 ' + r.release.version + ' / 本地 ' + (r.local ? r.local.version : '未知'));
          hp.push(HINT[r.verdict.state] || '');
          setPhase('confirm-takeover'); // entering restarts the shell: confirm once
        }, restart ? 'confirm-restart-remote' : 'idle');
      }
      function applyTakeover() {
        if (!alias) return;
        setPhase('applying'); var p = probe || {};
        var params = { alias: alias, allowNewerRemote: verdict && verdict.state === 'remote-newer', startedPid: p.startedPid || '', remotePort: p.port };
        hp.run('apply-takeover', params, function () {
          // The shell caches its Host URL exactly once, from the boot handshake,
          // so writing the choice is all this call can do. The relaunch is what
          // makes the startup takeover rebuild the tunnel and hand the window
          // the remote token; a window that stayed open would still be local.
          hp.push('接管已保存：重启后整个窗口就是远端 ' + alias + ' 的界面。');
          restartShell(hp, setPhase, '重新打开后进入远端界面；退出用窗口里的「退出远程接管」。');
        }, 'confirm-takeover');
      }
      function leave(keep) {
        st[3][1]([]); setPhase('leaving');
        hp.run('leave', { keep: keep === true }, function (r) {
          var s = r.stopped || {};
          // A failed stop is not a successful exit: say so instead of
          // restarting the shell as if the remote server were gone.
          if (s.ok === false) {
            var why = s.error || '未知原因';
            hp.push('退出接管失败：远端 dsh web 没有停止（' + why + '）。');
            throw new Error('退出接管失败：远端 dsh web 没有停止（' + why + '）');
          }
          hp.push(r.alias ? '已退出 ' + r.alias + ' 的接管。' : '当前没有接管记录。');
          if (s.stopped) hp.push('已停止远端 dsh web 进程' + (s.forced ? '（强制）' : '') + '。');
          else if (s.reason === 'kept') hp.push('远端 dsh web 保留运行：下次接管会直接复用它（约 5s，而不是冷启的 30s+）。');
          else if (s.reason === 'not-started-here') hp.push('远端 web 不是本插件启动的，保持运行。');
          restartShell(hp, setPhase, '重新打开后回到本地模式。');
        });
      }
      return { takeover: function () { if (alias) probeTakeover(false); }, restartRemote: function () { probeTakeover(true); }, applyTakeover: applyTakeover, leave: function () { leave(false); }, leaveKeep: function () { leave(true); } };
    }    function dialogFor(phase, ctx) {
      var a = ctx.alias, act = ctx.act, no = ctx.dismiss, pid = (ctx.probe && ctx.probe.pid) || '?', port = (ctx.probe && ctx.probe.port) || '';
      var where = port ? '（端口 ' + port + '，pid ' + pid + '）' : '（pid ' + pid + '）';
      var SPECS = {
        'ask-install': ['远端 ' + a + ' 没有安装 DSH。是否现在安装？', '', [['安装并继续', act.install, S.btn], ['取消', no, S.btn2]]],
        'confirm-restart-remote': ['远端 ' + a + ' 上已有一个 dsh web 在运行' + where + '。', '它的一次性启动 token 已无法取回（token 只存在进程内存里，只打印一次）。要接管，必须停掉这个占着端口的进程再启动一个新实例。若它由面板或别人守护，请先确认可以停止。', [['停止并重启远端', act.restartRemote, S.btn], ['取消', no, S.btn2]]],
        'confirm-takeover': ['接管后整个窗口将使用远端 ' + a + ' 的界面。', '本地和远程只能存在一个：桌面端会重启一次以结束本地会话，然后整个窗口就是远端界面。退出请用窗口右下角「退出远程接管」。', [['接管并重启', act.applyTakeover, S.btn], ['取消', no, S.btn2]]],
        'need-restart': ['设置已保存，但自动重启没有成功。', '请手动关闭并重新打开桌面端。接管模式下本地面板不可见，退出请用远程界面右下角的「退出远程接管」。', [['知道了', no, S.btn2]]],
      };
      var spec = SPECS[phase];
      if (!spec) return null;
      var row = h('div', { style: ROW }, spec[2].map(function (b) { return h('button', { key: b[0], onClick: b[1], style: b[2] }, b[0]); }));
      return h('div', { style: S.ask }, h('div', { style: { marginBottom: 8 } }, spec[0]), h('div', { style: S.hint }, spec[1]), row);
    }
    function stepRow(step) {
      var markEl = step.state === 'ok' ? h('span', { style: S.ok }, '✓')
        : step.state === 'bad' ? h('span', { style: S.bad }, '✕') : h('span', { style: S.spin });
      return h('div', { key: step.text, style: { display: 'flex', gap: 6, alignItems: 'flex-start', padding: '2px 0' } },
        h('span', { style: { marginTop: 2 } }, markEl),
        h('span', { style: { flex: 1 } }, step.text, step.detail ? h('span', { style: S.hint }, ' ' + step.detail) : null));
    }
    // The remote page forbids framing, so the shell's native webview lease is used; without the bridge, degrade to a placeholder.
    function RemoteGuest(p) {
      var src = p.src, workspace = p.workspace || 'default', leaseState = useState(null), bridgeState = useState(null), elRef = { el: null, loaded: false };
      function openExternal() { if (src && typeof window !== 'undefined' && window.open) { try { window.open(src, '_blank'); } catch (_e) {} } }
      useEffect(function () {
        var w = (typeof window !== 'undefined' && window.dshDesktop && window.dshDesktop.browser) ? window.dshDesktop.browser : null;
        bridgeState[1](w && typeof w.acquire === 'function' ? w : null);
        if (!w || typeof w.acquire !== 'function') return;
        var alive = true, got = null;
        w.acquire('remote-client:' + workspace).then(function (t) {
          if (!alive) { try { w.release && w.release(t.lease); } catch (_e) {} return; }
          got = t; leaseState[1](t);
        }).catch(function () { /* surfaced by the caller's err state */ });
        return function () { alive = false; if (got && w && typeof w.release === 'function') { try { w.release(got.lease); } catch (_e) {} } };
      }, [workspace]);
      var lease = leaseState[0];
      useEffect(function () {
        if (!lease || !elRef.el) return;
        var el = elRef.el;
        function ready() {
          if (elRef.loaded) return;
          // dom-ready may already have fired for about:blank#<lease>; navigate from here too.
          if (src && typeof el.loadURL === 'function') { elRef.loaded = true; try { el.loadURL(src); } catch (_e) {} }
        }
        el.addEventListener('dom-ready', ready); ready();
        return function () { el.removeEventListener('dom-ready', ready); };
      }, [lease, src]);
      var bridge = bridgeState[0];
      if (!lease) {
        var pending = !bridge, tip = pending ? '当前环境没有桌面端内嵌浏览器能力，无法在面板内显示远端界面。' : '正在创建内嵌浏览器窗口…';
        var plStyle = { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 12, opacity: 0.8 };
        // data-src carries the pending navigation target so hostless harnesses can still assert what the pane would load.
        return h('div', { 'data-src': src, style: plStyle }, h('span', null, tip), pending ? h('button', { onClick: openExternal, style: S.btn2 }, '在系统浏览器打开') : null);
      }
      return h('webview', { key: 'guest-' + (lease.lease || 'x'), src: 'about:blank#' + (lease.lease || ''), partition: lease.partition, style: { flex: 1, width: '100%', minHeight: 200, border: 0, marginTop: 8 }, ref: function (el) { elRef.el = el; } });
    }
    // The connect modal overlays the pane: live steps, the failure if any, the
    // remote log tail, and a "view remote log" action. No extra page is used.
    function ConnectModal(p) {
      return h('div', { style: S.overlay, onClick: p.onClose },
        h('div', { style: S.modal, onClick: function (e) { e.stopPropagation(); } },
          h('div', { style: S.mHead }, h('span', { style: S.spin }), p.title),
          h('div', { style: S.mBody },
            p.steps.length ? h('div', null, p.steps.map(stepRow)) : null,
            progressBlock(p.pg),
            p.err ? h('div', { style: Object.assign({}, S.err, { marginTop: 8 }) }, p.err) : null,
            p.log && p.log.length ? h('div', { style: Object.assign({}, S.log, { marginTop: 8 }) }, p.log.map(function (l, i) { return h('div', { key: i }, l); })) : null,
            h('div', { style: ROW },
              h('button', { onClick: p.onViewLog, style: S.btn2 }, '查看远端日志'),
              h('button', { onClick: p.onClose, style: S.btn2 }, '关闭')))));
    }    // Where the takeover is, stage by stage. The numbers are measured, not
    // estimated, because "为什么这么慢" needs an answer and not an apology: on a
    // cold start most of the time is the remote loading its own plugin graph.
    function secs(ms) {
      var s = (ms || 0) / 1000;
      return s < 10 ? s.toFixed(1) + 's' : Math.round(s) + 's';
    }
    function progressBlock(pg) {
      if (!pg || !pg.stages || !pg.stages.length) return null;
      var total = pg.elapsedMs || 0;
      var slowest = pg.stages.reduce(function (a, s) { return (s.ms || 0) > (a.ms || 0) ? s : a; }, pg.stages[0]);
      return h('div', { style: S.prog },
        h('div', { style: S.progHead },
          h('span', null, (pg.running ? '接管进行中' : '接管完成') + ' · ' + secs(total)),
          slowest && slowest.ms > 800 ? h('span', { style: S.progSlow }, '最慢：' + slowest.name + ' ' + secs(slowest.ms)) : null),
        pg.stages.map(function (s, i) {
          return h('div', { key: i, style: S.progRow },
            h('span', { style: S.progName }, s.name),
            h('span', { style: S.progMs }, secs(s.ms)),
            h('div', { style: S.progBarWrap }, h('div', { style: Object.assign({}, S.progBar, { width: Math.max(2, Math.min(100, ((s.ms || 0) / Math.max(total, 1)) * 100)) + '%' }) })));
        }),
        pg.lines && pg.lines.length ? h('div', { style: S.progNote }, pg.lines.slice(-3).map(function (l, i) { return h('div', { key: i }, l); })) : null);
    }
    function headerOf(c) {
      var busy = c.busy, act = c.act;
      var rv = c.probe && c.probe.release ? c.probe.release.version : '?';
      var lv = c.probe && c.probe.local ? c.probe.local.version : '?';
      var version = c.verdict && c.verdict.state !== 'unknown' ? h('div', { style: S.version },
        h('div', null, '远端 ' + rv + ' · 本地 ' + lv), h('div', { style: S.hint }, HINT[c.verdict.state] || '')) : null;
      // The standalone connect/start flow has no visible controls any more: it
      // conflicted with the takeover entry (连接 started a remote server the
      // takeover would then silently reuse). Its logic stays reachable through
      // the Host API only, so the pane offers just the takeover actions.
      return h('div', null,
        h('div', { style: S.hint }, c.hosts.length ? '主机来自 ~/.ssh/config' : '未发现主机'),
        h('div', { style: S.row },
          h('select', { value: c.alias, onChange: function (e) { c.setAlias(e.target.value); }, style: S.select, disabled: busy }, c.opts)),
        h('div', { style: S.row },
          h('button', { onClick: act.takeover, style: S.btn2, disabled: busy || !c.alias }, c.phase === 'takeover' ? '检查中…' : '接管整个桌面端'),
          h('button', { onClick: act.leave, style: S.btn2, disabled: busy }, c.phase === 'leaving' ? '退出中…' : '退出接管'),
          h('button', { onClick: act.leaveKeep, style: S.btn2, disabled: busy }, '退出（保留远端）')),
        c.phase === 'restarting' ? h('div', { style: S.hint }, '正在重启桌面端，窗口会自动回来…') : null,
        c.dialog, version,
        SHOW_PROGRESS.indexOf(c.phase) >= 0 ? progressBlock(c.pg) : null,
        c.err ? h('div', { style: S.err }, c.err) : null,
        c.steps.length ? h('div', { style: S.log }, c.steps.map(function (l, i) { return h('div', { key: i }, l); })) : null);
    }    function RemotePane(p) {
      var st = [useState([]), useState(''), useState('idle'), useState([]), useState(''), useState(''), useState(null), useState(null), useState(''), useState([]), useState(null)];
      var open = useDialogOpen();      function close() { setDialogOpen(false); }
      var hosts = st[0][0], setHosts = st[0][1], alias = st[1][0], setAlias = st[1][1], phase = st[2][0], setPhase = st[2][1];
      var steps = st[3][0], setSteps = st[3][1], url = st[4][0], setUrl = st[4][1], err = st[5][0], setErr = st[5][1], verdict = st[6][0], probe = st[7][0], setProbe = st[7][1], official = st[8][0], log = st[9][0], setLog = st[9][1];
      var pg = st[10][0], setPg = st[10][1];
      var hp = helpersOf(st), act = Object.assign({}, connectionOf(st, hp), takeoverOf(st, hp), officialOf(st, hp));
      // Local and remote are mutually exclusive; a takeover only saves the choice and relaunches the shell.
      function viewLog() { if (!alias) return; setErr(''); setLog([]); call('remote-log', { alias: alias }).then(function (r) { setLog((r && r.log) || []); }).catch(function (e) { setErr(errText(e)); }); }
      useEffect(function () {
        call('hosts').then(function (r) {
          var list = r.hosts || []; setHosts(list);
          if (list.length) setAlias(list[0].alias); else setErr('~/.ssh/config 里没有可用的 Host 条目。请先添加连接信息。');
          return call('state');
        }).then(function (r) {
          var i = r && r.startupIssue;
          if (i) {
            setAlias(i.alias); setProbe(i);
            if (i.needsRestart) { setPhase('confirm-restart-remote'); return; }
            setErr(i.message + (r.logPath ? '\n日志：' + r.logPath : ''));
            return;
          }
          // Never enter the remote on mount: only preselect a saved host and show a hint.
          var saved = r && r.state && r.state.takeover;
          if (saved && list.indexOf(saved) >= 0) { setAlias(saved); setErr('上次接管的是 ' + saved + '。点「接管整个桌面端」才会进入远程界面。'); }
        }).catch(function (e) { setErr(errText(e)); });
      }, []);
      // Poll progress only while the dialog is open and a takeover is in flight, so cancelling stops the ticking clock and timer.
      useEffect(function () {
        if (!open || SHOW_PROGRESS.indexOf(phase) < 0) return;
        var alive = true;
        function tick() { call('progress').then(function (r) { if (alive) setPg((r && r.progress) || null); }).catch(function () { /* a poll must not fail the pane */ }); }
        tick();
        var timer = typeof setInterval === 'function' ? setInterval(tick, 1200) : 0;
        return function () { alive = false; if (timer && typeof clearInterval === 'function') clearInterval(timer); };
      }, [open, phase]);
      // Escape closes the dialog; the listener exists only while it is open.
      useEffect(function () {
        if (!open || typeof document === 'undefined' || !document.addEventListener) return;
        function onKey(e) { if (e && (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27)) { if (typeof e.stopPropagation === 'function') e.stopPropagation(); setDialogOpen(false); } }
        document.addEventListener('keydown', onKey);
        return function () { document.removeEventListener('keydown', onKey); };
      }, [open]);
      var busy = BUSY.indexOf(phase) >= 0, opt = function (x) { return h('option', { key: x.alias, value: x.alias }, x.alias + ' · ' + x.host + ':' + x.port + ' · ' + (x.user || 'root')); };
      var opts = hosts.map(opt), dismiss = function () { setPhase('idle'); };
      var dialog = dialogFor(phase, { alias: alias, probe: probe, act: act, dismiss: dismiss });
      var src = official || url;
      var bar = h('div', { style: S.bar }, h('span', { style: S.label }, src.replace(/token=[^&]+/, 'token=***')), official ? h('button', { onClick: act.backHome, style: S.btn3 }, '返回主页') : null);
      var frame = url ? h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } }, bar, h(RemoteGuest, { key: official ? 'official' : 'home', src: src, workspace: alias })) : null;
      var c = { busy: busy, hosts: hosts, opts: opts, act: act, alias: alias, setAlias: setAlias, url: url, official: official, phase: phase, dialog: dialog, verdict: verdict, probe: probe, err: err, steps: steps, pg: pg };
      var connecting = phase === 'probing' || phase === 'starting' || phase === 'installing';
      var modal = connecting && !dialog ? h(ConnectModal, { title: '正在连接 ' + alias + ' …', steps: steps, err: err, log: log, pg: pg, onClose: function () { setPhase('idle'); setErr(''); setLog([]); }, onViewLog: viewLog }) : null;
      if (!open) return null;
      // Centered modal in the shell-wide overlay seat (portalled beside #root like Settings); closes via button, backdrop, Esc.
      var Portal = p && typeof p.useDocumentPortal === 'function' ? p.useDocumentPortal() : null;
      var shell = h('div', { style: S.overlay, role: 'presentation', onClick: close },
        h('div', { style: S.dialog, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'DSH 远程连接', onClick: function (e) { e.stopPropagation(); } },
          h('div', { style: S.dHead }, h('span', { style: S.dTitle }, 'DSH 远程连接'),
            h('button', { type: 'button', 'aria-label': '关闭', title: '关闭（Esc）', onClick: close, style: S.dClose }, '×')),
          h('div', { style: S.dBody }, headerOf(c), frame, modal)));
      return Portal ? h(Portal, null, shell) : shell;
    }
    return {
      inject: ['slots'],
      apply: function (ctx) {
        ctx.slots.inject('sidebar.panellist', function () { ctx.slots.register({ name: 'sidebar.panellist', id: 'remote-client', label: 'DSH 远程连接', order: 50 }, ICON); });
        // shell.overlay is the frame-wide floating layer; the dialog opens over the current page instead of replacing it.
        ctx.slots.inject('shell.overlay', function () { ctx.slots.register({ name: 'shell.overlay', id: 'remote-client', order: 50 }, RemotePane); });
      },
    };
  },
});
