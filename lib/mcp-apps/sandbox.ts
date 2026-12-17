// The trusted relay and the app each get a distinct opaque origin. Both
// inherit the network policy, including the parent's frame navigation ban.
// HTML is delivered as data after the relay listener is installed.
export const denyFeatures =
  "camera 'none'; microphone 'none'; geolocation 'none'; " +
  "display-capture 'none'; clipboard-read 'none'; clipboard-write 'none'; payment 'none'; usb 'none'";
export const relay = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'">
<meta name="referrer" content="no-referrer">
<style>html,body,iframe{display:block;margin:0;width:100%;height:100%;border:0;overflow:hidden}</style>
<body><script>
(function(){
  var frame, loaded=false, count=0, start=Date.now();
  window.addEventListener("message",function(e){
    var m=e.data;
    if(!m||typeof m!=="object")return;
    if(e.source===parent){
      if(!frame && m.type==="load" && typeof m.html==="string"){
        frame=document.createElement("iframe");
        frame.title="MCP app view";frame.setAttribute("sandbox","allow-scripts");
        frame.referrerPolicy="no-referrer";
        frame.onload=function(){
          if(loaded){frame.remove();parent.postMessage({type:"blocked"},"*");return;}
          loaded=true;parent.postMessage({type:"loaded"},"*");
        };
        frame.srcdoc=m.html;
        document.body.appendChild(frame);
      }else if(frame && m.type==="host" && frame.contentWindow)frame.contentWindow.postMessage(m.data,"*");
    }else if(frame && e.source===frame.contentWindow && e.origin==="null"){
      var now=Date.now();
      if(now-start>1000){start=now;count=0;}
      if(++count>100)return;
      try{var s=JSON.stringify(m);if(s&&s.length<=65536)parent.postMessage({type:"app",data:JSON.parse(s)},"*");}catch(_){}
    }
  });
  parent.postMessage({type:"ready"},"*");
})();
</script>`;
