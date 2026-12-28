import { global, keyMap, sizeApproximation } from './vars.js';
import { setGameSpeed, setSpeedEnabled, clearPopper, isMobileViewport } from './functions.js';
import { loadTab } from './index.js';

const SPEEDS = [1, 2, 5, 10, 25, 50, 100];
const QUICK_SPEEDS = [1, 10, 50, 100];
const MULTIPLIERS = [1, 10, 25, 100];

let currentView = 'main'; // 'main' | 'resources' | 'logs' | 'settings'
let currentMult = 1;
let prevNonSettingsTab = 0;
let lastSeenLogCount = 0;
let tickerTimer = null;
let lastTickerHtml = '';
let tickerRafPending = false;

// Docked Inspector state
let inspectorOpen = false;
let activeAction = null; // { id, title, count, label, run, refresh }
let isHolding = false;
let holdDelayTimer = null;
let holdRepeatTimer = null;
let lastTouchTs = 0;
let inspectorRefreshTimer = null;

function applyKeyMultiplier(mult){
    currentMult = mult;
    keyMap.x10 = (mult === 10);
    keyMap.x25 = (mult === 25);
    keyMap.x100 = (mult === 100);
    window.evolveMobileMultLock = (mult > 1);
    if (mult > 1){
        global.settings.mKeys = true;
    }
    const btn = $('#mBtnMult');
    btn.text(`×${mult}`);
    btn.toggleClass('is-active', mult > 1);
}

function getCurrentMultiplier(){
    return currentMult;
}

function updateSpeedUI(speed, enabled){
    const isOn = typeof enabled === 'boolean' ? enabled : !!global.settings.speedEnabled;
    const s = isOn ? (Number(speed) || 1) : 1;

    $('#mobileQuickBar .m-speed-group').toggle(isOn);
    $('#mobileQuickBar').toggleClass('speed-disabled', !isOn);
    $('#settingsSpeedGridWrap').toggle(isOn);
    $('#mSpeedOffHint').toggle(!isOn);
    $('#mSpeedEnableToggle').prop('checked', isOn);
    $('#mSpeedEnableLabel').text(isOn ? 'ON' : 'OFF').toggleClass('is-on', isOn);

    if (!isOn){
        toggleSpeedModal(false);
    }

    $('#mobileQuickBar .m-speed-chip').each(function(){
        const val = Number($(this).data('speed'));
        $(this).toggleClass('is-active', val === s);
    });
    const moreBtn = $('#mBtnSpeedMore');
    if (!QUICK_SPEEDS.includes(s)){
        moreBtn.text(`${s}x`).addClass('is-active');
    } else {
        moreBtn.text('배속').removeClass('is-active');
    }
    $('#mobileSpeedGrid .m-speed-opt').each(function(){
        $(this).toggleClass('is-active', Number($(this).data('speed')) === s);
    });
    $('#settingsSpeedCard .m-speed-opt').each(function(){
        $(this).toggleClass('is-active', Number($(this).data('speed')) === s);
    });
}

function stopHoldRepeat(){
    if (holdDelayTimer){
        clearTimeout(holdDelayTimer);
        holdDelayTimer = null;
    }
    if (holdRepeatTimer){
        clearInterval(holdRepeatTimer);
        holdRepeatTimer = null;
    }
    if (isHolding){
        isHolding = false;
        $('#mInspActBtn').removeClass('is-holding');
        updateResourceTicker(true);
    }
}

function execCurrentAction(){
    if (!activeAction || typeof activeAction.run !== 'function'){
        return false;
    }
    const ok = activeAction.run();
    updateResourceTicker(true);
    return ok !== false;
}

function startHoldRepeat(){
    if (isHolding || !activeAction) return;
    isHolding = true;
    $('#mInspActBtn').addClass('is-holding');

    // Immediate first execution with zero delay
    if (!execCurrentAction()){
        stopHoldRepeat();
        return;
    }

    // After 180ms hold, fire rapid repeat at ~20 clicks/sec (50ms interval)
    holdDelayTimer = setTimeout(() => {
        if (!isHolding) return;
        holdRepeatTimer = setInterval(() => {
            if (!isHolding || !inspectorOpen || !execCurrentAction()){
                stopHoldRepeat();
            }
        }, 50);
    }, 180);
}

