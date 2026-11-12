// Record a bounded utterance, decode locally and send only mono 16 kHz PCM to local Whisper.
window.HeliosAudio = function (bridge) {
  let current;
  const cleanup = session => { clearTimeout(session.timer); session.stream?.getTracks().forEach(t => t.stop()); };
  async function wav(blob) {
    const context = new AudioContext(); let decoded;
    try { decoded = await context.decodeAudioData(await blob.arrayBuffer()); } finally { await context.close(); }
    const length = Math.min(Math.ceil(decoded.duration * 16000), 30*16000);
    const offline = new OfflineAudioContext(1,length,16000), source = offline.createBufferSource();source.buffer=decoded;source.connect(offline.destination);source.start();
    const samples=(await offline.startRendering()).getChannelData(0), bytes=new Uint8Array(44+samples.length*2), view=new DataView(bytes.buffer);
    const tag=(s,n)=>{for(let i=0;i<s.length;i++)bytes[n+i]=s.charCodeAt(i);};
    tag('RIFF',0);view.setUint32(4,bytes.length-8,true);tag('WAVE',8);tag('fmt ',12);view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);tag('data',36);view.setUint32(40,bytes.length-44,true);
    for(let i=0;i<samples.length;i++)view.setInt16(44+i*2,Math.max(-1,Math.min(1,samples[i]))*32767,true);
    return bytes;
  }
  return {
    async start(done, failed, stopped) {
      if(current)return;
      const session={cancelled:false,done,stopped(){if(!session.reportedStop){session.reportedStop=true;stopped();}}};current=session;
      const live=()=>current===session&&!session.cancelled;
      const fail=e=>{cleanup(session);if(live()){current=null;session.stopped();failed(e);}};
      try {
        session.stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        if(!live()){cleanup(session);return;}
        const chunks=[],recorder=new MediaRecorder(session.stream);session.recorder=recorder;
        recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        recorder.onerror=()=>fail(Error('Microphone recording failed'));
        recorder.onstop=async()=>{
          cleanup(session);if(!live())return;session.stopped();
          try {
            const audio=await wav(new Blob(chunks,{type:recorder.mimeType}));if(!live())return;
            const text=await bridge.transcribe(audio);if(!live())return;
            current=null;done(text);
          }catch(e){fail(e);}
        };
        recorder.start();session.timer=setTimeout(()=>this.stop(),30000);
      }catch(e){fail(e);}
    },
    stop() {
      const session=current;if(!session)return;
      if(!session.recorder){this.cancel();session.stopped();session.done('');}
      else if(session.recorder.state==='recording')session.recorder.stop();
    },
    cancel() {const session=current;if(!session)return;session.cancelled=true;current=null;if(session.recorder?.state==='recording')session.recorder.stop();cleanup(session);}
  };
};
