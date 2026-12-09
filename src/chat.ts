export const CHAT_LIMIT=4;
export const CHAT_MAX_LENGTH=120;
export const CHAT_INTERVAL=1200;
export type ChatMessage={id:number;name:string;text:string};
export function cleanChat(value:unknown):string|null{
  if(typeof value!=='string'||value.length>CHAT_MAX_LENGTH)return null;
  const text=value.trim();
  if(!text||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return null;
  return text;
}
export function readChat(value:unknown):ChatMessage[]|null{
  if(!Array.isArray(value)||value.length>CHAT_LIMIT)return null;
  if(value.some(m=>!m||!Number.isSafeInteger(m.id)||m.id<1||typeof m.name!=='string'||m.name.length>120||typeof m.text!=='string'||cleanChat(m.text)!==m.text))return null;
  return value.map(m=>({id:m.id,name:m.name,text:m.text}));
}
