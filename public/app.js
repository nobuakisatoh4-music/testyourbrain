{
const C=[["JP","日本"],["US","アメリカ"],["KR","韓国"],["CN","中国"],["TW","台湾"],["HK","香港"],["TH","タイ"],["VN","ベトナム"],["PH","フィリピン"],["ID","インドネシア"],["MY","マレーシア"],["SG","シンガポール"],["IN","インド"],["AU","オーストラリア"],["NZ","ニュージーランド"],["CA","カナダ"],["MX","メキシコ"],["BR","ブラジル"],["AR","アルゼンチン"],["CL","チリ"],["GB","イギリス"],["FR","フランス"],["DE","ドイツ"],["IT","イタリア"],["ES","スペイン"],["PT","ポルトガル"],["NL","オランダ"],["BE","ベルギー"],["CH","スイス"],["AT","オーストリア"],["SE","スウェーデン"],["NO","ノルウェー"],["FI","フィンランド"],["DK","デンマーク"],["PL","ポーランド"],["UA","ウクライナ"],["TR","トルコ"],["IL","イスラエル"],["SA","サウジアラビア"],["AE","アラブ首長国連邦"],["EG","エジプト"],["NG","ナイジェリア"],["KE","ケニア"],["ZA","南アフリカ"],["MA","モロッコ"],["IE","アイルランド"],["GR","ギリシャ"],["CZ","チェコ"],["HU","ハンガリー"],["RO","ルーマニア"]];
const NAME=Object.fromEntries(C);
const flag=cc=>/^[A-Z]{2}$/.test(cc||"")?String.fromCodePoint(...[...cc].map(ch=>127397+ch.charCodeAt(0))):"🏳️";
const HAND={g:"✊",c:"✌️",p:"✋"},HN={g:"グー",c:"チョキ",p:"パー"};
const beats=(a,b)=>(a==="g"&&b==="c")||(a==="c"&&b==="p")||(a==="p"&&b==="g");
const $=id=>document.getElementById(id);
const ROUND_MS=5000;

// ---------- local state ----------
let store={};try{store=JSON.parse(localStorage.getItem("jn")||"{}")}catch(e){}
const save=()=>{try{localStorage.setItem("jn",JSON.stringify(store))}catch(e){}};
store.r??=1000;store.w??=0;store.l??=0;
if(!store.c){const reg=((navigator.language||"").split("-")[1]||"").toUpperCase();store.c=NAME[reg]?reg:"JP"}
$("country").innerHTML=C.map(([cc,n])=>`<option value="${cc}">${flag(cc)} ${n}</option>`).join("");
$("country").value=store.c;$("nick").value=store.n||"";
let profT=null;const sendProfile=()=>{clearTimeout(profT);profT=setTimeout(()=>send({t:"profile",n:store.n||"",c:store.c}),400)};
$("country").onchange=e=>{store.c=e.target.value;save();sendProfile();renderMe()};
$("nick").oninput=e=>{store.n=e.target.value.slice(0,16);save();sendProfile()};

function show(id){for(const s of document.querySelectorAll(".screen"))s.classList.toggle("on",s.id===id)}
function renderMe(){$("stR").textContent=Math.round(store.r);$("stW").textContent=store.w;$("stL").textContent=store.l;$("meTag").textContent=`${flag(store.c)} レート ${Math.round(store.r)}`}
renderMe();

// ---------- ranking (from server) ----------
let rank=[],sortBy="avg";
function renderRank(){
  const rows=rank.filter(r=>NAME[r.c]).slice().sort((a,b)=>sortBy==="avg"?b.avg-a.avg:b.w-a.w);
  const val=r=>sortBy==="avg"?Math.max(0,r.avg-900):r.w;const max=Math.max(1,...rows.map(val));
  $("rank").innerHTML=rows.map((r,i)=>`<li class="${r.c===store.c?"mine":""}"><span class="n">${i+1}</span><span class="f">${flag(r.c)}</span><span class="t">${NAME[r.c]} <span class="small">${r.n|0}人</span></span><span class="v">${sortBy==="avg"?Math.round(r.avg):(r.w|0)+"勝"}</span><span class="w" style="width:${Math.max(4,val(r)/max*100)}%"></span></li>`).join("");
  $("rankNote").hidden=rows.length>0;
}
for(const b of document.querySelectorAll("[data-sort]"))b.onclick=()=>{sortBy=b.dataset.sort;for(const x of document.querySelectorAll("[data-sort]"))x.setAttribute("aria-pressed",x===b);renderRank()};
renderRank();

// ---------- connection ----------
let ws=null,online=false,retry=1000;
function send(o){if(ws&&ws.readyState===1)ws.send(JSON.stringify(o))}
function connect(){
  ws=new WebSocket((location.protocol==="https:"?"wss://":"ws://")+location.host+"/ws");
  ws.onopen=()=>{online=true;retry=1000;send({t:"hello",id:store.id||"",tok:store.tok||"",n:store.n||"",c:store.c});setLive()};
  ws.onclose=()=>{online=false;setLive();if(M?.online&&!M.done)finishLocal("サーバーとの接続が切れました");if(mode==="wait"){mode="idle";show("sHome")}setTimeout(connect,retry);retry=Math.min(retry*2,15000)};
  ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch(x){return}on(m)};
}
let stats={online:0,waiting:0};
function setLive(){
  $("liveLine").querySelector("i").style.background=online?"#2bb24c":"#999";
  $("liveTxt").textContent=online?`いま${stats.online}人がオンライン・${stats.waiting}人が対戦待ち`:"サーバーに接続中…（CPU練習は遊べます）";
}

