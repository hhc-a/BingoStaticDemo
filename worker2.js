// Cloudflare Bingo：Worker 驗證請求並路由至 Durable Object 房間；房間依狀態回傳或 WebSocket 廣播；D1 同步保存開號紀錄。
// 需在 wrangler.toml 或 Dashboard 綁定 BINGO_ROOM（Durable Object）與 DB（D1）。
const PAGE = String.raw`<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cloudflare Bingo</title>
<style>
body{font:16px/1.6 system-ui,"Microsoft JhengHei",sans-serif;background:#f5ecdf;color:#203936;margin:0}.wrap{max-width:760px;margin:auto;padding:20px}.box{background:#fff9ef;border:1px solid #d9cbb7;border-radius:12px;padding:16px;margin:14px 0}button{background:#28746b;color:white;border:0;border-radius:7px;padding:10px 15px;font:inherit;cursor:pointer}.alt{background:#ddd0bb;color:#203936}.row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.latest{font-size:30px;color:#a5452d;font-weight:bold}.balls{display:flex;gap:6px;flex-wrap:wrap}.ball{background:#28746b;color:white;border-radius:50%;width:36px;height:36px;display:grid;place-items:center}.board{display:grid;grid-template-columns:repeat(5,minmax(45px,62px));gap:6px;justify-content:center}.cell{aspect-ratio:1;background:#eee2cf;border-radius:7px;display:grid;place-items:center;font-size:19px;font-weight:bold}.marked{background:#28746b;color:white}.free{background:#e6bd74;color:#203936}.muted{color:#586760;font-size:14px}pre{white-space:pre-wrap;background:#203936;color:#fff4e4;padding:12px;border-radius:7px}
</style><main class="wrap"><section class="box"><h1>Cloudflare Bingo</h1><p>按抽號時，瀏覽器透過 WebSocket 通知 Worker 與房間；房間更新狀態並廣播，A 抽號時 B 會即時跟著更新。</p><div class="row"><button id="draw">抽一個號碼</button><button class="alt" id="reset">清除本局</button><span>最新號碼</span><b class="latest" id="latest">—</b></div><p id="status">載入中…</p><h3>已抽號碼</h3><div class="balls" id="balls"></div><h3 style="text-align:center">你的盤面</h3><div class="board" id="board"></div><p class="muted">開號紀錄同步寫入 D1 並由房間即時廣播。盤面留在這台瀏覽器；重新整理後會沿用。</p></section><section class="box"><h2>這個專案的三個部分</h2><p><b>頁面：</b>顯示按鈕、號碼和盤面，並接收即時廣播。<br><b>Worker：</b>驗證請求、路由至房間，並處理連線與操作。<br><b>房間 + D1：</b>房間維護即時狀態與廣播，D1 保存開號紀錄。</p><details><summary>看最近一次 API / 事件回應</summary><pre id="debug">尚未呼叫</pre></details></section></main>
<script>
const $=id=>document.getElementById(id);let board=[],called=[],ws=null;
function newBoard(){const b=[];for(let r=0;r<5;r++){const row=[];for(let c=0;c<5;c++){const start=c*15+1;let n;do{n=start+Math.floor(Math.random()*15)}while(b.some(oldRow=>oldRow[c]?.number===n));row.push({number:n})}b.push(row)}b[2][2]={number:"FREE",free:true};return b}
function isValidBoard(saved){if(!Array.isArray(saved)||saved.length!==5||saved.some(row=>!Array.isArray(row)||row.length!==5))return false;for(let c=0;c<5;c++){const values=saved.map(row=>row[c]?.number);const regular=values.filter(Number.isInteger);if(new Set(regular).size!==regular.length)return false;for(let r=0;r<5;r++){if(r===2&&c===2){if(saved[r][c]?.number!=="FREE"||!saved[r][c]?.free)return false}else if(!Number.isInteger(saved[r][c]?.number)||saved[r][c].number<c*15+1||saved[r][c].number>c*15+15)return false}}return true}
function getBoard(){try{const saved=JSON.parse(localStorage.getItem("cloud-bingo-board"));if(isValidBoard(saved))return saved}catch{}const b=newBoard();localStorage.setItem("cloud-bingo-board",JSON.stringify(b));return b}
function render(){for(const cell of board.flat())cell.marked=cell.free||called.includes(cell.number);$("balls").replaceChildren(...called.map(n=>{const e=document.createElement("span");e.className="ball";e.textContent=n;return e}));$("board").replaceChildren(...board.flat().map(c=>{const e=document.createElement("div");e.className="cell"+(c.marked?" marked":"")+(c.free?" free":"");e.textContent=c.number;return e}));$("latest").textContent=called.at(-1)??"—"}
function connectWS(){
  const proto=location.protocol==="https:"?"wss:":"ws:";
  ws=new WebSocket(proto+"//"+location.host+"/ws?room=DEFAULT");
  ws.onopen=()=>{$("status").textContent="已連線到房間，等待即時更新。"};
  ws.onmessage=ev=>{
    const data=JSON.parse(ev.data);
    $("debug").textContent=JSON.stringify(data,null,2);
    if(data.type==="state"){
      called=data.called||[];
      render();
      $("status").textContent="已同步最新開號紀錄。";
    }else if(data.type==="drawn"){
      called=data.called||[];
      render();
      $("status").textContent="即時抽出 "+data.number+"。";
    }else if(data.type==="reset"){
      called=[];
      render();
      $("status").textContent="開號紀錄已清除。";
    }else if(data.type==="error"){
      $("status").textContent=data.message||"操作失敗";
    }
  };
  ws.onclose=()=>{
    $("status").textContent="連線中斷，2 秒後自動重連…";
    setTimeout(connectWS,2000);
  };
}
$("draw").onclick=()=>{
  if(!ws||ws.readyState!==WebSocket.OPEN){$("status").textContent="尚未建立即時連線";return}
  ws.send(JSON.stringify({action:"draw"}));
};
$("reset").onclick=()=>{
  if(!confirm("清除所有人共用的開號紀錄？"))return;
  if(!ws||ws.readyState!==WebSocket.OPEN){$("status").textContent="尚未建立即時連線";return}
  ws.send(JSON.stringify({action:"reset"}));
};
board=getBoard();render();connectWS();
</script></html>`;

