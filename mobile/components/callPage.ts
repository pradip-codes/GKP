/** Page run inside the call WebView. WebRTC lives here; signalling stays in CallManager. */
export const CALL_PAGE = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;height:100%;background:#0b1220;overflow:hidden}
#remote{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
#local{position:absolute;right:14px;top:70px;width:100px;height:142px;object-fit:cover;border-radius:12px;background:#1e293b;transform:scaleX(-1)}
.voice video{opacity:0}.off #local{opacity:0}</style></head><body class="voice">
<video id="remote" autoplay playsinline></video><video id="local" autoplay playsinline muted></video>
<script>
(function(){
  var pc=null,stream=null,queue=[],remoteSet=false,dropTimer=null;
  function post(o){window.ReactNativeWebView.postMessage(JSON.stringify(o));}
  function fail(e){post({t:'error',name:(e&&e.name)||'',message:(e&&e.message)||String(e)});}
  function desc(d){return typeof d==='string'?JSON.parse(d):d;}
  async function setup(m){
    document.body.className=m.video?'':'voice';
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:m.video?{facingMode:'user'}:false});
    document.getElementById('local').srcObject=stream;
    pc=new RTCPeerConnection({iceServers:m.ice});
    stream.getTracks().forEach(function(t){pc.addTrack(t,stream);});
    pc.ontrack=function(e){var r=document.getElementById('remote');if(e.streams[0]&&r.srcObject!==e.streams[0]){r.srcObject=e.streams[0];}r.play().catch(function(){});};
    pc.onicecandidate=function(e){if(e.candidate)post({t:'ice',candidate:e.candidate.toJSON()});};
    pc.onconnectionstatechange=function(){
      var s=pc.connectionState;clearTimeout(dropTimer);
      if(s==='connected')post({t:'connected'});
      else if(s==='failed')post({t:'lost'});
      else if(s==='disconnected')dropTimer=setTimeout(function(){post({t:'lost'});},10000);
    };
  }
  async function setRemote(d){
    await pc.setRemoteDescription(new RTCSessionDescription(desc(d)));remoteSet=true;
    var q=queue;queue=[];
    for(var i=0;i<q.length;i++){try{await pc.addIceCandidate(q[i]);}catch(e){}}
  }
  window.fromApp=async function(m){
    try{
      if(m.t==='call'){await setup(m);var o=await pc.createOffer();await pc.setLocalDescription(o);post({t:'offer',sdp:{type:o.type,sdp:o.sdp}});}
      else if(m.t==='accept'){await setup(m);await setRemote(m.sdp);var a=await pc.createAnswer();await pc.setLocalDescription(a);post({t:'answer',sdp:{type:a.type,sdp:a.sdp}});}
      else if(m.t==='answer'){if(!remoteSet)await setRemote(m.sdp);}
      else if(m.t==='ice'){if(pc&&remoteSet){try{await pc.addIceCandidate(m.candidate);}catch(e){}}else queue.push(m.candidate);}
      else if(m.t==='mic'&&stream){stream.getAudioTracks().forEach(function(t){t.enabled=m.on;});}
      else if(m.t==='camera'&&stream){stream.getVideoTracks().forEach(function(t){t.enabled=m.on;});document.body.classList.toggle('off',!m.on);}
    }catch(e){fail(e);}
  };
  if(!window.RTCPeerConnection||!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){fail({name:'Unsupported',message:'Calls are not supported by this phone. Update Android System WebView and try again.'});}
  else post({t:'ready'});
})();
</script></body></html>`;
