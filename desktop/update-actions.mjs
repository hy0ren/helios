import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createUpdates } from './update.mjs';
import { brain, restartBrain } from './restart.mjs';

export function updateActions({app,dialog,ipcMain,isMainPage,ownSocket,socket}) {
  const updates=createUpdates(join(homedir(),'Applications'));
  const running=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).build;
  let busy=false, reviewed;
  ipcMain.handle('helios:release-info',async event=>{
    if(!isMainPage(event)) return null;
    if(!running) return {reason:'Use a packaged copy of Helios to install an update.'};
    try {
      const status=await updates.inspect();
      if(!isMainPage(event)) return null;
      reviewed=status;
      return {...status,running,canUpdate:!!status.candidate,canRollback:!!status.previous,
        reason:status.candidate?'':'Run npm run release:prepare in the checkout to build an update.'};
    } catch {
      return {running,reason:'Could not verify the installed app. Rebuild from a trusted checkout.'};
    }
  });
  ipcMain.handle('helios:release-action',async(event,action)=>{
    if(!isMainPage(event) || busy || !['install','rollback'].includes(action)) return {message:'Update unavailable.'};
    const next=action==='install'?reviewed?.candidate:reviewed?.previous;
    if(!running || !next) return {message:'Check for updates before installing.'};
    busy=true;
    const progress=message=>{if(isMainPage(event)) event.sender.send('helios:release-progress',message);};
    const check=async()=>{
      if(!ownSocket()) throw Error('Connect to the local brain before updating.');
      const result=await brain(socket,'GET','/api/update-readiness',undefined,{},10000,8192);
      if(result.status!==200 || !result.valid || result.json.ready!==true)
        throw Error('Finish active jobs, chats and project work before updating.');
    };
    try {
      await check();
      const label=action==='install'?'Update and restart':'Restore and restart';
      const response=await dialog.showMessageBox({type:'question',buttons:['Cancel',label],cancelId:0,defaultId:0,
        message:label+' Helios '+next.version+'?',detail:'Local build '+next.source.slice(0,12)+
          '. Helios will restart the brain and desktop. Save other work first. Invisible conversations cannot be restored.'});
      if(response.response!==1 || !isMainPage(event)) return {message:'Update cancelled.'};
      await check();
      progress('Verifying the application and the local build receipt…');
      let restarted=false;
      try {
        await updates.apply(action,async build=>{
          progress('Restarting the brain and checking the new build…');
          restarted=true;
          await restartBrain({socket,ownSocket});
          if(!ownSocket()) throw Error('Brain is offline.');
          const result=await brain(socket,'GET','/api/health',undefined,{},5000,65536);
          if(result.json.build?.source!==build.source) throw Error('The new brain did not start.');
        },next.source);
      } catch {
        if(restarted && ownSocket()) await restartBrain({socket,ownSocket}).catch(()=>{});
        return {message:'Update failed. Check the installed version and brain status before retrying.'};
      }
      progress('Verified. Reopening Helios…');
      app.relaunch();app.quit();
      return {message:'Restarting Helios…'};
    } catch(error) {return {message:error.message};}
    finally {busy=false;}
  });
}