// ---------- messages from server ----------
let mode="idle",M=null,cpuHintT=null,barT=null,roundT=null;
function on(m){
  if(m.t==="me"){store.id=m.id;store.tok=m.tok;store.r=m.r;store.w=m.w;store.l=m.l;if(NAME[m.c]){store.c=m.c;$("country").value=m.c}if(typeof m.n==="string"&&!store.n){store.n=m.n;$("nick").value=m.n}save();renderMe()}
  else if(m.t==="stats"){stats=m;rank=Array.isArray(m.rank)?m.rank:[];setLive();renderRank()}
  else if(m.t==="match"){
    clearTimeout(cpuHintT);mode="play";
    M={online:true,opp:{c:NAME[m.opp?.c]?m.opp.c:"JP",r:+m.opp?.r||1000,n:String(m.opp?.n||"").slice(0,16)||"だれか"},me:0,op:0,rd:1,done:false};
    setupMatchUI();
  }
  else if(m.t==="round"&&M?.online){M.rd=m.rd|0;startRound()}
  else if(m.t==="reveal"&&M?.online&&HAND[m.me]&&HAND[m.op]){resolveShow(m.me,m.op);M.me=m.score?.[0]|0;M.op=m.score?.[1]|0;$("mScore").textContent=`${M.me} - ${M.op}`}
  else if(m.t==="end"&&M?.online){
    M.done=true;clearInterval(barT);clearTimeout(roundT);
    store.r=+m.r||store.r;store.w=m.w|0;store.l=m.l|0;save();renderMe();
    const d=m.d|0;
    $("rTitle").textContent=m.result==="draw"?"引き分け":m.result==="win"?"勝ち！":"負け…";
    $("rSub").textContent=m.reason==="left"?"相手が退出しました":`${M.me} - ${M.op} で ${flag(M.opp.c)} ${M.opp.n} に${m.result==="draw"?"引き分け":m.result==="win"?"勝ちました":"負けました"}`;
    $("rDelta").textContent=m.result==="draw"?"":(d>=0?"+":"")+d;
    $("rCountry").textContent=m.result==="draw"?"引き分けなのでレートは変わりません":`${flag(store.c)} ${NAME[store.c]}の平均レートに反映されました`;
    mode="idle";setTimeout(()=>show("sResult"),m.reason==="left"?0:1500);
  }
}

// ---------- matchmaking ----------
function startWait(){
  if(!online){startCpu();return}
  mode="wait";show("sWait");$("btnWaitCpu").hidden=true;$("waitTxt").textContent="ほかのプレイヤーを待っています…";
  send({t:"find"});
  clearTimeout(cpuHintT);cpuHintT=setTimeout(()=>{if(mode==="wait")$("btnWaitCpu").hidden=false},60000);
}
function stopWait(){if(mode==="wait")send({t:"cancel"});mode="idle";clearTimeout(cpuHintT)}

