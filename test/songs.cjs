// Prüft die mitgelieferten Lieder: Taktlängen, Silben, Akkorde und die einfache Keyboard-Fassung.
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const code=['engine','glyphs','score','songs'].map(id=>{const m=html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`));if(!m)throw Error('Skript fehlt: '+id);return m[1]}).join('\n');
const {FREE,parseMel,parseSong,chordsOf,versions,keyVersions,name,easy,cost,BARRE,parseChord}=vm.runInNewContext(code+';({FREE,parseMel,parseSong,chordsOf,versions,keyVersions,name,easy,cost,BARRE,parseChord})');
let failed=0;
for(const [text,ok] of [['Hmm',false],['Hmmm',false],['Hm',true],['Cmmaj7',true],['F#m7',true]])if(!!parseChord(text)!==ok){failed++;console.log(`${text} falsch gelesen`)}
if(chordsOf(parseSong('[C]Hallo\nHmm\n[G]Welt')).length!==2){failed++;console.log('Textzeile „Hmm“ wird als Akkord gelesen')}
const wrong=failed;failed=0;
for(const s of FREE){
  const errors=[],chords=chordsOf(parseSong(s.text)),m=parseMel(s.mel),full=m.m[0]*8/m.m[1],known=new Set(chords.map(c=>name(c)));
  m.bars.forEach((b,i)=>{
    const len=b.ev.reduce((a,e)=>a+e.d,0),edge=i===0||i===m.bars.length-1||b.head||m.bars[i+1]?.head;
    if(len>full||(len<full&&!edge))errors.push(`Takt ${i+1} hat ${len} statt ${full} Achtel`);
    for(const e of b.ev)if(e.c&&!known.has(name(e.c)))errors.push(`Akkord ${name(e.c)} fehlt im Text`);
  });
  if(!m.notes.length)errors.push('keine Melodie');
  if(m.left||m.open)errors.push(`Silben passen nicht: ${m.left} übrig, ${m.open} Noten ohne Silbe`);
  // Bm und F ersetzt die App durch Bm7 und Fmaj7
  if(versions(chords)[0].chords.some(c=>cost(easy(c))===BARRE))errors.push('keine Gitarrenfassung ohne Barrégriff');
  if(!keyVersions(chords,m)[0])errors.push('keine Keyboardfassung');
  if(errors.length){failed++;console.log(s.title+': '+errors.join('; '))}
}
console.log(`${FREE.length-failed} von ${FREE.length} Liedern in Ordnung`);
process.exit(failed||wrong?1:0);
