// Prüft das Zusammenführen zweier Geräte: kein Lied geht verloren, Löschungen und Änderungen kommen an.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const E=vm.runInNewContext(html.match(/<script id="sync">([\s\S]*?)<\/script>/)[1]+';({mergeState,readState})');
const song=(id,at,text='[C]la')=>({id,title:'Lied '+id,text,at}),state=(songs,gone={},my={})=>({v:1,songs,gone,my}),ids=s=>s.songs.map(x=>x.id).sort().join();
const merge=(...a)=>JSON.parse(JSON.stringify(E.mergeState(...a)));
const tests={
  'Lieder beider Geräte bleiben'(){assert.equal(ids(merge(state([song('a',1),song('b',2)]),state([song('c',3)]),true)),'a,b,c')},
  'leeres Handy löscht nichts'(){assert.equal(ids(merge(state([]),state([song('a',1)]),true)),'a')},
  'jüngere Fassung gewinnt'(){for(const[x,y]of[[1,2],[2,1]])assert.equal(merge(state([song('a',x,'t'+x)]),state([song('a',y,'t'+y)])).songs[0].text,'t2')},
  'Löschung kommt an'(){assert.equal(ids(merge(state([song('a',1)]),state([],{a:5}))),'')},
  'wieder hergestelltes Lied bleibt'(){assert.equal(ids(merge(state([song('a',6)]),state([],{a:5}))),'a')},
  'Lied ohne Zeitstempel bleibt'(){assert.equal(ids(merge(state([song('a')]),state([]))),'a')},
  'erster Abgleich vereint Favoriten'(){const m=merge(state([],{},{fav:['x'],known:['C'],at:9}),state([],{},{fav:['y'],known:['G'],at:3}),true,20);assert.deepEqual([m.my.fav,m.my.known,m.my.at],[['y','x'],['G','C'],20])},
  'danach gelten die jüngsten Favoriten'(){assert.deepEqual(merge(state([],{},{fav:[],known:[],at:9}),state([],{},{fav:['y'],known:[],at:3})).my.fav,[])},
  'zweiter Abgleich ändert nichts'(){const a=merge(state([song('b',1),song('a',1)],{z:1}),state([song('c',3)],{d:2}),true,5);assert.deepEqual(merge(a,a),a);assert.deepEqual(merge(state([]),a),a)},
  'unlesbare oder neuere Datei wird abgelehnt'(){for(const t of['{kaputt','null','{}','{"v":2,"songs":[]}'])assert.throws(()=>E.readState(t));assert.equal(E.readState('').songs.length,0)}
};
let failed=0;for(const[n,f]of Object.entries(tests))try{f()}catch(e){failed++;console.log(n+': '+e.message)}
console.log(`${Object.keys(tests).length-failed} von ${Object.keys(tests).length} Prüfungen in Ordnung`);process.exit(failed?1:0);
