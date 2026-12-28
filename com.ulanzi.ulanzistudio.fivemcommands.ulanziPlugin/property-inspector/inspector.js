// Property Inspector bridge: Ulanzi Studio injects its SDK bridge into this page.
// The page uses the standard parameter message contract and keeps the UI usable
// when opened in a browser for layout testing.
const ACTION_UUID = "com.ulanzi.ulanzistudio.fivemcommands.run";
const $ = id => document.getElementById(id);
const defaults = {host:"127.0.0.1",port:29200,stages:1,commands:Array.from({length:5},()=>({press:"",release:""})),currentStage:0,title:""};
let context = new URLSearchParams(location.search).get("context") || "";
let current = {...defaults};

function render() {
  $("host").value=current.host || "127.0.0.1";
  $("port").value=current.port || 29200;
  $("stages").value=String(current.stages || 1);
  $("title").value=current.title || "";
  $("commands").innerHTML="";
  for(let i=0;i<Number(current.stages||1);i++){
    const c=current.commands?.[i]||{};
    const fs=document.createElement("fieldset");
    fs.className="stage";
    fs.innerHTML=`<legend>Stage ${i+1}</legend>
      <label>押下時コマンド</label><input data-stage="${i}" data-kind="press">
      <label>リリース時コマンド</label><input data-stage="${i}" data-kind="release">`;
    fs.querySelector('[data-kind="press"]').value=c.press||"";
    fs.querySelector('[data-kind="release"]').value=c.release||"";
    $("commands").appendChild(fs);
  }
}
function read() {
  const commands=Array.from({length:5},(_,i)=>({
    press:document.querySelector(`[data-stage="${i}"][data-kind="press"]`)?.value||"",
    release:document.querySelector(`[data-stage="${i}"][data-kind="release"]`)?.value||""
  }));
  return {...current,host:$("host").value.trim()||"127.0.0.1",
    port:Math.max(1,Math.min(65535,Number($("port").value)||29200)),
    stages:Number($("stages").value),commands,title:$("title").value.trim()};
}
function send(settings) {
  if ($UD?.sendParamFromPlugin) $UD.sendParamFromPlugin(settings,context);
  else if ($UD?.setSettings) $UD.setSettings(settings,context);
  else {
    $("status").textContent="SDK bridge未接続。Ulanzi Studio上で開いてください。";
    return;
  }
  current=settings;
  $("status").textContent="保存しました";
}
function cfgOf(message) {
  const p = message?.param ?? message?.settings ?? {};
  return {...defaults, ...p,
    commands: Array.isArray(p.commands) ? p.commands : defaults.commands,
    stages: Math.max(1, Math.min(5, Number(p.stages || 1))),
    currentStage: Math.max(0, Math.min(4, Number(p.currentStage || 0)))
  };
}

$UD.onParamFromPlugin(message => {
  if (!message?.context) return;
  const cfg={...defaults,...cfgOf(message)};
  current = {...current,host:cfg.host,port:cfg.port,stages:cfg.stages,commands:cfg.commands,currentStage:cfg.currentStage,title:cfg.title};
  render();
});
$UD.onParamFromApp(message => {
  if (!message?.context) return;
  const cfg={...defaults,...cfgOf(message)};
  current = {...current,host:cfg.host,port:cfg.port,stages:cfg.stages,commands:cfg.commands,currentStage:cfg.currentStage,title:cfg.title};
  render();
});

$UD.connect(ACTION_UUID);

$("stages").addEventListener("change",()=>{current=read();current.stages=Number($("stages").value);render();});
$("save").addEventListener("click",()=>send(read()));
render();