import { Generate, eventSource, event_types, saveSettingsDebounced,
    is_send_press, swipeState, showSwipeButtons, setExtensionPrompt, extension_prompt_types } from '../../../../script.js';
import { extension_settings, getContext } from '../../../extensions.js';
import { callGenericPopup, POPUP_TYPE } from '../../../popup.js';
import { hasPendingFileAttachment } from '../../../chats.js';
import { shouldSendOnEnter } from '../../../RossAscends-mods.js';
import { is_group_generating } from '../../../group-chats.js';
import { SWIPE_STATE } from '../../../constants.js';
import { copyText, getStringHash } from '../../../utils.js';
import { bracketPrompts } from './prompt.js';

const KEY = 'sseukssak';
const SCAN_KEY = 'sseukssak_keyword_scan';
const VERSION = '1.1.7';
// This is a local UI lock, independent of server/account authentication.
const DEVELOPER_PASSWORD_HASH = 304361603456167;
const DEVELOPER_UNLOCK_KEY = 'sseukssak_developer_unlocked';
let developerUnlocked = false;
const selected = new Map();
let settings;
let bar;
let preview;
let composer;
let syncPreview;
let armed = null;
let request = null;
let emptySending = false;
let timing = null;
const timings = [];
const allowedTypes = new Set([undefined, 'normal', 'regenerate', 'swipe', 'continue']);

function markTiming(name) {
    if (timing && timing.status === '진행 중' && timing.points[name] === undefined) timing.points[name] = performance.now();
}

function finishTiming(status) {
    if (!timing || timing.status !== '진행 중') return;
    markTiming('finished');
    timing.status = status;
}

function timingReport() {
    const intervals = [
        ['send', 'started', '전송 → 생성 시작'],
        ['started', 'commands', '생성 시작 → 명령 처리 후'],
        ['commands', 'intercept', '명령 처리 후 → 쓱싹 진입'],
        ['intercept', 'injected', '쓱싹 문구 삽입'],
        ['injected', 'rendered', '쓱싹 화면 갱신'],
        ['rendered', 'ready', '주입 후 → 최종 프롬프트'],
    ];
    if (!timings.length) return `쓱싹 ${VERSION}\n아직 전송 기록이 없습니다. 주입문을 선택하고 한 번 전송해 주세요.`;
    return [`쓱싹 ${VERSION} · 최근 전송 시간`, ...timings.slice().reverse().map(row => {
        const values = intervals.map(([start, end, label]) => `${label}: ${row.points[end] === undefined || row.points[start] === undefined ? '미도달' : `${((row.points[end] - row.points[start]) / 1000).toFixed(3)}초`}`);
        const elapsed = ((row.points.ready ?? row.points.finished ?? performance.now()) - row.points.send) / 1000;
        return `${row.mode} · ${row.status}\n${values.join('\n')}\n전송부터 합계: ${elapsed.toFixed(3)}초`;
    }), '시간은 이 브라우저에서 측정합니다. 주입 후 구간에는 다른 확장과 실리태번의 프롬프트 처리가 포함됩니다.'].join('\n\n');
}

function developerReport() {
    const records = timings.slice().reverse().map(row => ({
        at: row.at, mode: row.mode, status: row.status, selections: row.selections,
        events: Object.entries(row.points).map(([stage, at]) => ({ stage, elapsedMs: Math.round((at - row.points.send) * 1000) / 1000 })),
    }));
    return `${timingReport()}\n\n--- 단계별 로그 ---\n${JSON.stringify({ extension: KEY, version: VERSION, records }, null, 2)}`;
}

function developerIsUnlocked() {
    try {
        const stored = globalThis.localStorage?.getItem(DEVELOPER_UNLOCK_KEY);
        if (stored !== undefined) developerUnlocked = stored === '1';
    } catch { /* Retain the in-memory choice if browser storage is unavailable. */ }
    return developerUnlocked;
}

