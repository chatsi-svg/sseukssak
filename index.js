import { Generate, eventSource, event_types, saveSettingsDebounced, main_api,
    is_send_press, swipeState, showSwipeButtons } from '../../../../script.js';
import { extension_settings } from '../../../extensions.js';
import { callGenericPopup, POPUP_TYPE } from '../../../popup.js';
import { hasPendingFileAttachment } from '../../../chats.js';
import { shouldSendOnEnter } from '../../../RossAscends-mods.js';
import { is_group_generating } from '../../../group-chats.js';
import { SWIPE_STATE } from '../../../constants.js';
import { bracketPrompts, appendToChat } from './prompt.js';

const KEY = 'sseukssak';
const selected = new Set();
let settings;
let bar;
let preview;
let composer;
let syncPreview;
let armed = null;
let request = null;
let currentType;
let emptySending = false;
const readyPrompts = new WeakSet();
const allowedTypes = new Set([undefined, 'normal', 'regenerate', 'swipe', 'continue']);

function save() {
    saveSettingsDebounced();
}

function entriesSelected() {
    return [...selected].map(id => settings.entries.find(entry => entry.id === id)).filter(Boolean);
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
            if (selected.has(entry.id)) selected.delete(entry.id);
            else selected.add(entry.id);
            render();
        });
        toggle.setAttribute('aria-pressed', String(selected.has(entry.id)));
        toggle.classList.toggle('sseukssak-active', selected.has(entry.id));
        toggle.disabled = Boolean(request?.intercepted);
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
    root.append(header, previewControl, list, editor);
    let editingId;

    function refresh() {
        list.replaceChildren();
        if (!settings.entries.length) list.append(element('p', '', '+ 버튼으로 주입문을 추가하세요.'));
        settings.entries.forEach((entry, index) => {
            const row = element('div', 'sseukssak-row');
            row.append(element('span', 'sseukssak-title', entry.title));
            for (const [offset, icon, label] of [[-1, 'fa-arrow-up', '위로'], [1, 'fa-arrow-down', '아래로']]) {
                const move = button(label, icon, () => {
                    const other = index + offset;
                    [settings.entries[index], settings.entries[other]] = [settings.entries[other], settings.entries[index]];
                    save();
                    refresh();
                    render();
                });
                move.disabled = index + offset < 0 || index + offset >= settings.entries.length;
                row.append(move);
            }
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

function arm() {
    if (!selected.size || is_send_press || is_group_generating || emptySending) return;
    const token = {};
    armed = token;
    // Character loading can precede the generation events.
    setTimeout(() => { if (armed === token) armed = null; }, 30000);
}

async function sendEmpty() {
    if (is_send_press || is_group_generating || emptySending || swipeState !== SWIPE_STATE.NONE) return;
    arm();
    emptySending = true;
    try {
        // Core automatic_trigger skips send_if_empty and creates a fresh reply.
        await Generate('normal', { automatic_trigger: true });
    } catch (error) {
        console.error('[쓱싹] 생성 실패', error);
        globalThis.toastr?.error('생성에 실패했습니다. API 연결과 오류 메시지를 확인하세요.', '쓱싹');
    } finally {
        emptySending = false;
        request = null;
        armed = null;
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
    if (!request || type !== request.type || !allowedTypes.has(type)) return;
    if (request.chats.has(chat)) return;
    request.chats.add(chat);
    request.intercepted = true;
    if (main_api === 'openai') return;
    const index = chat.findLastIndex(message => message.is_user);
    if (index < 0) chat.push({ is_user: true, is_system: false, name: SillyTavern.getContext().name1, mes: request.suffix });
    else chat[index] = { ...chat[index], mes: `${chat[index].mes}\n\n${request.suffix}` };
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
    if (getComputedStyle(inputRegion).position === 'static') inputRegion.classList.add('sseukssak-dock-host');
    inputRegion.prepend(stack);
    const positionDock = () => {
        const regionBox = inputRegion.getBoundingClientRect();
        const formBox = form.getBoundingClientRect();
        stack.style.setProperty('--sseukssak-dock-top', `${formBox.top - regionBox.top - inputRegion.clientTop + inputRegion.scrollTop}px`);
        stack.style.setProperty('--sseukssak-dock-left', `${formBox.left - regionBox.left - inputRegion.clientLeft + inputRegion.scrollLeft}px`);
        stack.style.setProperty('--sseukssak-dock-width', `${formBox.width}px`);
    };
    const joinOocBar = () => {
        const ooc = document.getElementById('ooc-chat-container');
        if (ooc && ooc.parentElement !== stack) stack.append(ooc);
        positionDock();
    };
    joinOocBar();
    const placementObserver = new MutationObserver(joinOocBar);
    placementObserver.observe(inputRegion, { childList: true });
    const dockResizeObserver = new ResizeObserver(positionDock);
    dockResizeObserver.observe(inputRegion);
    dockResizeObserver.observe(form);
    const dockStyleObserver = new MutationObserver(positionDock);
    dockStyleObserver.observe(form, { attributes: true, attributeFilter: ['style', 'class'] });
    dockStyleObserver.observe(inputRegion, { attributes: true, attributeFilter: ['style', 'class'] });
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
        else if (event.target.closest('#option_regenerate, #option_continue, #mes_continue, .last_mes .swipe_right')) arm();
    }, true);
    document.addEventListener('keydown', event => {
        if (event.target === input && event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing && shouldSendOnEnter()) onSend(event);
        if (event.target.id === 'ooc-chat-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing && !event.repeat && event.target.value.trim()) arm();
    }, true);
    eventSource.on(event_types.GENERATION_STARTED, (type, options, dryRun) => {
        if (!dryRun) currentType = type;
    });
    eventSource.on(event_types.GENERATION_AFTER_COMMANDS, (type, options, dryRun) => {
        if (dryRun || !armed || !allowedTypes.has(type)) return;
        armed = null;
        request = { type, suffix: bracketPrompts(entriesSelected()), ids: [...selected], intercepted: false, chats: new WeakSet() };
        render();
    });
    eventSource.on(event_types.CHAT_COMPLETION_PROMPT_READY, ({ chat, dryRun }) => {
        if (!dryRun && request?.intercepted && currentType === request.type) readyPrompts.add(chat);
    });
    eventSource.on(event_types.GENERATE_AFTER_DATA, (data, dryRun) => {
        if (dryRun || !request?.intercepted) return;
        if (main_api === 'openai') {
            if (!readyPrompts.has(data.prompt)) return;
            // The final API message array is separate from the persisted chat.
            data.prompt = structuredClone(data.prompt);
            appendToChat(data.prompt, request.suffix);
        } else if (!String(data.prompt ?? data.input ?? '').includes(request.suffix)) return;
        for (const id of request.ids) selected.delete(id);
        request = null;
        render();
    });
    for (const type of [event_types.GENERATION_ENDED, event_types.GENERATION_STOPPED]) {
        eventSource.on(type, () => { request = null; armed = null; render(); });
    }
    eventSource.on(event_types.CHAT_CHANGED, () => {
        selected.clear();
        request = null;
        armed = null;
        render();
    });
    render();
});
