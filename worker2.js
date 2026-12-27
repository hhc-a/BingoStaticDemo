const PAGE = String.raw`<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cloudflare Bingo</title>
<style>
body{font:16px/1.6 system-ui,"Microsoft JhengHei",sans-serif;background:#f5ecdf;color:#203936;margin:0}
.wrap{max-width:760px;margin:auto;padding:20px}
.box{background:#fff9ef;border:1px solid #d9cbb7;border-radius:12px;padding:16px;margin:14px 0}
button{background:#28746b;color:white;border:0;border-radius:7px;padding:10px 15px;font:inherit;cursor:pointer}
button:disabled{opacity:.5;cursor:not-allowed}
.alt{background:#ddd0bb;color:#203936}
input{padding:10px;border:1px solid #d9cbb7;border-radius:7px;font:inherit}
.row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.latest{font-size:30px;color:#a5452d;font-weight:bold}
.balls{display:flex;gap:6px;flex-wrap:wrap}
.ball{background:#28746b;color:white;border-radius:50%;width:36px;height:36px;display:grid;place-items:center}
.board{display:grid;grid-template-columns:repeat(5,minmax(45px,62px));gap:6px;justify-content:center}
.cell{aspect-ratio:1;background:#eee2cf;border-radius:7px;display:grid;place-items:center;font-size:19px;font-weight:bold}
.marked{background:#28746b;color:white}
.free{background:#e6bd74;color:#203936}
.muted{color:#586760;font-size:14px}
.online{color:#28746b;font-weight:bold}
.offline{color:#a5452d;font-weight:bold}
pre{white-space:pre-wrap;background:#203936;color:#fff4e4;padding:12px;border-radius:7px}
</style>
</head>
<body>
<main class="wrap">
<section class="box">
<h1>Cloudflare Bingo</h1>
<p>多人同步 Bingo（D1 分房 + 自動輪詢）</p>

<div class="row">
<label>房間：</label>
<input id="room" maxlength="40" value="lobby">
<button id="join" class="alt">加入房間</button>
<button id="copy" class="alt">複製房間網址</button>
</div>

<p class="muted">相同房間名稱的玩家會共用開號紀錄（每 1 秒自動同步）。</p>
<p>同步狀態：<b id="connection" class="offline">連線中...</b></p>

<hr>

<div class="row">
<button id="draw" disabled>抽一個號碼</button>
<button id="reset" class="alt" disabled>清除本局</button>
<span>最新號碼</span>
<b class="latest" id="latest">—</b>
</div>

<p id="status">載入中...</p>
<h3>已抽號碼（<span id="count">0</span>/75）</h3>
<div class="balls" id="balls"></div>

<h3 style="text-align:center">你的 Bingo 盤面</h3>
<div class="board" id="board"></div>

<details><summary>看最近一次 API 回應</summary><pre id="debug">尚未呼叫</pre></details>
</section>
</main>

<script>
const $=id=>document.getElementById(id);

let board=[];
let called=[];
let currentRoom="lobby";
let pollTimer=null;
let busy=false;

function newBoard(){
  const b=[];
  for(let r=0;r<5;r++){
    const row=[];
    for(let c=0;c<5;c++){
      const start=c*15+1;
      let n;
      do{
        n=start+Math.floor(Math.random()*15);
      }while(b.some(old=>old[c]?.number===n));
      row.push({number:n});
    }
    b.push(row);
  }
  b[2][2]={number:"FREE",free:true};
  return b;
}

function validBoard(b){
  if(!Array.isArray(b)||b.length!==5||b.some(r=>!Array.isArray(r)||r.length!==5))return false;
  for(let c=0;c<5;c++){
    const values=b.map(r=>r[c]?.number).filter(Number.isInteger);
    if(new Set(values).size!==values.length)return false;
    for(let r=0;r<5;r++){
      const cell=b[r][c];
      if(r===2&&c===2){
        if(cell?.number!=="FREE"||!cell.free)return false;
      }else if(!Number.isInteger(cell?.number)||cell.number<c*15+1||cell.number>c*15+15)return false;
    }
  }
  return true;
}

function getBoard(){
  try{
    const saved=JSON.parse(localStorage.getItem("bingo-"+currentRoom));
    if(validBoard(saved))return saved;
  }catch(e){}
  const b=newBoard();
  localStorage.setItem("bingo-"+currentRoom,JSON.stringify(b));
  return b;
}

function render(){
  for(const c of board.flat()){
    c.marked=c.free||called.includes(c.number);
  }
  $("balls").replaceChildren(...called.map(n=>{
    const e=document.createElement("span");
    e.className="ball";
    e.textContent=n;
    return e;
  }));
  $("board").replaceChildren(...board.flat().map(c=>{
    const e=document.createElement("div");
    e.className="cell"+(c.marked?" marked":"")+(c.free?" free":"");
    e.textContent=c.number;
    return e;
  }));
  $("latest").textContent=called.at(-1)??"—";
  $("count").textContent=called.length;
  $("draw").disabled=busy||called.length>=75;
  $("reset").disabled=busy;
}

function setOnline(ok){
  $("connection").textContent=ok?"已連線・自動同步中":"連線異常・重試中";
  $("connection").className=ok?"online":"offline";
}

async function api(path,options={}){
  const res=await fetch(path+"?room="+encodeURIComponent(currentRoom),options);
  const text=await res.text();
  let data;
  try{
    data=JSON.parse(text);
  }catch{
    $("debug").textContent=JSON.stringify({status:res.status,response:text.slice(0,500)},null,2);
    throw Error("非 JSON 回應（HTTP "+res.status+"）");
  }
  $("debug").textContent=JSON.stringify({status:res.status,data},null,2);
  if(!res.ok)throw Error(data.error||"請求失敗");
  return data;
}

async function syncBoard(silent=false){
  try{
    const data=await api("/api/board");
    const next=Array.isArray(data.called)?data.called:[];
    called=next;
    render();
    setOnline(true);
    if(!silent)$("status").textContent="已同步房間「"+currentRoom+"」。";
  }catch(e){
    setOnline(false);
    if(!silent)$("status").textContent=e.message;
  }
}

async function joinRoom(room){
  if(!/^[a-zA-Z0-9_-]{1,40}$/.test(room)){
    alert("房間名稱格式錯誤（限英數、底線、連字號）");
    return;
  }
  currentRoom=room;
  $("room").value=room;
  const url=new URL(location.href);
  url.searchParams.set("room",room);
  history.replaceState({},"",url);

  called=[];
  board=getBoard();
  render();
  await syncBoard(false);

  clearInterval(pollTimer);
  pollTimer=setInterval(()=>syncBoard(true),1000);
}

$("join").onclick=()=>joinRoom($("room").value.trim());
$("room").onkeydown=e=>{if(e.key==="Enter")joinRoom($("room").value.trim());};

$("draw").onclick=async()=>{
  busy=true;
  render();
  try{
    const data=await api("/api/draw",{method:"POST"});
    called=data.called||called;
    render();
    setOnline(true);
    $("status").textContent="已抽出 "+data.number+"，其他視窗將自動跟進。";
  }catch(e){
    $("status").textContent=e.message;
  }finally{
    busy=false;
    render();
  }
};

$("reset").onclick=async()=>{
  if(!confirm("確定清除此房間所有玩家的開號紀錄？"))return;
  busy=true;
  render();
  try{
    const data=await api("/api/reset",{method:"POST"});
    called=data.called||[];
    render();
    setOnline(true);
    $("status").textContent="本局已清除。";
  }catch(e){
    $("status").textContent=e.message;
  }finally{
    busy=false;
    render();
  }
};

$("copy").onclick=async()=>{
  try{
    await navigator.clipboard.writeText(location.href);
    $("status").textContent="房間網址已複製。";
  }catch{
    $("status").textContent="請手動複製網址。";
  }
};

window.onpopstate=()=>joinRoom(new URLSearchParams(location.search).get("room")||"lobby");

joinRoom(new URLSearchParams(location.search).get("room")||"lobby");
</script>
</body>
</html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(PAGE, {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
      });
    }

    if (!env.DB) {
      return Response.json({ error: "尚未綁定 D1 資料庫 DB" }, { status: 500 });
    }

    const room = url.searchParams.get("room") || "lobby";
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(room)) {
      return Response.json({ error: "房間名稱錯誤" }, { status: 400 });
    }

    if (url.pathname === "/api/board" && request.method === "GET") {
      const result = await env.DB.prepare(
        "SELECT number FROM called_numbers WHERE room = ? ORDER BY id"
      ).bind(room).all();
      return Response.json({ called: result.results.map(row => row.number) });
    }

    if (url.pathname === "/api/draw" && request.method === "POST") {
      const result = await env.DB.prepare(
        "SELECT number FROM called_numbers WHERE room = ?"
      ).bind(room).all();
      const used = new Set(result.results.map(row => row.number));
      const remaining = Array.from({ length: 75 }, (_, i) => i + 1).filter(n => !used.has(n));
      if (!remaining.length) {
        return Response.json({ error: "75 個號碼已抽完" }, { status: 400 });
      }
      const number = remaining[Math.floor(Math.random() * remaining.length)];
      await env.DB.prepare(
        "INSERT INTO called_numbers (room, number) VALUES (?, ?)"
      ).bind(room, number).run();
      const after = await env.DB.prepare(
        "SELECT number FROM called_numbers WHERE room = ? ORDER BY id"
      ).bind(room).all();
      return Response.json({ number, called: after.results.map(row => row.number) });
    }

    if (url.pathname === "/api/reset" && request.method === "POST") {
      await env.DB.prepare(
        "DELETE FROM called_numbers WHERE room = ?"
      ).bind(room).run();
      return Response.json({ ok: true, called: [] });
    }

    return Response.json({ error: "找不到網址" }, { status: 404 });
  }
};