function setDeveloperUnlocked(value) {
    developerUnlocked = value;
    try {
        if (value) globalThis.localStorage?.setItem(DEVELOPER_UNLOCK_KEY, '1');
        else globalThis.localStorage?.removeItem(DEVELOPER_UNLOCK_KEY);
    } catch { /* The current page still remembers the choice. */ }
}

async function showDeveloperLog() {
    const root = element('div', 'sseukssak-manager sseukssak-developer');
    const unlock = element('form', 'sseukssak-unlock');
    const password = element('input', 'text_pole');
    password.type = 'password';
    password.autocomplete = 'off';
    password.inputMode = 'numeric';
    password.placeholder = '비밀번호';
    password.setAttribute('aria-label', '제작자 비밀번호');
    const open = button('열기', null, () => {});
    open.type = 'submit';
    const error = element('small', 'sseukssak-log-status');
    error.setAttribute('role', 'status');
    unlock.append(password, open, error);
    const panel = element('div', 'sseukssak-log-panel');
    panel.hidden = true;
    const output = element('textarea', 'text_pole sseukssak-log-output');
    output.readOnly = true;
    output.rows = 18;
    output.setAttribute('aria-label', '쓱싹 제작자 로그');
    const status = element('small', 'sseukssak-log-status');
    status.setAttribute('role', 'status');
    const refresh = () => { output.value = developerReport(); status.textContent = ''; };
    const actions = element('div', 'sseukssak-actions');
    actions.append(button('새로고침', null, refresh), button('로그 복사', null, async () => {
        refresh();
        try { await copyText(output.value); status.textContent = '로그를 복사했어요.'; }
        catch { output.focus(); output.select(); status.textContent = '아래 로그를 선택했어요. 직접 복사해 주세요.'; }
    }), button('잠그기', null, () => {
        setDeveloperUnlocked(false);
        panel.hidden = true;
        output.value = '';
        status.textContent = '';
        unlock.hidden = false;
        error.textContent = '';
        password.focus();
    }));
    panel.append(actions, output, status);
    const checkPassword = () => {
        const matched = getStringHash(password.value) === DEVELOPER_PASSWORD_HASH;
        password.value = '';
        if (!matched) { error.textContent = '비밀번호가 맞지 않아요.'; password.focus(); return; }
        setDeveloperUnlocked(true);
        unlock.hidden = true;
        panel.hidden = false;
        refresh();
    };
    unlock.onsubmit = event => { event.preventDefault(); event.stopPropagation(); checkPassword(); };
    password.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); checkPassword(); }
    });
    root.append(element('h3', '', '제작자 로그'), unlock, panel);
    if (developerIsUnlocked()) { unlock.hidden = true; panel.hidden = false; refresh(); }
    await callGenericPopup(root, POPUP_TYPE.TEXT, '', { wide: true, allowVerticalScrolling: true });
}

function save() {
    saveSettingsDebounced();
}

function clearKeywordScan() {
    const prompts = getContext().extensionPrompts;
    if (prompts) delete prompts[SCAN_KEY];
}

function entriesSelected() {
    return [...selected.keys()].map(id => settings.entries.find(entry => entry.id === id)).filter(Boolean);
}

function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(label, icon, action) {
    const node = element('button', 'menu_button sseukssak-button');
    node.type = 'button';
    node.title = label;
    node.setAttribute('aria-label', label);
    if (icon) node.append(element('i', `fa-solid ${icon}`));
    else node.textContent = label;
    node.addEventListener('click', action);
    return node;
}

