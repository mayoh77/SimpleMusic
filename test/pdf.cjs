// Liest gesetzte Noten freier Lieder und vergleicht Töne, Silben und Reihenfolge der Takte mit dem Original.
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const code=['engine','import','glyphs','score','online','pdf','songs'].map(id=>html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`))[1]).join('\n');
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'..','vendor','pdf.js'),'utf8'));
const E=vm.runInThisContext(`(()=>{${code};return{FREE,parseMel,readPdf,scoreText}})()`);
const read=f=>{const b=fs.readFileSync(path.join(__dirname,'pdf',f));return E.readPdf(b.buffer.slice(b.byteOffset,b.byteOffset+b.length))};
(async()=>{let failed=0;const check=(name,ok,info)=>{if(!ok)failed++;console.log(`${ok?'ok    ':'FEHLER'} ${name}${ok?'':': '+info}`)};
  for(const [file,title] of [['amazing-grace-musescore.pdf','Amazing Grace'],['clementine-klavier-musescore.pdf','Oh My Darling, Clementine'],['weihnachtsmann-klavier-lilypond.pdf','Morgen kommt der Weihnachtsmann']]){
    const r=await read(file),m=E.parseMel(E.FREE.find(s=>s.title===title).mel);let t=0;const want=[],text=[];
    for(const b of m.bars)for(const e of b.ev){if(e.p!=null){if(e.cont)want.at(-1).d+=e.d/2;else want.push({t,p:e.p,d:e.d/2})}if(e.s)text.push(e.s);t+=e.d/2}
    const v=[...r.hint][0],got=r.score.notes.filter(n=>n.v===v),k=n=>[n.t.toFixed(2),n.p,n.d.toFixed(2)].join(':'),miss=want.map(k).filter(x=>!got.map(k).includes(x));
    check(title+': Melodie',!miss.length&&got.length===want.length,`${miss.length} von ${want.length} Tönen fehlen, ${got.length} gelesen`);
    const flat=s=>s.replace(/[^\p{L}]/gu,'');check(title+': Text',flat(r.score.lyr.map(l=>l.s).join(''))===flat(text.join('')),r.score.lyr.map(l=>l.s).join('|'));
    check(title+': Titel und Takte',r.title===title&&!r.info.bad.length,r.title+' '+r.info.bad)}
  const r=await read('wiederholung-lilypond.pdf');
  check('Klammern 1 und 2',r.info.order.join()==='0,1,2,3,4,1,2,3,5,6,7,8,9',r.info.order.join());
  check('Triolen, Stimmen und Vorzeichen',!r.info.bad.length&&[65,67,70,72,74,72,70,69,67,69,70,72,74,75,78].every((p,i)=>r.score.notes.filter(n=>n.v===[...r.hint][0]).sort((a,b)=>a.t-b.t)[i].p===p),'Tonhöhen weichen ab');
  // Lange Stellen ohne Gesang bekommen eigene Taktzeilen
  const bars=[...Array(8)].map((_,i)=>({t:i*4,n:4,len:1,m:'4/4'})),txt=E.scoreText({notes:[],bars,end:32,lyr:[{t:0,s:'Eins '},{t:24,s:'zwei '}],harm:['C','G','Am','F'].flatMap((c,i)=>[{t:i*4,c},{t:16+i*4,c}]).sort((a,b)=>a.t-b.t)});
  check('Zwischenspiel im Text',txt.split('\n').some(l=>/^\| \[G\] \| \[Am\] \| \[F\] \| \[C\] \|$/.test(l))&&txt.endsWith('\n\n[Am]zwei [F]'),JSON.stringify(txt));
  process.exit(failed?1:0)})();