function updateInspectorHeight(){
    if (!isMobileViewport() || !inspectorOpen){
        document.documentElement.style.setProperty('--m-inspector-h', '0px');
        $('body').removeClass('has-mobile-inspector');
        return;
    }
    const el = document.getElementById('mobileInspector');
    const h = el ? Math.ceil(el.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--m-inspector-h', `${h}px`);
    $('body').addClass('has-mobile-inspector');
}

function openInspector({ id, title }){
    stopHoldRepeat();
    activeAction = null;
    inspectorOpen = true;
    $('.action.is-inspected').removeClass('is-inspected');
    if (id){
        $(`#${id}`).addClass('is-inspected');
    }
    $('#mInspTitle').text(title || '상세 정보');
    $('#mInspCount').hide().text('');
    $('#mInspActBtn').hide();
    $('#mobileInspector').addClass('is-open').attr('data-id', id || '');
    requestAnimationFrame(updateInspectorHeight);
}

function setInspectorActionMeta(meta){
    if (!inspectorOpen) return;
    activeAction = meta;
    if (meta.title){
        $('#mInspTitle').text(meta.title);
    }
    if (meta.count !== null && meta.count !== undefined){
        $('#mInspCount').text(meta.count).show();
    } else {
        $('#mInspCount').hide();
    }
    if (typeof meta.run === 'function'){
        $('#mInspActLabel').text(meta.label || '실행 / 건설');
        $('#mInspActBtn').show();
    } else {
        $('#mInspActBtn').hide();
    }
    requestAnimationFrame(updateInspectorHeight);
}

function closeInspector(){
    stopHoldRepeat();
    activeAction = null;
    inspectorOpen = false;
    $('.action.is-inspected').removeClass('is-inspected');
    $('#mobileInspector').removeClass('is-open').removeAttr('data-id');
    $('#mInspBody').empty();
    $('#mInspActBtn').hide();
    updateInspectorHeight();
}

function refreshDockedInspector(){
    if (!inspectorOpen || isHolding || !activeAction || typeof activeAction.refresh !== 'function'){
        return;
    }
    const bodyEl = document.getElementById('mInspBody');
    const prevScroll = bodyEl ? bodyEl.scrollTop : 0;
    try {
        activeAction.refresh();
    } catch {}
    if (bodyEl){
        bodyEl.scrollTop = prevScroll;
    }
}

function setMobileView(view){
    if (view === 'settings'){
        if (global.settings.civTabs !== 7){
            prevNonSettingsTab = global.settings.civTabs;
        }
        global.settings.civTabs = 7;
        if (!global.settings.tabLoad){
            loadTab(7);
        }
    } else if (view === 'main' && global.settings.civTabs === 7){
        let fallback = prevNonSettingsTab;
        if (fallback === 7 || fallback === undefined || (fallback === 0 && global.settings.showCiv && !global.settings.showEvolve)){
            fallback = global.settings.showCiv ? 1 : 0;
        }
        global.settings.civTabs = fallback;
        if (!global.settings.tabLoad){
            loadTab(fallback);
        }
    }

    currentView = view;
    const body = $('body');
    body.removeClass('mobile-view-main mobile-view-resources mobile-view-logs mobile-view-settings');
    body.addClass(`mobile-view-${view}`);

    $('#mobileBottomNav .m-nav-btn').removeClass('is-active');
    $(`#mobileBottomNav .m-nav-btn[data-view="${view}"]`).addClass('is-active');

    if (view === 'logs'){
        lastSeenLogCount = $('#msgQueueLog p').length;
        $('#mLogBadge').hide();
    }

    const showTicker = (view === 'main');
    $('#mobileResTicker').toggle(showTicker);

    // Keep docked inspector open until user explicitly taps ✕
    updateLayoutOffsets();
    if (showTicker){
        updateResourceTicker(true);
    }
}

function updateLayoutOffsets(){
    if (!isMobileViewport()){
        document.documentElement.style.removeProperty('--m-top-offset');
        document.documentElement.style.removeProperty('--m-inspector-h');
        return;
    }
    const topBarH = $('#topBar').outerHeight() || 36;
    const quickBarH = $('#mobileQuickBar').outerHeight() || 40;
    const tickerVisible = $('#mobileResTicker').is(':visible');
    const tickerH = tickerVisible ? ($('#mobileResTicker').outerHeight() || 32) : 0;
    document.documentElement.style.setProperty('--m-top-offset', `${topBarH + quickBarH + tickerH}px`);
    document.documentElement.style.setProperty('--m-topbar-h', `${topBarH}px`);
    updateInspectorHeight();
}

function formatTickerAmount(val, keepDecimal){
    const n = Number(val) || 0;
    const abs = Math.abs(n);
    if (abs >= 10000){
        return sizeApproximation(n, 1);
    }
    if (keepDecimal){
        return n.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
    return Math.floor(n).toLocaleString();
}

function formatTickerDiff(diff){
    const n = Number(diff) || 0;
    const abs = Math.abs(n);
    const sign = n > 0 ? '+' : '';
    if (abs >= 10000){
        return sign + sizeApproximation(n, 1);
    }
    return sign + n.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function updateResourceTicker(force = false){
    if (!isMobileViewport()){
        return;
    }

    // Check unread log indicator regardless of view
    const logCount = $('#msgQueueLog p').length;
    if (currentView !== 'logs' && logCount > lastSeenLogCount){
        $('#mLogBadge').show();
    }

    if (currentView !== 'main'){
        return;
    }
    const ticker = $('#mobileResTicker');
    if (ticker.length === 0) return;

    const items = [];
    const resKeys = Object.keys(global.resource || {});
    for (let i = 0; i < resKeys.length; i++){
        const key = resKeys[i];
        const r = global.resource[key];
        if (!r || !r.display) continue;
        if (key === global.race.species && r.max <= 0) continue;
        const name = r.name || key;
        const diff = Number(r.diff) || 0;
        const keepDecimal = (key !== 'RNA' && key !== 'DNA' && (r.rate > 0 || Math.abs(diff) > 0.005 || Math.abs((r.amount || 0) % 1) > 0.001));
        const amt = formatTickerAmount(r.amount || 0, keepDecimal);
        const maxStr = (r.max && r.max > 0) ? `/${sizeApproximation(r.max, 0)}` : '';
        let diffClass = '';
        let diffStr = '';
        if (diff > 0.005){
            diffClass = 'pos';
            diffStr = formatTickerDiff(diff);
        } else if (diff < -0.005){
            diffClass = 'neg';
            diffStr = formatTickerDiff(diff);
        } else if (keepDecimal){
            diffClass = 'zero';
            diffStr = '+0.0';
        }
        items.push(`<span class="m-res-pill" data-res="${key}"><span class="m-res-name">${name}</span><span class="m-res-nums"><span class="m-res-val">${amt}${maxStr}</span>${diffStr ? `<span class="m-res-diff ${diffClass}">${diffStr}</span>` : ''}</span></span>`);
        if (items.length >= 10) break;
    }

    const nextHtml = items.length === 0
        ? `<span class="m-res-empty">자원을 모아 문명을 진화시키세요</span>`
        : items.join('');

    if (force || nextHtml !== lastTickerHtml){
        lastTickerHtml = nextHtml;
        ticker.html(nextHtml);
    }
}

function scheduleImmediateTickerRefresh(){
    if (tickerRafPending) return;
    tickerRafPending = true;
    requestAnimationFrame(() => {
        tickerRafPending = false;
        updateResourceTicker(true);
    });
}

function toggleSpeedModal(forceState){
    const sheet = $('#mobileSpeedSheet');
    const shouldShow = typeof forceState === 'boolean' ? forceState : !sheet.hasClass('is-open');
    sheet.toggleClass('is-open', shouldShow);
}

function injectSettingsSpeedCard(){
    const settingsEl = $('#settings');
    if (settingsEl.length === 0 || $('#settingsSpeedCard').length > 0){
        return;
    }
    const optsHtml = SPEEDS.map(sp => `<button type="button" class="m-speed-opt" data-speed="${sp}">${sp}x</button>`).join('');
    const card = $(`
        <div id="settingsSpeedCard" class="m-settings-card">
            <div class="m-settings-card-head">
                <div class="m-settings-card-title">시간 배속기 (1x ~ 100x)</div>
                <label class="m-toggle-wrap">
                    <span id="mSpeedEnableLabel" class="m-toggle-text">OFF</span>
                    <input type="checkbox" id="mSpeedEnableToggle" class="m-toggle-input" />
                    <span class="m-toggle-slider"></span>
                </label>
            </div>
            <div id="settingsSpeedGridWrap" style="display:none;">
                <div class="m-settings-speed-grid">${optsHtml}</div>
            </div>
            <div id="mSpeedOffHint" class="m-settings-off-hint">
                배속기를 켜면 상단 바에 1x~100x 시간 배속 버튼이 표시됩니다. (기본값: 꺼짐)
            </div>
            <div class="m-settings-tip">
                팁: 버튼을 탭하면 하단에 상세 패널이 열립니다. 패널의 <strong>실행 / 건설</strong> 버튼을 꾹 누르면 빠르게 연타됩니다. 상단 <strong>⚡ 즉시</strong>를 켜면 탭할 때 바로 실행됩니다.
            </div>
        </div>
    `);
    settingsEl.prepend(card);
    card.on('change', '#mSpeedEnableToggle', function(){
        setSpeedEnabled(this.checked);
    });
    card.on('click', '.m-speed-opt', function(){
        const sp = Number($(this).data('speed'));
        setGameSpeed(sp);
    });
}

export function initMobileUI(){
    if ($('#mobileQuickBar').length > 0){
        return;
    }

    window.evolveMobileInfoMode = true;
    window.setSpeedEnabled = setSpeedEnabled;
    window.evolveRefreshTicker = scheduleImmediateTickerRefresh;
    window.evolveMobileInspector = {
        open: openInspector,
        close: closeInspector,
        setAction: setInspectorActionMeta,
        updateHeight: updateInspectorHeight,
        isOpen: () => inspectorOpen
    };

    // 1. Mobile Quick Control Bar (right under #topBar)
    const speedChips = QUICK_SPEEDS.map(sp =>
        `<button type="button" class="m-chip m-speed-chip" data-speed="${sp}">${sp}x</button>`
    ).join('');

    const quickBar = $(`
        <div id="mobileQuickBar" class="mobile-quick-bar">
            <div class="m-quick-group m-speed-group">
                ${speedChips}
                <button type="button" id="mBtnSpeedMore" class="m-chip m-chip-subtle" title="모든 배속">배속</button>
            </div>
            <div class="m-quick-group m-tool-group">
                <button type="button" id="mBtnMult" class="m-chip" title="구매 배수 (×1/×10/×25/×100)">×1</button>
                <button type="button" id="mBtnQueue" class="m-chip" title="대기열 추가 모드 (Q)">Q</button>
                <button type="button" id="mBtnInfo" class="m-chip m-chip-info" title="켜면 탭할 때 바로 실행">⚡ 즉시</button>
            </div>
        </div>
    `);

    // 2. Mini Resource Ticker (only visible on main play screen)
    const resTicker = $(`<div id="mobileResTicker" class="mobile-res-ticker"></div>`);

    // 3. Speed Picker Sheet
    const allSpeedBtns = SPEEDS.map(sp =>
        `<button type="button" class="m-speed-opt" data-speed="${sp}">${sp}배속</button>`
    ).join('');
    const speedSheet = $(`
        <div id="mobileSpeedSheet" class="mobile-speed-sheet">
            <div class="m-sheet-backdrop"></div>
            <div class="m-sheet-panel">
                <div class="m-sheet-header">
                    <span>시간 배속 선택</span>
                    <button type="button" id="mSpeedSheetClose" class="m-sheet-close">✕</button>
                </div>
                <div id="mobileSpeedGrid" class="m-speed-grid">${allSpeedBtns}</div>
                <div class="m-sheet-desc">배속을 높이면 자원 생산, 건설, 연구, 게임 날짜가 즉시 빨라집니다. (자동 저장은 부하 방지를 위해 3초 간격으로 유지됩니다.)</div>
            </div>
        </div>
    `);

    // 4. Persistent Docked Inspector Panel (docked right above bottom nav, never covers buttons)
    const inspector = $(`
        <section id="mobileInspector" class="mobile-inspector" aria-label="상세 정보 패널">
            <div class="m-insp-header">
                <div class="m-insp-title-wrap">
                    <span id="mInspTitle" class="m-insp-title">상세 정보</span>
                    <span id="mInspCount" class="m-insp-count" style="display:none;"></span>
                </div>
                <div class="m-insp-actions">
                    <button type="button" id="mInspActBtn" class="m-insp-act-btn" style="display:none;">
                        <span id="mInspActLabel" class="m-insp-act-label">실행 / 건설</span>
                        <span class="m-insp-act-hint">꾹 눌러 연타</span>
                    </button>
                    <button type="button" id="mInspClose" class="m-insp-close" aria-label="닫기">✕</button>
                </div>
            </div>
            <div id="mInspBody" class="m-insp-body"></div>
        </section>
    `);

    // 5. Bottom Navigation Bar
    const bottomNav = $(`
        <nav id="mobileBottomNav" class="mobile-bottom-nav" aria-label="모바일 메뉴">
            <button type="button" class="m-nav-btn is-active" data-view="main">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                <span>플레이</span>
            </button>
            <button type="button" class="m-nav-btn" data-view="resources">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
                <span>자원</span>
            </button>
            <button type="button" class="m-nav-btn" data-view="logs">
                <span class="m-nav-icon-wrap">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                    <span id="mLogBadge" class="m-log-badge" style="display:none;"></span>
                </span>
                <span>로그·대기열</span>
            </button>
            <button type="button" class="m-nav-btn" data-view="settings">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                <span>설정</span>
            </button>
        </nav>
    `);

    $('#topBar').after(quickBar);
    quickBar.after(resTicker);
    $('body').append(speedSheet);
    $('body').append(inspector);
    $('body').append(bottomNav);

    injectSettingsSpeedCard();

    // Observe top bars & inspector height changes so #main always fits cleanly with zero overlap
    if (typeof ResizeObserver !== 'undefined'){
        const ro = new ResizeObserver(() => {
            updateLayoutOffsets();
        });
        ro.observe(inspector[0]);
        const tb = document.getElementById('topBar');
        if (tb) ro.observe(tb);
        ro.observe(quickBar[0]);
        ro.observe(resTicker[0]);
    }

    // Inspector Close (✕) — the ONLY way user closes the panel manually
    $('#mInspClose').on('click', function(e){
        e.preventDefault();
        e.stopPropagation();
        clearPopper();
    });

    // Inspector Action Button — Hold to Rapid Repeat!
    const actBtn = $('#mInspActBtn');
    actBtn.on('touchstart', function(e){
        e.preventDefault();
        e.stopPropagation();
        lastTouchTs = Date.now();
        startHoldRepeat();
    });
    actBtn.on('touchend touchcancel', function(e){
        e.preventDefault();
        e.stopPropagation();
        stopHoldRepeat();
    });
    actBtn.on('mousedown', function(e){
        if ((Date.now() - lastTouchTs) < 600) return;
        e.preventDefault();
        e.stopPropagation();
        startHoldRepeat();
    });
    actBtn.on('mouseup mouseleave', function(){
        stopHoldRepeat();
    });
    actBtn.on('contextmenu', function(e){
        e.preventDefault();
    });
    $(window).on('blur', stopHoldRepeat);

    // Quick Bar event bindings
    quickBar.on('click', '.m-speed-chip', function(){
        setGameSpeed(Number($(this).data('speed')));
    });

    $('#mBtnSpeedMore').on('click', function(){
        toggleSpeedModal();
    });

    speedSheet.on('click', '.m-sheet-backdrop, #mSpeedSheetClose', function(){
        toggleSpeedModal(false);
    });

    speedSheet.on('click', '.m-speed-opt', function(){
        setGameSpeed(Number($(this).data('speed')));
        toggleSpeedModal(false);
    });

    $('#mBtnMult').on('click', function(){
        const cur = getCurrentMultiplier();
        const next = MULTIPLIERS[(MULTIPLIERS.indexOf(cur) + 1) % MULTIPLIERS.length];
        applyKeyMultiplier(next);
    });

    $('#mBtnQueue').on('click', function(){
        keyMap.q = !keyMap.q;
        if (keyMap.q){
            global.settings.qKey = true;
        }
        $(this).toggleClass('is-active', keyMap.q);
    });

    $('#mBtnInfo').on('click', function(){
        // Default: evolveMobileInfoMode = true (tap opens docked panel)
        // When ⚡ 즉시 is active: evolveMobileInfoMode = false (tap executes immediately)
        window.evolveMobileInfoMode = !window.evolveMobileInfoMode;
        const instantOn = !window.evolveMobileInfoMode;
        $(this).toggleClass('is-active', instantOn);
        $('body').toggleClass('mobile-instant-mode', instantOn);
    });

    resTicker.on('click', function(){
        setMobileView('resources');
    });

    bottomNav.on('click', '.m-nav-btn', function(){
        const view = $(this).data('view');
        setMobileView(view);
    });

    window.addEventListener('evolve-speed-change', (e) => {
        updateSpeedUI(e.detail.speed, e.detail.enabled);
    });

    // Keep mobile view synced if user clicks Settings tab inside mainTabs
    $(document).on('click', '#mainTabs > .tabs li', function(){
        setTimeout(() => {
            if (isMobileViewport()){
                if (global.settings.civTabs === 7 && currentView !== 'settings'){
                    setMobileView('settings');
                } else if (global.settings.civTabs !== 7 && currentView === 'settings'){
                    setMobileView('main');
                }
            }
        }, 30);
    });

    // Handle Android hardware back button (Capacitor)
    document.addEventListener('backbutton', function(e){
        if ($('#mobileSpeedSheet').hasClass('is-open')){
            e.preventDefault();
            toggleSpeedModal(false);
            return;
        }
        if (inspectorOpen){
            e.preventDefault();
            clearPopper();
            return;
        }
        if (currentView !== 'main'){
            e.preventDefault();
            setMobileView('main');
        }
    });

    $(window).on('resize orientationchange', function(){
        updateLayoutOffsets();
    });

    // Initialize state
    updateSpeedUI(global.settings.speedMult || 1, !!global.settings.speedEnabled);
    // Settings (7) or the hidden evolution tab (0) can't be the play tab after reload
    const hiddenEvolveTab = global.settings.civTabs === 0 && global.settings.showCiv && !global.settings.showEvolve;
    if (global.settings.civTabs === 7 || hiddenEvolveTab){
        global.settings.civTabs = global.settings.showCiv ? 1 : 0;
    }
    setMobileView('main');
    updateResourceTicker(true);
    lastSeenLogCount = $('#msgQueueLog p').length;

    // Fast 100ms ticker sync (diff-checked) so resource counts update smoothly with zero lag
    if (tickerTimer) clearInterval(tickerTimer);
    tickerTimer = setInterval(() => updateResourceTicker(false), 100);

    // Live-refresh docked inspector cost/timers every 400ms
    if (inspectorRefreshTimer) clearInterval(inspectorRefreshTimer);
    inspectorRefreshTimer = setInterval(refreshDockedInspector, 400);

    setTimeout(updateLayoutOffsets, 120);
}
