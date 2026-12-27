// Setzt gespeicherte Ergebnisse der Bilderkennung (freie Lieder, nachgestellte Fotos) zu Liedern zusammen und vergleicht mit dem Original.
// Die Erkennung selbst läuft nur im Browser und wird hier nicht geprüft.
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const code=['engine','import','glyphs','score','online','pdf','scan','songs'].map(id=>html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`))[1]).join('\n');
const E=vm.runInThisContext(`(()=>{${code};return{FREE,parseMel,name,pdfScore,scanPage,scanSolve,scanFix}})()`);
let failed=0;const check=(name,ok,info)=>{if(!ok)failed++;console.log(`${ok?'ok    ':'FEHLER'} ${name}${ok?'':': '+info}`)};
for(const [file,title] of [['stille-nacht-foto','Stille Nacht'],['ihr-kinderlein-foto','Ihr Kinderlein, kommet'],['home-on-the-range-scan','Home on the Range']]){
  const song=E.FREE.find(s=>s.title.startsWith(title)),m=E.parseMel(song.mel);let t=0;const notes=[],text=[],chords=[];
  for(const b of m.bars)for(const e of b.ev){if(e.p!=null){if(e.cont)notes.at(-1).d+=e.d/2;else notes.push({t,p:e.p,d:e.d/2})}if(e.c)chords.push(t.toFixed(2)+E.name(e.c));if(e.s)text.push(t.toFixed(2)+e.s.replace(/[^\p{L}]/gu,''));t+=e.d/2}
  const page=E.scanPage(JSON.parse(fs.readFileSync(path.join(__dirname,'scan',file+'.json'),'utf8')),0),r=E.pdfScore([page],{},{scan:true});
  const share=(want,got)=>{const g=[...got];return want.filter(x=>{const i=g.indexOf(x);if(i>=0)g.splice(i,1);return i>=0}).length/want.length},k=n=>[n.t.toFixed(2),n.p,n.d.toFixed(2)].join(':');
  const n=share(notes.map(k),r.score.notes.map(k)),s=share(text,r.score.lyr.map(l=>l.t.toFixed(2)+l.s.replace(/[^\p{L}]/gu,''))),c=share(chords,r.score.harm.map(h=>h.t.toFixed(2)+h.c));
  check(title+': Melodie',n===1&&r.score.notes.length===notes.length,`${Math.round(n*100)} %, ${r.score.notes.length} statt ${notes.length} Töne`);
  check(title+': Text',s>=.93,Math.round(s*100)+' %');check(title+': Akkorde',c>=.9,Math.round(c*100)+' %');
  check(title+': Titel',r.title.startsWith(title.slice(0,8)),r.title)}
// Ein übersehener Punkt darf den Takt nicht verschieben
const note=(k,pos,d,x)=>({k,pos,d,x}),fixed=E.scanFix(E.scanSolve([[note(0,'upper',2,10),note(1,'lower',2,10)],[note(1,'lower',2,60)],[note(0,'upper',1,85)]]),4);
check('Fehlender Punkt wird ergänzt',fixed.len===4&&fixed.ev[0][0].d===3,JSON.stringify(fixed.ev));
process.exit(failed?1:0);