function render() {
    bar.classList.toggle('sseukssak-collapsed', settings.collapsed);
    const buttons = bar.querySelector('.sseukssak-toggles');
    buttons.hidden = settings.collapsed;
    buttons.replaceChildren();
    for (const entry of settings.entries) {
        const toggle = button(entry.label, null, () => {
            const mode = selected.get(entry.id)?.mode;
            if (mode === 'continuous') selected.delete(entry.id);
            else selected.set(entry.id, { mode: mode === 'once' ? 'continuous' : 'once' });
            render();
        });
        const mode = selected.get(entry.id)?.mode || 'off';
        const modeLabel = { off: '꺼짐', once: '이번 한 번', continuous: '연속 주입' }[mode];
        toggle.title = `${entry.label} · ${modeLabel}`;
        toggle.setAttribute('aria-description', modeLabel);
        toggle.setAttribute('aria-pressed', String(selected.has(entry.id)));
        toggle.classList.toggle('sseukssak-active', selected.has(entry.id));
        toggle.classList.toggle('sseukssak-continuous', mode === 'continuous');
        toggle.disabled = Boolean(request?.intercepted && (is_send_press || is_group_generating || emptySending));
        buttons.append(toggle);
    }
    const collapse = bar.querySelector('.sseukssak-collapse');
    collapse.replaceChildren(element('i', `fa-solid ${settings.collapsed ? 'fa-chevron-down' : 'fa-chevron-up'}`));
    collapse.title = settings.collapsed ? '펼치기' : '접기';
    collapse.setAttribute('aria-label', collapse.title);
    collapse.setAttribute('aria-expanded', String(!settings.collapsed));
    preview.replaceChildren();
    for (const entry of settings.previewEnabled && !settings.collapsed ? entriesSelected() : []) {
        preview.append(element('div', 'sseukssak-preview-item', `[${entry.body}]`));
    }
    preview.hidden = !preview.childElementCount;
    composer.classList.toggle('sseukssak-has-preview', !preview.hidden);
    syncPreview();
}

async function manage() {
    const root = element('div', 'sseukssak-manager');
    const header = element('div', 'sseukssak-header');
    const heading = element('h3', 'sseukssak-brand');
    const headingIcon = element('img', 'sseukssak-icon');
    headingIcon.src = new URL('./icon.png', import.meta.url).href;
    headingIcon.alt = '';
    heading.append(headingIcon, element('span', '', '쓱싹'));
    header.append(heading, button('추가', 'fa-plus', () => edit()));
    const previewControl = element('label', 'sseukssak-preview-control');
    const previewToggle = element('input', 'sseukssak-preview-toggle');
    previewToggle.type = 'checkbox';
    previewToggle.checked = settings.previewEnabled;
    previewToggle.setAttribute('role', 'switch');
    previewToggle.setAttribute('aria-label', '입력창 미리보기');
    previewToggle.addEventListener('change', () => {
        settings.previewEnabled = previewToggle.checked;
        save();
        render();
    });
    previewControl.append(element('span', '', '입력창 미리보기'), previewToggle);
    const list = element('div', 'sseukssak-list');
    const editor = element('form', 'sseukssak-editor');
    editor.hidden = true;
    const developer = button('제작자 로그', null, () => void showDeveloperLog());
    developer.classList.add('sseukssak-developer-button');
    const footer = element('div', 'sseukssak-actions');
    footer.append(developer);
    root.append(header, previewControl, list, editor, footer);
    let editingId;

    function refresh() {
        list.replaceChildren();
        if (!settings.entries.length) list.append(element('p', '', '+ 버튼으로 주입문을 추가하세요.'));
        settings.entries.forEach(entry => {
            const row = element('div', 'sseukssak-row');
            row.append(element('span', 'sseukssak-title', entry.title));
            row.append(button('수정', 'fa-pen', () => edit(entry)), button('삭제', 'fa-trash', async () => {
                const confirmed = await callGenericPopup('이 주입문을 삭제할까요?', POPUP_TYPE.CONFIRM);
                if (confirmed !== 1) return;
                settings.entries = settings.entries.filter(item => item.id !== entry.id);
                selected.delete(entry.id);
                if (editingId === entry.id) editor.hidden = true;
                save();
                refresh();
                render();
            }));
            list.append(row);
        });
    }

    function edit(entry) {
        editingId = entry?.id;
        editor.replaceChildren();
        const fields = {};
        for (const [name, label, value] of [['title', '제목', entry?.title], ['label', '토글 이름', entry?.label], ['body', '주입문', entry?.body]]) {
            const wrapper = element('label', 'sseukssak-field', label);
            const input = element(name === 'body' ? 'textarea' : 'input', 'text_pole');
            input.value = value || '';
            input.required = true;
            if (name === 'body') input.rows = 6;
            wrapper.append(input);
            fields[name] = input;
            editor.append(wrapper);
        }
        const actions = element('div', 'sseukssak-actions');
        const submit = button('저장', null, () => {});
        submit.type = 'submit';
        actions.append(submit, button('취소', null, () => { editor.hidden = true; }));
        editor.append(actions);
        editor.onsubmit = event => {
            event.preventDefault();
            const values = Object.fromEntries(Object.entries(fields).map(([name, input]) => [name, input.value.trim()]));
            if (Object.values(values).some(value => !value)) return;
            const existing = settings.entries.find(item => item.id === editingId);
            if (existing) Object.assign(existing, values);
            else settings.entries.push({ id: crypto.randomUUID(), ...values });
            save();
            editor.hidden = true;
            refresh();
            render();
        };
        editor.hidden = false;
        fields.title.focus();
    }
    refresh();
    await callGenericPopup(root, POPUP_TYPE.TEXT, '', { wide: true, allowVerticalScrolling: true });
}