// ---------- round flow (shared by online and CPU) ----------
function setupMatchUI(){show("sMatch");drawSides();$("mScore").textContent="0 - 0";$("mMsg").textContent="じゃんけん…"}
function drawSides(){
  $("mF1").textContent=flag(store.c);$("mN1").textContent=(store.n||"あなた")+"（あなた）";$("mR1").textContent="レート "+Math.round(store.r);
  $("mF2").textContent=flag(M.opp.c);$("mN2").textContent=M.opp.n+(M.online?"":"（CPU）");$("mR2").textContent=(NAME[M.opp.c]||"")+(M.online?" ・ レート "+Math.round(M.opp.r):"");
}
function startRound(){
  M.my=null;M.locked=false;
  $("mRound").textContent=`第${M.rd}回戦`;$("mMsg").textContent="じゃんけん…";
  for(const k of["pk1","pk2"]){$(k).textContent="✊";$(k).classList.add("shake")}
  for(const b of $("hands").children){b.disabled=false;b.classList.remove("sel")}
  const t0=Date.now();clearInterval(barT);barT=setInterval(()=>{$("mBar").style.width=Math.max(0,1-(Date.now()-t0)/ROUND_MS)*100+"%"},50);
  clearTimeout(roundT);roundT=setTimeout(()=>{if(M&&!M.locked)choose("gcp"[Math.floor(Math.random()*3)])},ROUND_MS-150);
}
function choose(h){
  if(!M||M.locked||M.done)return;
  M.my=h;M.locked=true;clearTimeout(roundT);
  for(const b of $("hands").children){b.disabled=true;b.classList.toggle("sel",b.dataset.h===h)}
  $("mMsg").textContent="ぽん！";
  if(M.online)send({t:"hand",h});
  else setTimeout(()=>cpuResolve(h,cpuHand()),500);
}
for(const b of $("hands").children)b.onclick=()=>choose(b.dataset.h);
addEventListener("keydown",e=>{if(!$("sMatch").classList.contains("on")||e.target.tagName==="INPUT")return;const k={"1":"g","2":"c","3":"p"}[e.key];if(k)choose(k)});
function resolveShow(a,b){
  clearInterval(barT);clearTimeout(roundT);
  for(const k of["pk1","pk2"])$(k).classList.remove("shake");
  $("pk1").textContent=HAND[a];$("pk2").textContent=HAND[b];
  for(const x of $("hands").children){x.disabled=true;x.classList.toggle("sel",x.dataset.h===a)}
  $("mMsg").textContent=a===b?"あいこ！":beats(a,b)?`${HN[a]}で勝ち！`:`${HN[b]}に負け…`;
}
function finishLocal(reason){
  if(!M)return;M.done=true;clearInterval(barT);clearTimeout(roundT);
  $("rTitle").textContent="中断";$("rSub").textContent=reason;$("rDelta").textContent="";$("rCountry").textContent="";
  mode="idle";show("sResult");
}

// ---------- cpu practice ----------
function cpuHand(){
  const h=M.hist||[];if(h.length<2||Math.random()<.5)return "gcp"[Math.floor(Math.random()*3)];
  const cnt={g:0,c:0,p:0};h.forEach(x=>cnt[x]++);const top=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0];
  return {g:"p",c:"g",p:"c"}[top];
}
function cpuResolve(a,b){
  (M.hist??=[]).push(a);resolveShow(a,b);
  if(a!==b)beats(a,b)?M.me++:M.op++;
  $("mScore").textContent=`${M.me} - ${M.op}`;
  setTimeout(()=>{
    if(!M||M.done||M.online)return;
    if(M.me>=2||M.op>=2||M.rd>=9){
      M.done=true;const win=M.me>M.op,draw=M.me===M.op;
      $("rTitle").textContent=draw?"引き分け":win?"勝ち！":"負け…";
      $("rSub").textContent=`${M.me} - ${M.op} で ${flag(M.opp.c)} ${M.opp.n}（CPU）に${draw?"引き分け":win?"勝ちました":"負けました"}`;
      $("rDelta").textContent="";$("rCountry").textContent="CPU練習なのでレートは変わりません";
      mode="idle";show("sResult");
    }else{M.rd++;startRound()}
  },1500);
}
function startCpu(){
  stopWait();
  const pool=C.filter(([cc])=>cc!==store.c);const [cc]=pool[Math.floor(Math.random()*pool.length)];
  const names=["ミナ","Leo","Ana","Kai","Sami","Noor","Taro","Lina"];
  M={online:false,opp:{c:cc,r:1000,n:names[Math.floor(Math.random()*names.length)]},me:0,op:0,rd:1,done:false};
  mode="cpu";setupMatchUI();startRound();
}

$("btnFind").onclick=startWait;
$("btnAgain").onclick=()=>{M&&!M.online?startCpu():startWait()};
$("btnCpu").onclick=startCpu;$("btnWaitCpu").onclick=startCpu;
$("btnCancel").onclick=()=>{stopWait();show("sHome")};
$("btnHome").onclick=()=>{mode="idle";show("sHome")};
setLive();connect();
}
