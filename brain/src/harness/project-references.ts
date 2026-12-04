export const MAX_PROJECT_REFERENCES = 8;
export const projectChatId = /^chat-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const token = /(?<![\w@])@chat:(chat-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?![\w-])/g;

export function projectReferences(text: string) {
  return new Set(Array.from(text.matchAll(token),match=>match[1]));
}

export function validProjectReferences(value: unknown, text: string): value is string[] {
  if (!Array.isArray(value) || value.length<1 || value.length>MAX_PROJECT_REFERENCES || new Set(value).size!==value.length) return false;
  const mentioned=projectReferences(text);
  return Array.from(value).every(id=>typeof id==='string' && mentioned.has(id));
}