function arm({ generationStarted = false } = {}) {
    if (!selected.size || emptySending || (!generationStarted && (is_send_press || is_group_generating))) return;
    clearKeywordScan();
    request = null;
    const token = {};
    armed = token;
    finishTiming('새 전송으로 종료');
    timing = { at: new Date().toISOString(), selections: { once: [...selected.values()].filter(state => state.mode === 'once').length,
        continuous: [...selected.values()].filter(state => state.mode === 'continuous').length },
        mode: generationStarted ? '스와이프·재생성' : document.getElementById('send_textarea').value ? '일반 입력 + 쓱싹' : '빈 입력 + 쓱싹',
        status: '진행 중', points: { send: performance.now() } };
    timings.push(timing);
    if (timings.length > 10) timings.shift();
    // Character loading can precede the generation events.
    setTimeout(() => { if (armed === token) { armed = null; finishTiming('생성 시작 전 만료'); } }, 30000);
}

async function sendEmpty() {
    if (is_send_press || is_group_generating || emptySending || swipeState !== SWIPE_STATE.NONE) return;
    arm();
    emptySending = true;
    try {
        // Core automatic_trigger skips send_if_empty and creates a fresh reply.
        await Generate('normal', { automatic_trigger: true });
    } catch (error) {
        finishTiming('생성 오류');
        console.error('[쓱싹] 생성 실패', error);
        globalThis.toastr?.error('생성에 실패했습니다. API 연결과 오류 메시지를 확인하세요.', '쓱싹');
    } finally {
        finishTiming('생성 종료');
        emptySending = false;
        request = null;
        armed = null;
        clearKeywordScan();
        showSwipeButtons();
        render();
    }
}

function onSend(event) {
    if (!selected.size || is_send_press || is_group_generating || emptySending) return;
    const input = document.getElementById('send_textarea');
    if (input.value === '' && !hasPendingFileAttachment()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void sendEmpty();
    } else arm();
}

