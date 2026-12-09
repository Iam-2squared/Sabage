import {describe,it,expect} from 'vitest';
import {cleanChat,readChat,CHAT_LIMIT} from './chat';
describe('arena chat',()=>{
 it('accepts Japanese and emoji as literal text, bounds length and rejects control characters',()=>{
   expect(cleanChat('  雪だるま⛄  ')).toBe('雪だるま⛄');
   expect(cleanChat('<img>')).toBe('<img>');
   for(const value of ['', ' ', 'a'.repeat(121), 7, 'a\nb', 'a\u202eb'])expect(cleanChat(value)).toBeNull();
 });
 it('validates a bounded, server-authored history',()=>{
   const m={id:1,name:'Player',text:'hello'};
   expect(readChat([m])).toEqual([m]);
   expect(readChat(Array(CHAT_LIMIT+1).fill(m))).toBeNull();
   expect(readChat([{...m,id:0}])).toBeNull();
   expect(readChat([{...m,text:' '}])).toBeNull();
   expect(readChat([{...m,text:null}])).toBeNull();
 });
});
