export function bracketPrompts(entries) {
    return entries.map(entry => `[${entry.body.trim()}]`).join('\n');
}

export function appendToChat(messages, suffix) {
    const index = messages.findLastIndex(message => message.role === 'user');
    if (index < 0) {
        messages.push({ role: 'user', content: suffix });
        return;
    }
    const message = messages[index];
    if (Array.isArray(message.content)) {
        // Copy multimodal parts so shared history and media objects stay intact.
        message.content = [...message.content, { type: 'text', text: `\n\n${suffix}` }];
    } else {
        message.content = [message.content, suffix].filter(Boolean).join('\n\n');
    }
}