// Only direct main-chat UI actions arm the extension. Quiet/raw extension calls cannot arm it.
globalThis.sseukssakIntercept = (chat, contextSize, abort, type) => {
    if (!request || request.intercepted || type !== request.type || !allowedTypes.has(type)) return;
    markTiming('intercept');
    const index = chat.findLastIndex(message => message.is_user);
    // Empty sends are the current input, not an edit to an earlier RP turn.
    if (request.newUserMessage || index < 0) chat.push({ is_user: true, is_system: false, name: getContext().name1, mes: request.suffix });
    else chat[index] = { ...chat[index], mes: `${chat[index].mes}\n\n${request.suffix}` };
    request.intercepted = true;
    // Scan-only input reaches WI at any enabled scan depth without a second model injection.
    setExtensionPrompt(SCAN_KEY, request.suffix, extension_prompt_types.NONE, 0, true);
    markTiming('injected');
    render();
    markTiming('rendered');
};

jQuery(() => {
    const stored = extension_settings[KEY];
    settings = extension_settings[KEY] = {
        entries: Array.isArray(stored?.entries) ? stored.entries
            .filter(entry => entry && typeof entry.id === 'string' && typeof entry.body === 'string')
            .map(({ id, title, label, body }) => ({ id, title, label, body })) : [],
        collapsed: Boolean(stored?.collapsed),
        previewEnabled: typeof stored?.previewEnabled === 'boolean'
            ? stored.previewEnabled
            : Boolean(Array.isArray(stored?.entries) && stored.entries.some(entry => entry?.visible)),
    };
    if (stored?.previewEnabled === undefined) save();
    const input = document.getElementById('send_textarea');
    const form = document.getElementById('send_form');
    if (!input || !form) return;
    bar = element('div', 'sseukssak-bar');
    const manager = button('쓱싹', null, () => void manage());
    const icon = element('img', 'sseukssak-icon');
    icon.src = new URL('./icon.png', import.meta.url).href;
    icon.alt = '';
    manager.replaceChildren(icon);
    const collapse = button('접기', 'fa-chevron-up', () => {
        settings.collapsed = !settings.collapsed;
        save();
        render();
    });
    collapse.classList.add('sseukssak-collapse');
    const content = element('div', 'sseukssak-content');
    content.append(manager, element('div', 'sseukssak-toggles'));
    bar.append(collapse, content);
    // Share one themed surface with OOC Chat inside the normal composer region.
    const stack = element('div', 'sseukssak-stack');
    stack.append(bar);
    const inputRegion = form.parentElement;
    form.before(stack);
    const joinOocBar = () => {
        const ooc = document.getElementById('ooc-chat-container');
        if (ooc && ooc.parentElement !== stack) stack.append(ooc);
        // Cue Card and other composer bars keep their space above this pair.
        if (stack.nextElementSibling !== form) form.before(stack);
    };
    joinOocBar();
    const placementObserver = new MutationObserver(joinOocBar);
    placementObserver.observe(inputRegion, { childList: true });
    // Keep the native textarea, caret and value, and extend its visual surface below it.
    composer = input.parentElement;
    composer.classList.add('sseukssak-input-host');
    const mirror = element('div', 'sseukssak-mirror');
    mirror.setAttribute('aria-hidden', 'true');
    const mirrorContent = element('div', 'sseukssak-mirror-content');
    const mirrorInput = element('div', 'sseukssak-mirror-input');
    preview = element('div', 'sseukssak-preview');
    mirrorContent.append(mirrorInput, preview);
    mirror.append(mirrorContent);
    composer.append(mirror);
    syncPreview = () => {
        mirror.hidden = preview.hidden;
        if (preview.hidden) {
            input.style.removeProperty('--sseukssak-preview-space');
            return;
        }
        const style = getComputedStyle(input);
        mirror.style.font = style.font;
        mirror.style.lineHeight = style.lineHeight;
        mirror.style.letterSpacing = style.letterSpacing;
        mirror.style.color = style.color;
        mirror.style.padding = `${style.paddingTop} ${style.paddingRight} 0 ${style.paddingLeft}`;
        mirror.style.left = `${input.offsetLeft + input.clientLeft}px`;
        mirror.style.top = `${input.offsetTop + input.clientTop}px`;
        mirror.style.width = `${input.clientWidth}px`;
        mirror.style.height = `${input.clientHeight}px`;
        mirrorInput.textContent = input.value.endsWith('\n') ? `${input.value}\u200b` : input.value;
        mirrorInput.hidden = !input.value;
        preview.style.marginTop = input.value ? '1lh' : '0';
        input.style.setProperty('--sseukssak-preview-space', `${preview.offsetHeight + (input.value ? parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2 : 0)}px`);
        // Padding can grow field-sizing without changing the content-box size.
        mirror.style.height = `${input.clientHeight}px`;
        mirrorContent.style.transform = `translateY(${-input.scrollTop}px)`;
    };
    input.addEventListener('input', syncPreview);
    input.addEventListener('scroll', syncPreview);
    new ResizeObserver(syncPreview).observe(input, { box: 'border-box' });
    const themeObserver = new MutationObserver(syncPreview);
    themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });

    document.addEventListener('click', event => {
        if (!(event.target instanceof Element)) return;
        if (event.target.closest('#ooc-chat-label') && document.getElementById('ooc-chat-container')?.classList.contains('ooc-chat-collapsed')) {
            document.getElementById('ooc-chat-collapse')?.click();
        }
        if (event.target.closest('#send_but')) onSend(event);
        else if (event.target.closest('#ooc-chat-send') && document.getElementById('ooc-chat-input')?.value.trim()) arm();
        else if (event.target.closest('#option_regenerate, #option_continue, #mes_continue')) arm();
    }, true);
    document.addEventListener('keydown', event => {
        if (event.target === input && event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing && shouldSendOnEnter()) onSend(event);
        if (event.target.id === 'ooc-chat-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing && !event.repeat && event.target.value.trim()) arm();
    }, true);
    eventSource.on(event_types.GENERATION_STARTED, (type, options, dryRun) => {
        if (dryRun || !allowedTypes.has(type) || options?.quiet_prompt) {
            clearKeywordScan();
            return;
        }
        if (!dryRun && !options?.automatic_trigger && ['swipe', 'regenerate'].includes(type)) arm({ generationStarted: true });
        if (armed) markTiming('started');
    });
    eventSource.on(event_types.GENERATION_AFTER_COMMANDS, (type, options, dryRun) => {
        if (dryRun || !armed || !allowedTypes.has(type)) return;
        markTiming('commands');
        armed = null;
        request = { type, suffix: bracketPrompts(entriesSelected()), activations: [...selected],
            newUserMessage: emptySending && [undefined, 'normal'].includes(type), intercepted: false };
        render();
    });
    eventSource.on(event_types.GENERATE_AFTER_DATA, (data, dryRun) => {
        if (dryRun || !request?.intercepted) return;
        clearKeywordScan();
        const promptText = Array.isArray(data.prompt)
            ? data.prompt.filter(message => message.role === 'user').map(message => Array.isArray(message.content)
                ? message.content.map(part => part.text || '').join('\n')
                : message.content || '').join('\n')
            : String(data.prompt ?? data.input ?? '');
        if (!promptText.includes(request.suffix)) return;
        markTiming('ready');
        finishTiming('프롬프트 완성');
        for (const [id, state] of request.activations) {
            if (state.mode === 'once' && selected.get(id) === state) selected.delete(id);
        }
        request = null;
        render();
    });
    eventSource.on(event_types.WORLDINFO_SCAN_DONE, clearKeywordScan);
    eventSource.on(event_types.GENERATION_ENDED, () => { clearKeywordScan(); render(); });
    eventSource.on(event_types.GENERATION_STOPPED, () => { finishTiming('전송 중단'); clearKeywordScan(); request = null; armed = null; render(); });
    eventSource.on(event_types.CHAT_CHANGED, () => {
        finishTiming('채팅 전환');
        selected.clear();
        request = null;
        armed = null;
        clearKeywordScan();
        render();
    });
    render();
});