export class BingoRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sockets = new Set();
    this.called = [];
    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get("called");
      if (Array.isArray(saved)) {
        this.called = saved;
      } else if (this.env.DB) {
        try {
          const res = await this.env.DB.prepare("SELECT number FROM called_numbers ORDER BY id").all();
          this.called = res.results.map(r => r.number);
          await this.ctx.storage.put("called", this.called);
        } catch {}
      }
    });
  }

  broadcast(payload) {
    const msg = JSON.stringify(payload);
    for (const sock of [...this.sockets]) {
      try {
        sock.send(msg);
      } catch {
        this.sockets.delete(sock);
      }
    }
  }

  async handleAction(sock, action) {
    if (action === "draw") {
      const used = new Set(this.called);
      const remaining = Array.from({ length: 75 }, (_, i) => i + 1).filter(n => !used.has(n));
      if (!remaining.length) {
        sock.send(JSON.stringify({ type: "error", message: "75 個號碼已抽完" }));
        return;
      }
      const number = remaining[Math.floor(Math.random() * remaining.length)];
      this.called = [...this.called, number];
      await this.ctx.storage.put("called", this.called);
      if (this.env.DB) {
        try {
          await this.env.DB.prepare("INSERT INTO called_numbers (number) VALUES (?)").bind(number).run();
        } catch {}
      }
      this.broadcast({ type: "drawn", number, called: this.called });
      return;
    }

    if (action === "reset") {
      this.called = [];
      await this.ctx.storage.put("called", this.called);
      if (this.env.DB) {
        try {
          await this.env.DB.prepare("DELETE FROM called_numbers").run();
        } catch {}
      }
      this.broadcast({ type: "reset", called: [] });
      return;
    }

    sock.send(JSON.stringify({ type: "error", message: "不支援的操作" }));
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/board" && request.method === "GET") {
      return Response.json({ called: this.called });
    }
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    this.sockets.add(server);

    server.send(JSON.stringify({ type: "state", called: this.called }));

    server.addEventListener("message", async event => {
      try {
        const data = JSON.parse(event.data);
        await this.handleAction(server, data?.action);
      } catch {
        server.send(JSON.stringify({ type: "error", message: "無效的請求格式" }));
      }
    });

    const removeSocket = () => this.sockets.delete(server);
    server.addEventListener("close", removeSocket);
    server.addEventListener("error", removeSocket);

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/" && request.method === "GET") {
      return new Response(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }

    if (url.pathname === "/ws" || url.pathname === "/api/board") {
      if (!env.BINGO_ROOM) {
        return Response.json(
          { error: "尚未綁定 Durable Object BINGO_ROOM，請檢查設定。" },
          { status: 500 }
        );
      }
      const room = (url.searchParams.get("room") || "DEFAULT").trim().toUpperCase();
      if (!/^[A-Z0-9_-]{1,20}$/.test(room)) {
        return Response.json({ error: "房間參數無效" }, { status: 400 });
      }
      const id = env.BINGO_ROOM.idFromName(room);
      const stub = env.BINGO_ROOM.get(id);
      return stub.fetch(request);
    }

    return Response.json({ error: "找不到這個網址" }, { status: 404 });
  }
};
