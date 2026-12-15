const blankStyle = Object.freeze({ fg:-1, bg:-1, bold:false, underline:false, reverse:false });
const drawing = { j:'┘', k:'┐', l:'┌', m:'└', n:'┼', q:'─', t:'├', u:'┤', v:'┴', w:'┬', x:'│' };
const clamp = (value, maximum) => Math.max(0, Math.min(value, maximum));
const wide = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
export const scrollbackRows = 5000, scrollbackBytes = 2 * 1024 * 1024;
const pageRows = 64;

function styledRuns(line) {
  const runs = [];
  for (const cell of line) {
    const last = runs.at(-1);
    if (last?.[1] === cell.style) last[0] += cell.text;
    else runs.push([cell.text,cell.style]);
  }
  return runs;
}

const rowCost = runs => runs.reduce((total,[text])=>total + text.length * 2 + 96,0);

export function createScreen(columns=110, height=30, reply=(_answer)=>{}, previousRows=[]) {
  let style=blankStyle, cursorVisible=true, applicationCursor=false, bracketedPaste=false, wrap=true, origin=false, insert=false, graphics=false;
  let mouseMode=0, mouseEncoding=0;
  let parse='', params='', charset='';
  const blank = () => ({ text:' ', style });
  const blankLine = () => Array.from({length:columns},blank);
  const buffer = () => ({ grid:Array.from({length:height},blankLine), row:0, col:0, top:0, bottom:height-1, wrapped:false, saved:null });
  let normal=buffer(), alternate=null;
  const saved = new Array(scrollbackRows);
  let firstSaved=0, nextSaved=0, savedBytes=0;
  function saveRuns(runs) {
    const bytes = rowCost(runs);
    if (bytes > scrollbackBytes) return;
    while (nextSaved-firstSaved >= scrollbackRows || savedBytes+bytes > scrollbackBytes) {
      const index = firstSaved++ % scrollbackRows;
      savedBytes -= saved[index].bytes;
      saved[index] = undefined;
    }
    saved[nextSaved++ % scrollbackRows] = { runs, bytes };
    savedBytes += bytes;
  }
  const save = line => saveRuns(styledRuns(line));
  for (const row of previousRows) saveRuns(row);
  function copyText() {
    const lines = [], buffer = current();
    if (!alternate) {
      for (let index=firstSaved;index<nextSaved;index++) {
        lines.push(saved[index % scrollbackRows].runs.map(([text])=>text).join('').trimEnd());
      }
    }
    lines.push(...buffer.grid.map(line=>line.map(cell=>cell.text).join('').trimEnd()));
    return lines.join('\n').trimEnd();
  }
  function archive() {
    const rows = [];
    let bytes = 0;
    const take = (runs, cost) => {
      if (rows.length >= scrollbackRows || bytes + cost > scrollbackBytes) return false;
      rows.push(runs);
      bytes += cost;
      return true;
    };
    // Only the normal buffer survives. Empty screen padding does not become scrollback.
    let end = normal.grid.length;
    while (end > normal.row && normal.grid[end-1].every(cell=>cell.text === ' ' && cell.style === blankStyle)) end--;
    for (let row=end-1;row>=0;row--) {
      const runs = styledRuns(normal.grid[row]);
      if (!take(runs,rowCost(runs))) return rows.reverse();
    }
    for (let index=nextSaved-1;index>=firstSaved;index--) {
      const {runs,bytes:cost} = saved[index % scrollbackRows];
      if (!take(runs,cost)) break;
    }
    return rows.reverse();
  }
  function clearHistory() {
    saved.fill(undefined);
    firstSaved=nextSaved;
    savedBytes=0;
  }
  function history(from,count) {
    if (alternate || !Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(count) || count < 1) return null;
    const first = Math.min(nextSaved,Math.max(firstSaved,from));
    const end = Math.min(nextSaved,first+Math.min(count,pageRows));
    const rows = [];
    for (let index=first;index<end;index++) rows.push(saved[index % scrollbackRows].runs);
    return { first, rows };
  }
  function find(query) {
    const pattern = new RegExp(RegExp.escape(query),'giu'), matches = [];
    const first = alternate ? 0 : firstSaved, live = alternate ? 0 : nextSaved;
    const grid = current().grid;
    for (let row=live+grid.length-1; row>=first; row--) {
      const source = row>=live ? grid[row-live].map(cell=>cell.text) : saved[row%scrollbackRows].runs.map(([text])=>text);
      const found = [...source.join('').matchAll(pattern)];
      for (let i=found.length-1; i>=0; i--) {
        if (matches.length===2000) return {matches:matches.reverse(),capped:true};
        const match = found[i];
        matches.push({row,start:match.index,end:match.index+match[0].length});
      }
    }
    return {matches:matches.reverse(),capped:false};
  }
  const current = () => alternate || normal;
  function move(b,row,col) {
    b.row=clamp(row,height-1); b.col=clamp(col,columns-1); b.wrapped=false;
  }
  function scroll(b,top,bottom,amount,saveHistory=false) {
    const count=Math.min(Math.abs(amount),bottom-top+1);
    if (amount>0) {
      const removed = b.grid.splice(top,count);
      if (saveHistory && b === normal && top === 0 && bottom === height-1) for (const line of removed) save(line);
      b.grid.splice(bottom-count+1,0,...Array.from({length:count},blankLine));
    } else {
      b.grid.splice(bottom-count+1,count);
      b.grid.splice(top,0,...Array.from({length:count},blankLine));
    }
  }
  function newline(b) {
    if (b.row===b.bottom) scroll(b,b.top,b.bottom,1,true);
    else b.row=Math.min(b.row+1,height-1);
    b.wrapped=false;
  }
  function erase(line,start,end) {
    const from=start>0&&line[start]?.text==='' ? start-1 : start;
    const to=line[end]?.text==='' ? end+1 : end;
    for(let col=from;col<to;col++)line[col]=blank();
  }
  function print(char) {
    const b=current();
    if (/\p{Mark}/u.test(char)) {
      const line=b.grid[b.row], prev=Math.max(0,b.wrapped?b.col:b.col-1);
      const index=line[prev].text===''&&prev>0?prev-1:prev;
      if(line[index].text.length<32) line[index]={...line[index],text:line[index].text+char};
      return;
    }
    char=graphics?(drawing[char]??char):char;
    const width=columns>1&&wide.test(char)?2:1;
    if (b.wrapped) { if(wrap){b.col=0;newline(b);} b.wrapped=false; }
    if (width===2&&b.col+1>=columns) { if(!wrap)return; b.col=0;newline(b); }
    const line=b.grid[b.row], end=b.col+width;
    if (insert) { line.splice(b.col,0,...Array.from({length:width},blank));line.length=columns; }
    erase(line,b.col,end);
    line[b.col]={text:char,style};
    if(width===2)line[b.col+1]={text:'',style};
    b.col=Math.min(end,columns-1);
    b.wrapped=end===columns;
  }
  function remember(b) { b.saved={row:b.row,col:b.col,style,graphics}; }
  function restore(b) {
    if(!b.saved)return;
    move(b,b.saved.row,b.saved.col);
    ({style,graphics}=b.saved);
  }
  function sgr(values) {
    let next={...style};
    for(let i=0;i<values.length;i++){
      const value=values[i];
      if(value===0)next={...blankStyle};
      else if(value===1||value===22)next.bold=value===1;
      else if(value===4||value===24)next.underline=value===4;
      else if(value===7||value===27)next.reverse=value===7;
      else if(value===39)next.fg=-1;
      else if(value===49)next.bg=-1;
      else if(value>=30&&value<=37)next.fg=value-30;
      else if(value>=40&&value<=47)next.bg=value-40;
      else if(value>=90&&value<=97)next.fg=value-82;
      else if(value>=100&&value<=107)next.bg=value-92;
      else if(value===38||value===48){
        const key=value===38?'fg':'bg', type=values[i+1];
        if(type===5&&i+2<values.length){next[key]=clamp(values[i+2],255);i+=2;}
        else if(type===2&&i+4<values.length){
          next[key]=256+clamp(values[i+2],255)*65536+clamp(values[i+3],255)*256+clamp(values[i+4],255);i+=4;
        }
      }
    }
    style=next;
  }
  function mode(values,on,dec) {
    if(!dec){if(values.includes(4))insert=on;return;}
    for(const value of values){
      const b=current();
      if(value===1)applicationCursor=on;
      else if(value===6){origin=on;move(b,on?b.top:0,0);}
      else if(value===7)wrap=on;
      else if(value===25)cursorVisible=on;
      else if([9,1000,1002,1003].includes(value)){if(on||mouseMode===value)mouseMode=on?value:0;}
      else if([1005,1006].includes(value)){if(on||mouseEncoding===value)mouseEncoding=on?value:0;}
      else if(value===2004)bracketedPaste=on;
      else if(value===1048){if(on)remember(b);else restore(b);}
      else if(value===47||value===1047||value===1049){
        if(on&&!alternate){if(value===1049)remember(normal);alternate=buffer();}
        else if(!on&&alternate){alternate=null;if(value===1049)restore(normal);}
      }
    }
  }
  function csi(code,raw){
    const dec=raw.startsWith('?'), content=dec?raw.slice(1):raw;
    if (!/^[\d;]*$/.test(content)) return;
    const values=content.split(';').map(Number), value=values[0], n=Math.min(value||1,Math.max(columns,height));
    const b=current(), line=b.grid[b.row], min=origin?b.top:0, max=origin?b.bottom:height-1;
    const vrow=delta=>Math.max(min,Math.min(max,b.row+delta));
    switch(code){
      case 'A':move(b,vrow(-n),b.col);break;
      case 'B':case 'e':move(b,vrow(n),b.col);break;
      case 'C':case 'a':move(b,b.row,b.col+n);break;
      case 'D':move(b,b.row,b.col-n);break;
      case 'E':move(b,vrow(n),0);break;
      case 'F':move(b,vrow(-n),0);break;
      case 'G':case '`':move(b,b.row,n-1);break;
      case 'd':move(b,Math.min(max,min+n-1),b.col);break;
      case 'H':case 'f':move(b,Math.min(max,min+n-1),(values[1]||1)-1);break;
      case 'J':
        if(value===3&&b===normal)clearHistory();
        if(value===0)erase(line,b.col,columns);
        if(value===1)erase(line,0,b.col+1);
        for(let row=0;row<height;row++)if(value===2||value===0&&row>b.row||value===1&&row<b.row)b.grid[row]=blankLine();
        break;
      case 'K':
        if(value<=2)erase(line,value===0?b.col:0,value===1?b.col+1:columns);
        break;
      case 'X':erase(line,b.col,Math.min(columns,b.col+n));break;
      case '@':line.splice(b.col,0,...Array.from({length:n},blank));line.length=columns;break;
      case 'P':line.splice(b.col,n);while(line.length<columns)line.push(blank());break;
      case 'L':case 'M':if(b.row>=b.top&&b.row<=b.bottom)scroll(b,b.row,b.bottom,code==='L'?-n:n);break;
      case 'S':case 'T':scroll(b,b.top,b.bottom,code==='S'?n:-n,true);break;
      case 'm':sgr(values);break;
      case 'r':{
        const top=n-1, bottom=Math.min(height,values[1]||height)-1;
        if(top<bottom){b.top=top;b.bottom=bottom;move(b,origin?top:0,0);}
        break;
      }
      case 's':remember(b);break;
      case 'u':restore(b);break;
      case 'h':case 'l':mode(values,code==='h',dec);break;
      case 'n':
        if(!dec&&value===5)reply('\x1b[0n');
        if(!dec&&value===6)reply(`\x1b[${b.row-min+1};${b.col+1}R`);
        break;
      case 'c':if(!dec&&!value)reply('\x1b[?1;2c');break;
    }
  }
  function write(text) {
    for(const char of text){
      const b=current();
      if(parse==='string'){if(char==='\x07'||char==='\x9c')parse='';else if(char==='\x1b')parse='terminator';continue;}
      if(parse==='terminator'){parse=char==='\\'?'':'string';continue;}
      if(char==='\x1b'){parse='escape';continue;}
      if(parse==='CSI'){
        if(char>='@'&&char<='~'){if(params.length<=64)csi(char,params);parse='';}
        else if(char==='\x18'||char==='\x1a')parse='';
        else if(params.length<=64)params+=char;
        continue;
      }
      if(parse==='charset'){if(charset==='(')graphics=char==='0';parse='';continue;}
      if(parse==='escape'){
        parse='';
        if(char==='['){parse='CSI';params='';}
        else if(']P_^X'.includes(char))parse='string';
        else if('()*+#'.includes(char)){charset=char;parse='charset';}
        else if(char==='7')remember(b);
        else if(char==='8')restore(b);
        else if(char==='D')newline(b);
        else if(char==='E'){b.col=0;newline(b);}
        else if(char==='M'){if(b.row===b.top)scroll(b,b.top,b.bottom,-1);else move(b,b.row-1,b.col);}
        else if(char==='c'){style=blankStyle;normal=buffer();alternate=null;clearHistory();cursorVisible=wrap=true;applicationCursor=bracketedPaste=origin=insert=graphics=false;mouseMode=mouseEncoding=0;}
        continue;
      }
      if(char==='\x9b'){parse='CSI';params='';}
      else if('\x90\x98\x9d\x9e\x9f'.includes(char))parse='string';
      else if(char==='\r')move(b,b.row,0);
      else if(char==='\n'||char==='\v'||char==='\f')newline(b);
      else if(char==='\b')move(b,b.row,b.col-1);
      else if(char==='\t')move(b,b.row,(Math.floor(b.col/8)+1)*8);
      else if(char>=' '&&!/[\x7f-\x9f]/.test(char))print(char);
    }
  }
  function resize(cols,rows){
    if(cols===columns&&rows===height)return;
    const oldHeight=height;
    columns=cols;height=rows;
    for(const b of alternate?[normal,alternate]:[normal]){
      if(b.row>=height){
        const shift=b.row-height+1, displaced=b.grid.splice(0,shift);
        if(b===normal)for(const line of displaced)save(line);
        b.row-=shift;
      }
      b.grid.length=Math.min(b.grid.length,height);
      for(const line of b.grid){line.length=Math.min(line.length,columns);while(line.length<columns)line.push(blank());}
      while(b.grid.length<height)b.grid.push(blankLine());
      const fullHeight=b.top===0&&b.bottom===oldHeight-1;
      b.bottom=fullHeight?height-1:Math.min(b.bottom,height-1);
      if(b.top>=b.bottom){b.top=0;b.bottom=height-1;}
      move(b,b.row,b.col);
    }
  }
  function snapshot(){
    const b=current();
    return { columns,height,lines:b.grid.map(styledRuns),alternate:!!alternate,applicationCursor,bracketedPaste,mouseMode,mouseEncoding,
      history:alternate?null:{first:firstSaved,next:nextSaved},cursor:cursorVisible?{row:b.row,column:b.col}:null };
  }
  return {write,resize,snapshot,history,find,archive,copyText};
}
