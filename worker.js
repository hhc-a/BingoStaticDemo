// Cloudflare Bingo：Worker 提供畫面與 API；D1 保存全體共用的開號紀錄。
// 後台需建立名為 DB 的 D1 binding，才能使用 env.DB。
const PAGE = String.raw`<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cloudflare Bingo</title>
<style>
body{font:16px/1.6 system-ui,"Microsoft JhengHei",sans-serif;background:#f5ecdf;color:#203936;margin:0}.wrap{max-width:760px;margin:auto;padding:20px}.box{background:#fff9ef;border:1px solid #d9cbb7;border-radius:12px;padding:16px;margin:14px 0}button{background:#28746b;color:white;border:0;border-radius:7px;padding:10px 15px;font:inherit;cursor:pointer}.alt{background:#ddd0bb;color:#203936}.row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.latest{font-size:30px;color:#a5452d;font-weight:bold}.balls{display:flex;gap:6px;flex-wrap:wrap}.ball{background:#28746b;color:white;border-radius:50%;width:36px;height:36px;display:grid;place-items:center}.board{display:grid;grid-template-columns:repeat(5,minmax(45px,62px));gap:6px;justify-content:center}.cell{aspect-ratio:1;background:#eee2cf;border-radius:7px;display:grid;place-items:center;font-size:19px;font-weight:bold}.marked{background:#28746b;color:white}.free{background:#e6bd74;color:#203936}.muted{color:#586760;font-size:14px}pre{white-space:pre-wrap;background:#203936;color:#fff4e4;padding:12px;border-radius:7px}
</style><main class="wrap"><section class="box"><h1>Cloudflare Bingo</h1><p>按抽號時，瀏覽器呼叫 Worker；Worker 寫入 D1；其他開啟此頁的人重新整理後會看到相同的開號紀錄。</p><div class="row"><button id="draw">抽一個號碼</button><button class="alt" id="reset">清除本局</button><span>最新號碼</span><b class="latest" id="latest">—</b></div><p id="status">載入中…</p><h3>已抽號碼</h3><div class="balls" id="balls"></div><h3 style="text-align:center">你的盤面</h3><div class="board" id="board"></div><p class="muted">開號紀錄存在 D1。盤面留在這台瀏覽器；重新整理後會沿用。這是示範版共用抽號紀錄，尚未建立多人房間或玩家帳號。</p></section><section class="box"><h2>這個專案的三個部分</h2><p><b>頁面：</b>顯示按鈕、號碼和盤面。<br><b>Worker：</b>提供網頁，並處理讀取、抽號與清除請求。<br><b>D1：</b>保存抽出的號碼，重新整理後仍查得到。</p><details><summary>看最近一次 API 回應</summary><pre id="debug">尚未呼叫</pre></details></section></main>
<script>
const $=id=>document.getElementById(id);let board=[],called=[];
// 盤面由本機瀏覽器建立並保存；開號紀錄則向 Cloudflare D1 查詢。
function newBoard(){const b=[];for(let r=0;r<5;r++){const row=[];for(let c=0;c<5;c++){const start=c*15+1;let n;do{n=start+Math.floor(Math.random()*15)}while(b.some(oldRow=>oldRow[c]?.number===n));row.push({number:n})}b.push(row)}b[2][2]={number:"FREE",free:true};return b}
function isValidBoard(saved){if(!Array.isArray(saved)||saved.length!==5||saved.some(row=>!Array.isArray(row)||row.length!==5))return false;for(let c=0;c<5;c++){const values=saved.map(row=>row[c]?.number);const regular=values.filter(Number.isInteger);if(new Set(regular).size!==regular.length)return false;for(let r=0;r<5;r++){if(r===2&&c===2){if(saved[r][c]?.number!=="FREE"||!saved[r][c]?.free)return false}else if(!Number.isInteger(saved[r][c]?.number)||saved[r][c].number<c*15+1||saved[r][c].number>c*15+15)return false}}return true}
function getBoard(){try{const saved=JSON.parse(localStorage.getItem("cloud-bingo-board"));if(isValidBoard(saved))return saved}catch{}const b=newBoard();localStorage.setItem("cloud-bingo-board",JSON.stringify(b));return b}
function render(){for(const cell of board.flat())cell.marked=cell.free||called.includes(cell.number);$("balls").replaceChildren(...called.map(n=>{const e=document.createElement("span");e.className="ball";e.textContent=n;return e}));$("board").replaceChildren(...board.flat().map(c=>{const e=document.createElement("div");e.className="cell"+(c.marked?" marked":"")+(c.free?" free":"");e.textContent=c.number;return e}));$("latest").textContent=called.at(-1)??"—"}
async function api(path,options={}){const r=await fetch(path,options);const text=await r.text();let data;try{data=JSON.parse(text)}catch{$("debug").textContent=JSON.stringify({status:r.status,contentType:r.headers.get("content-type"),response:text.slice(0,500)},null,2);throw Error("Worker 回傳的不是 JSON（HTTP "+r.status+"）。請展開「看最近一次 API 回應」查看原因。")}$("debug").textContent=JSON.stringify({status:r.status,data},null,2);if(!r.ok)throw Error(data.error||"請求失敗");return data}
async function refresh(){try{const data=await api("/api/board");called=data.called;render();$("status").textContent="抽號紀錄已從 D1 讀取。"}catch(e){render();$("status").textContent=e.message+" 請確認 Worker 的 DB 綁定及 D1 的 called_numbers 資料表。"}}
$("draw").onclick=async()=>{try{const data=await api("/api/draw",{method:"POST"});called=data.called;render();$("status").textContent="Worker 抽出 "+data.number+"，並已寫入 D1。"}catch(e){$("status").textContent=e.message}};
$("reset").onclick=async()=>{if(!confirm("清除所有人共用的開號紀錄？"))return;try{await api("/api/reset",{method:"POST"});called=[];render();$("status").textContent="D1 的開號紀錄已清除。"}catch(e){$("status").textContent=e.message}};
board=getBoard();refresh();
</script></html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/" && request.method === "GET") {
      return new Response(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    // API 需要先在 Dashboard 綁定名為 DB 的 D1 資料庫。
    if (url.pathname.startsWith("/api/") && !env.DB) {
      return Response.json({ error: "Worker 尚未綁定 D1。請到 Settings → Bindings，加入名稱為 DB 的 D1 binding。" }, { status: 500 });
    }
    // GET：讀取 D1 中依序保存的開號號碼。
    if (url.pathname === "/api/board" && request.method === "GET") {
      const result = await env.DB.prepare("SELECT number FROM called_numbers ORDER BY id").all();
      return Response.json({ called: result.results.map(row => row.number) });
    }
    // POST：抽出尚未使用的號碼，並寫進 D1。
    if (url.pathname === "/api/draw" && request.method === "POST") {
      const result = await env.DB.prepare("SELECT number FROM called_numbers").all();
      const used = new Set(result.results.map(row => row.number));
      const remaining = Array.from({ length: 75 }, (_, i) => i + 1).filter(n => !used.has(n));
      if (!remaining.length) return Response.json({ error: "75 個號碼已抽完" }, { status: 400 });
      const number = remaining[Math.floor(Math.random() * remaining.length)];
      await env.DB.prepare("INSERT INTO called_numbers (number) VALUES (?)").bind(number).run();
      const after = await env.DB.prepare("SELECT number FROM called_numbers ORDER BY id").all();
      return Response.json({ number, called: after.results.map(row => row.number) });
    }
    // POST：清除示範用的共用開號紀錄。
    if (url.pathname === "/api/reset" && request.method === "POST") {
      await env.DB.prepare("DELETE FROM called_numbers").run();
      return Response.json({ ok: true });
    }
    return Response.json({ error: "找不到這個網址" }, { status: 404 });
  }
};
