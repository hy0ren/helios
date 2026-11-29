import { openAsBlob } from 'node:fs';

const zero='0'.repeat(40);
const oid=/^[a-f0-9]{40}$/;
export const pushPackLimit=256*1024*1024;
export const pushRepository=(value:unknown):value is string=>typeof value==='string'&&
  /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/.test(value)&&!/\/\.{1,2}$/.test(value);

function packet(value:string) {
  return (Buffer.byteLength(value,'utf8')+4).toString(16).padStart(4,'0')+value;
}

async function readPackets(response:Response,limit:number) {
  const reader=response.body?.getReader();
  if(!reader)throw Error('GitHub returned an empty response');
  const chunks:Buffer[]=[];
  let size=0;
  try{
    for(;;){
      const part=await reader.read();
      if(part.done)break;
      size+=part.value.length;
      if(size>limit)throw Error('GitHub returned too much Git data');
      chunks.push(Buffer.from(part.value));
    }
  }finally{await reader.cancel().catch(()=>{});}
  const bytes=Buffer.concat(chunks,size), lines:(string|null)[]=[];
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  for(let i=0;i<size;){
    const prefix=bytes.toString('latin1',i,i+4);
    if(!/^[a-f0-9]{4}$/.test(prefix))throw Error('GitHub returned invalid Git data');
    const length=parseInt(prefix,16);
    if(length===0){lines.push(null);i+=4;continue;}
    if(length<4||i+length>size)throw Error('GitHub returned incomplete Git data');
    lines.push(decoder.decode(bytes.subarray(i+4,i+length)).replace(/\n$/,''));
    i+=length;
  }
  return lines;
}

export function createGithubPush({token,fetch:request=fetch}:{token:()=>Promise<string|null>;fetch?:typeof fetch}) {
  return async (repository:string)=>{
    if(!pushRepository(repository))throw Error('Choose a configured GitHub repository');
    const key=await token();
    if(!key)throw Error('Set GITHUB_PUSH in the Helios .env to push a branch');
    const origin='https://github.com/'+repository+'.git';
    const headers={authorization:'Basic '+Buffer.from('x-access-token:'+key).toString('base64'),'user-agent':'git/2.50.1 Helios'};
    let discovery;
    try{
      discovery=await request(origin+'/info/refs?service=git-receive-pack',{headers,redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(12_000)});
    }catch{throw Error('Could not reach GitHub to check the destination branch');}
    if(!discovery.ok||!discovery.headers.get('content-type')?.startsWith('application/x-git-receive-pack-advertisement')){
      void discovery.body?.cancel().catch(()=>{});
      throw Error('GitHub did not allow a push to this repository. Check the GITHUB_PUSH token’s repository and Contents access.');
    }
    const [service,separator,first,...remaining]=await readPackets(discovery,4*1024*1024);
    if(service!=='# service=git-receive-pack'||separator!==null||typeof first!=='string'||remaining.pop()!==null){
      throw Error('GitHub returned an unexpected push advertisement');
    }
    const [initial,features]=first.split('\0');
    if(!features?.split(' ').includes('report-status'))throw Error('GitHub did not offer Git push status reporting');
    const branches=new Map<string,string>();
    for(const line of [initial,...remaining]){
      if(typeof line!=='string')throw Error('GitHub returned an incomplete push advertisement');
      const [hash,ref]=line.split(' ');
      if(!oid.test(hash)||!ref||hash===zero&&ref!=='capabilities^{}')throw Error('GitHub returned an invalid Git reference');
      if(!ref.startsWith('refs/heads/'))continue;
      const branch=ref.slice(11);
      if(branches.has(branch))throw Error('GitHub advertised the same branch twice');
      branches.set(branch,hash);
    }
    return {branches,async send(branch:string,previous:string|null,head:string,path:string){
      if(!branch||/[\0-\x20\x7f]/.test(branch)||Buffer.byteLength(branch)>1000||!oid.test(head)||head===zero||
        previous!==null&&!oid.test(previous)||(branches.get(branch)??null)!==previous||head===previous)throw Error('The push preview is invalid');
      const ref='refs/heads/'+branch, pack=await openAsBlob(path);
      if(pack.size>pushPackLimit)throw Error('This push exceeds Helios’s 256 MiB limit');
      const payload=new Blob([packet((previous??zero)+' '+head+' '+ref+'\0report-status\n'),'0000',pack]);
      const uncertain='GitHub may have received this push. Refresh the branch before trying again.';
      let response,report;
      try{
        response=await request(origin+'/git-receive-pack',{method:'POST',redirect:'error',body:payload,cache:'no-store',
          headers:{...headers,'content-type':'application/x-git-receive-pack-request',accept:'application/x-git-receive-pack-result'},
          signal:AbortSignal.timeout(120_000)});
        if(!response.ok||!response.headers.get('content-type')?.startsWith('application/x-git-receive-pack-result')){
          void response.body?.cancel().catch(()=>{});
          throw Error(uncertain);
        }
        report=await readPackets(response,128*1024);
      }catch{throw Error(uncertain);}
      if(report.length===3&&report[0]==='unpack ok'&&report[1]==='ok '+ref&&report[2]===null)return;
      if(report.some(line=>line?.startsWith('ng '+ref+' ')))throw Error('GitHub rejected this branch update. Refresh the branch or check its protection rules.');
      throw Error(uncertain);
    }};
  };
}
