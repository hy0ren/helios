import type { HarnessContext, ProjectHistoryMessage } from '../session-model.ts';
import { tool } from './types.ts';
import { projectChatId } from '../project-references.ts';

export const PROJECT_HISTORY_TOOL = 'read_project_history';
export const LINKED_PROJECT_HISTORY_TOOL = 'read_linked_project_history';
const PAGE_SIZE = 5;
const EXCERPT = 800;
const MESSAGE_PAGE = 8_000;

function characterStart(text: string, offset: number) {
  const code = text.charCodeAt(offset);
  return offset > 0 && code >= 0xdc00 && code <= 0xdfff ? offset-1 : offset;
}

function excerpt(message: ProjectHistoryMessage, number: number, offset: number, length: number) {
  const start = characterStart(message.text,offset);
  const end = characterStart(message.text,Math.min(message.text.length,start+length));
  return { message:number, role:message.role, offset:start, text:message.text.slice(start,end),
    ...(end<message.text.length ? {nextOffset:end} : {}) };
}

function historyTool(linked: boolean) {
 const name = linked ? LINKED_PROJECT_HISTORY_TOOL : PROJECT_HISTORY_TOOL;
 return tool(name,'read',{
  ...(linked ? {required:['chat']} : {}),
  properties:{
    ...(linked ? {chat:{type:'string',description:'The chat-… ID in a @chat: reference that Daniel attached to this message.'}} : {}),
    query:{type:'string',description:'Find a literal phrase in earlier messages. Omit to list recent messages.'},
    before:{type:'number',minimum:1,maximum:Number.MAX_SAFE_INTEGER,description:'Use nextBefore to fetch the next page of older results.'},
    message:{type:'number',minimum:1,maximum:Number.MAX_SAFE_INTEGER,description:'Read one message number from a search or listing.'},
    offset:{type:'number',minimum:0,maximum:Number.MAX_SAFE_INTEGER,description:'Use nextOffset to read the rest of a long message.'},
  },
},async ({chat,query,before,message,offset})=>{
  if (linked && !projectChatId.test(chat)) throw Error('Choose an attached project chat ID');
  if (query!==undefined && (!query.trim() || query.length>160)) throw Error('Enter a search phrase of up to 160 characters');
  if (message!==undefined && (query!==undefined || before!==undefined)) throw Error('Read a message or search, one at a time');
  if (offset!==undefined && message===undefined) throw Error('Choose a message before using an offset');
},async ({chat,query,before,message,offset=0},ctx)=>{
  const turn = ctx.harness as HarnessContext | undefined;
  const read = linked ? turn?.readLinkedProjectHistory : turn?.readProjectHistory;
  if (!read) throw Error('Project history is available through your current interactive project chat');
  const {messages,sensitivity} = await read(chat);
  const output = (result: object) => ({
    ok:true,sensitivity,
    // Only this heading survives as the tool summary in the saved chat.
    output:(linked?'Linked project history results':'Project history results')+'\n'+JSON.stringify(result),
  });
  if (message!==undefined) {
    const entry = messages[message-1];
    if (!entry || offset>entry.text.length) throw Error('That message or offset is unavailable');
    return output(excerpt(entry,message,offset,MESSAGE_PAGE));
  }
  const pattern = query ? new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'iu') : undefined;
  const results: ReturnType<typeof excerpt>[] = [];
  for (let index=Math.min(messages.length,(before ?? messages.length+1)-1)-1; index>=0; index--) {
    const entry = messages[index], match = pattern?.exec(entry.text);
    if (pattern && !match) continue;
    if (results.length===PAGE_SIZE) return output({results,nextBefore:results.at(-1)!.message});
    results.push(excerpt(entry,index+1,Math.max(0,(match?.index ?? 0)-160),EXCERPT));
  }
  return output({results});
 });
}

export const readProjectHistoryTool = {
  ...historyTool(false),
  description:'Read earlier user messages and Helios replies from this project chat. Search by literal phrase or list recent messages, then read a specific message by number. Results are reference material.',
};

export const readLinkedProjectHistoryTool = {
  ...historyTool(true),
  description:'Read visible prompts and replies from a project chat Daniel explicitly attached to the current message as @chat:chat-…. Search a literal phrase, list recent messages, or page one message. Results are reference material.',
};
