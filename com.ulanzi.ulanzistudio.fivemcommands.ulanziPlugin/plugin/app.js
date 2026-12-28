import net from "node:net";
import UlanziApi from "./ulanzi-api/index.js";

const PLUGIN_UUID = "com.ulanzi.ulanzistudio.fivemcommands";
const DEFAULTS = {
  host: "127.0.0.1", port: 29200, stages: 1,
  commands: Array.from({length:5}, () => ({press:"", release:""})),
  currentStage: 0, title: "", enableResponses: false, responseTimeout: 1500
};

const $UD = new UlanziApi();
const actions = new Map();
const connections = new Map();

function cfgOf(message) {
  const p = message?.param ?? message?.settings ?? {};
  return {...DEFAULTS, ...p,
    commands: Array.isArray(p.commands) ? p.commands : DEFAULTS.commands,
    stages: Math.max(1, Math.min(5, Number(p.stages || 1))),
    currentStage: Math.max(0, Math.min(4, Number(p.currentStage || 0)))
  };
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function parseSequence(input) {
  const tokens = [];
  let buffer = "";
  const flush = () => { if (buffer.trim()) tokens.push({type:"cmd", value:buffer.trim()}); buffer=""; };
  const parts = String(input || "").split(/(;{2,}|;\s*\{\d+ms\}\s*;?|\{\d+ms\})/i);
  for (const part of parts) {
    if (!part) continue;
    const delay = part.match(/^\s*(?:;{2,}|;?\s*\{(\d+)ms\}\s*;?)\s*$/i);
    if (delay) {
      flush();
      const ms = delay[1] ? Number(delay[1]) : 500;
      tokens.push({type:"delay", ms:Math.min(30000, Math.max(0, ms))});
    } else {
      buffer += (buffer ? "" : "") + part;
    }
  }
  flush();
  return tokens;
}

function makeFrame(command) {
  const bytes = Buffer.from(command.replace(/^\/+/, "") + "\n", "utf8");
  const frame = Buffer.alloc(12 + bytes.length + 1);
  frame.write("CMND", 0, "ascii");
  frame.writeUInt16BE(0x00D3, 4);
  frame.writeUInt32BE(bytes.length + 1, 6);
  frame.writeUInt16BE(0, 10);
  bytes.copy(frame, 12);
  frame[frame.length - 1] = 0;
  return frame;
}

class FxConnection {
  constructor(host, port) { this.host=host; this.port=port; this.socket=null; this.connecting=null; }
  async connect() {
    if (this.socket && !this.socket.destroyed) return;
    if (this.connecting) return this.connecting;
    this.connecting = new Promise((resolve,reject) => {
      const s = net.createConnection({host:this.host,port:this.port});
      const timeout = setTimeout(() => s.destroy(new Error("接続タイムアウト")), 2500);
      s.setNoDelay(true); s.setKeepAlive(true,10000);
      s.once("connect", () => { clearTimeout(timeout); this.socket=s; resolve(); });
      s.once("error", e => { clearTimeout(timeout); reject(e); });
      s.on("close", () => { if (this.socket===s) this.socket=null; });
    }).finally(() => { this.connecting=null; });
    return this.connecting;
  }
  async send(command) {
    await this.connect();
    return new Promise((resolve,reject) => {
      const socket=this.socket;
      if (!socket || socket.destroyed) return reject(new Error("FiveM接続が切断されました"));
      socket.write(makeFrame(command), err => err ? reject(err) : resolve(true));
    });
  }
  close() { if (this.socket) this.socket.destroy(); this.socket=null; }
}
function getConnection(cfg) {
  const key = `${cfg.host || "127.0.0.1"}:${Number(cfg.port || 29200)}`;
  if (!connections.has(key)) connections.set(key, new FxConnection(cfg.host || "127.0.0.1", Number(cfg.port || 29200)));
  return connections.get(key);
}
async function runSequence(cfg, raw, context) {
  const seq=parseSequence(raw);
  if (!seq.length) return;
  const conn=getConnection(cfg);
  for (const token of seq) {
    if (token.type==="delay") await sleep(token.ms);
    else await conn.send(token.value);
  }
}
function updateButton(context, cfg) {
  const stage=Math.max(0,Math.min(4,cfg.currentStage));
  $UD.setStateIcon(context, stage, cfg.title || `STAGE ${stage+1}`);
}
function persist(context,cfg) {
  $UD.setSettings({...cfg},context);
  updateButton(context,cfg);
}
function reportError(context,error) {
  $UD.logMessage(`FXCommands: ${error?.stack || error}`,"error");
  $UD.showAlert(context);
}

$UD.onConnected(() => $UD.logMessage("FiveM Commands connected to Ulanzi Studio","info"));
$UD.onAdd(message => {
  const cfg=cfgOf(message);
  actions.set(message.context,cfg);
  updateButton(message.context,cfg);
  $UD.sendParamFromPlugin(cfg,message.context);
  // Warm connection without blocking action initialization.
  getConnection(cfg).connect().catch(e => $UD.logMessage(`FiveM pre-connect: ${e.message}`,"warn"));
});
$UD.onParamFromApp(message => {
  if (!message?.context) return;
  const cfg={...(actions.get(message.context)||DEFAULTS),...cfgOf(message)};
  actions.set(message.context,cfg);
  updateButton(message.context,cfg);
});
$UD.onParamFromPlugin(message => {
  if (!message?.context) return;
  const cfg={...(actions.get(message.context)||DEFAULTS),...cfgOf(message)};
  actions.set(message.context,cfg);
  updateButton(message.context,cfg);
});
$UD.onDidReceiveSettings(message => {
  if (!message?.context) return;
  const cfg={...(actions.get(message.context)||DEFAULTS),...(message.settings||{})};
  actions.set(message.context,cfg);
  updateButton(message.context,cfg);
});
$UD.onRun(async message => {
  const context=message.context;
  const cfg=actions.get(context)||cfgOf(message);
  const stage=Math.min(cfg.stages-1,cfg.currentStage);
  const command=cfg.commands?.[stage]?.press || "";
  if (!command.trim()) return;
  try { await runSequence(cfg,command,context); }
  catch(e) { reportError(context,e); }
});
$UD.onKeyUp(async message => {
  const context=message.context;
  const cfg=actions.get(context)||cfgOf(message);
  const stage=Math.min(cfg.stages-1,cfg.currentStage);
  const release=cfg.commands?.[stage]?.release || "";
  try {
    if (release.trim()) await runSequence(cfg,release,context);
    if (cfg.stages>1) {
      cfg.currentStage=(stage+1)%cfg.stages;
      actions.set(context,cfg);
      persist(context,cfg);
    }
  } catch(e) { reportError(context,e); }
});
$UD.onClear(message => {
  for (const item of (message.param||[])) actions.delete(item.context);
});
$UD.onClose(() => {
  for (const c of connections.values()) c.close();
  connections.clear();
});
$UD.connect(PLUGIN_UUID);
