// Baut aus jedem Lied eine MIDI-Datei mit Begleitung, mischt den Text mit verschobenen Zeiten neu dazu
// und misst, wie viele Wörter wieder auf dem richtigen Ton landen.
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const code=['engine','import','glyphs','score','online','songs'].map(id=>html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`))[1]).join('\n');
const E=vm.runInNewContext(code+';({FREE,parseMel,tones,readMidi,mergeSong,lyricLines,syllables,parseMel})',{TextDecoder,Uint8Array,DataView,Float64Array,console});
let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
const vl=n=>{const b=[n&127];while(n>>=7)b.unshift(n&127|128);return b},u32=n=>[n>>>24,n>>16&255,n>>8&255,n&255];
const trk=ev=>{ev.sort((a,b)=>a.t-b.t||a.o-b.o);let t=0,o=[];for(const e of ev){const k=Math.round(e.t*480);o.push(...vl(k-t),...e.b);t=k}o.push(0,255,47,0);return[...Buffer.from('MTrk'),...u32(o.length),...o]};
const N=(t,d,p,c)=>[{t,o:1,b:[0x90|c,p,90]},{t:t+d,o:0,b:[0x80|c,p,0]}];
let tot=0,good=0,totP=0,goodP=0;
for(const s of E.FREE){const m=E.parseMel(s.mel);let t=8,truth=[],mel=[],acc=[],ch=null,words=[],cur=null;
 for(const b of m.bars){for(const e of b.ev){const d=e.d/2;ch=e.c||ch;if(e.p!=null&&!e.cont){let len=d;mel.push({t,d,p:e.p})}else if(e.cont)mel.at(-1).d+=d;
   if(e.s){if(!cur){cur={w:'',t};words.push(cur)}cur.w+=e.s;if(!e.hy)cur=null}
   if(ch)acc.push(...E.tones(ch).flatMap(p=>N(t,Math.min(d,1),48+p,1)));t+=d}}
 const lines=[];// Zeilenumbruch nach den Zeilen des Liedtexts
 let wi=0;for(const l of s.text.replace(/\{c:Strophe 2\}[\s\S]*/,'').replace(/\{.*?\}/g,'').replace(/\[.*?\]/g,'').split('\n').filter(x=>x.trim())){const n=l.trim().split(/\s+/).length;lines.push({text:l.trim(),t:words[wi]?.t,n});wi+=n}
 const nWords=lines.reduce((a,l)=>a+l.n,0);
 const spb=.5,melN=mel.flatMap(n=>N(n.t+(rnd()-.5)*.06,n.d*.92,n.p,0)),intro=[];for(let i=0;i<8;i++)intro.push(...N(i,.9,60+i%5,2));
 const file=new Uint8Array([...Buffer.from('MThd'),...u32(6),0,1,0,3,1,224,...trk([{t:0,o:0,b:[255,81,3,7,161,32]},{t:0,o:0,b:[255,88,4,m.m[0],Math.log2(m.m[1]),24,8]},...melN]),...trk(acc),...trk(intro)]).buffer;
 const midi=E.readMidi(file);const a=.93,lrc=lines.map(l=>{const x=(l.t*spb)*a+6.4+(rnd()-.5)*.4;return`[${String(Math.floor(x/60)).padStart(2,'0')}:${(x%60).toFixed(2).padStart(5,'0')}] ${l.text}`}).join('\n');
 const run=(ls)=>{const r=E.mergeSong(midi,ls);let ok=0,i=0,nw=true;for(const l of r.lyr){const parts=l.s.match(/\S+\s?/g)||[];for(const p of parts){if(nw){const w=words[i++];if(w&&Math.abs(w.t-l.t)<.13)ok++}nw=/\s$/.test(p)}}return[ok,r.voice]};
 const [g,v]=run(E.lyricLines(lrc,'')),[h,v2]=run(E.lyricLines('',lines.map(l=>l.text).join('\n')));tot+=words.length;good+=g;goodP+=h}
const pct=x=>Math.round(x/tot*100);
console.log(`Wörter am richtigen Ton: ${pct(good)} % mit Zeiten, ${pct(goodP)} % ohne`);
const count={wonderful:3,something:2,walked:1,wanted:2,people:2,beautiful:3,places:2,eyes:1,you:1,Weihnachtsmann:3,Freude:2};
const bad=Object.entries(count).filter(([w,n])=>E.syllables(w,/Weih|Freu/.test(w)).length!==n);
if(bad.length)console.log('Silben falsch: '+bad.map(b=>b[0]).join(', '));
process.exit(pct(good)<90||pct(goodP)<85||bad.length?1:0);
