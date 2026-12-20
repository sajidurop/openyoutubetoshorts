'use strict';
// OpenYouTubeToShorts — real server (Node.js, zero dependencies). Serves UI + tool API.
const http=require('http'),fs=require('fs'),path=require('path');
const TOOL={"name": "OpenYouTubeToShorts", "slug": "openyoutubetoshorts"};
const PORT=process.env.PORT||3000;
const DATA=path.join(__dirname,'data'),HIST=path.join(DATA,'history.json');

function runTool(slug,v){
 v=v||{}; var sections=[],downloads=[],metrics={};
 function s(k){return (v[k]==null?'':String(v[k])).trim();}
 function n(k){var x=parseFloat(v[k]);return isNaN(x)?0:x;}
 function lines(t){return String(t||'').split(/\n+/).map(function(x){return x.trim();}).filter(Boolean);}
 function esc(t){return String(t||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
 function csvCell(t){t=String(t==null?'':t);return /[",\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;}
 function toCSV(rows){return rows.map(function(r){return r.map(csvCell).join(',');}).join('\n');}
 function dl(filename,content,mime){downloads.push({filename:filename,content:content,mime:mime||'text/plain'});}
 function sec(h,body){sections.push({h:h,body:body});}
 function money(x){return '₹'+Number(x||0).toLocaleString('en-IN');}
 function sentences(t){return (String(t||'').replace(/\s+/g,' ').match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[]).map(function(x){return x.trim();}).filter(Boolean);}
 function words(t){return String(t||'').trim().split(/\s+/).filter(Boolean);}
 function keywords(t){var stop='the a an and or to of in is hai ki ka ke ko se me mein bhi nahi ye wo for with your you this that are was will can aur to bhi kar karo hota hoti'.split(' ');
   var freq={};String(t||'').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').split(/\s+/).forEach(function(w){
   if(w.length>3&&stop.indexOf(w)<0)freq[w]=(freq[w]||0)+1;});
   return Object.keys(freq).sort(function(a,b){return freq[b]-freq[a];}).slice(0,8);}
 function pad2(a){return (a<10?'0':'')+a;}
 function ts(x){var m=Math.floor(x/60),ss=Math.floor(x%60);return m+':'+pad2(ss);}
 function srtTime(x){var h=Math.floor(x/3600),m=Math.floor(x%3600/60),ss=Math.floor(x%60),ms=Math.round((x%1)*1000);
   if(ms===1000){ss++;ms=0;}return pad2(h)+':'+pad2(m)+':'+pad2(ss)+','+('00'+ms).slice(-3);}
 function assTime(x){var h=Math.floor(x/3600),m=Math.floor(x%3600/60),ss=Math.floor(x%60),cs=Math.round((x%1)*100);
   if(cs===100){ss++;cs=0;}return h+':'+pad2(m)+':'+pad2(ss)+'.'+pad2(cs);}
 function tc(x,fps){var f=Math.round((x%1)*fps);var t=Math.floor(x);if(f>=fps){t++;f=0;}
   return pad2(Math.floor(t/3600))+':'+pad2(Math.floor(t%3600/60))+':'+pad2(t%60)+':'+pad2(f);}
 function parseTime(t){t=String(t||'').trim();var m=t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[,.](\d{1,3}))?$/);
   if(m)return (parseInt(m[1]||0)*3600)+(parseInt(m[2])*60)+parseInt(m[3])+(m[4]?parseInt(m[4])/1000:0);
   var x=parseFloat(t);return isNaN(x)?null:x;}
 function parseCues(raw){
   var cues=[],blocks=String(raw||'').split(/\n\s*\n/);
   blocks.forEach(function(b){var m=b.match(/(\d{1,2}:\d{2}(?::\d{2})?)[,.](\d{1,3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?)[,.](\d{1,3})/);
     if(!m)return;
     var text=b.split(/\n/).filter(function(l){return l.indexOf('-->')<0&&!/^\d+$/.test(l.trim())&&l.trim()!=='WEBVTT';}).join(' ').trim();
     if(text)cues.push({start:parseTime(m[1]+'.'+m[2]),end:parseTime(m[3]+'.'+m[4]),text:text});});
   if(cues.length)return {cues:cues,estimated:false};
   var t=0;sentences(raw).forEach(function(sn){var d=Math.max(1.5,words(sn).length/2.5);
     cues.push({start:t,end:t+d,text:sn});t+=d;});
   return {cues:cues,estimated:true};}
 function parseEDL(raw){
   var rows=[];
   lines(raw).forEach(function(l){
     if(/^start/i.test(l))return;
     var m=l.match(/^([\d:.]+)\s*[-–]\s*([\d:.]+)\s*[|,\t]?\s*(.*)$/);
     if(m){var parts=(m[3]||'').split('|').map(function(x){return x.trim();});
       rows.push({start:parseTime(m[1]),end:parseTime(m[2]),label:parts[0]||'Segment',action:parts[1]||''});return;}
     var p=l.split(/[|,\t]/).map(function(x){return x.trim();});
     if(p.length>=2&&parseTime(p[0])!==null&&parseTime(p[1])!==null)
       rows.push({start:parseTime(p[0]),end:parseTime(p[1]),label:p[2]||'Segment',action:p[3]||''});});
   return rows.filter(function(r){return r.start!==null&&r.end!==null&&r.end>r.start;})
     .sort(function(a,b){return a.start-b.start;});}
 function hookScore(t){var sc=0;
   if(/(secret|nobody|never|stop|mistake|truth|galti|koi nahi|ruk|warning|shocking)/i.test(t))sc+=3;
   if(/\d/.test(t))sc+=2;if(t.indexOf('?')>=0)sc+=2;
   if(/(you|aap|tum|your|free|result|proof)/i.test(t))sc+=1;return sc;}
 function overlayOf(t){var kw=keywords(t);var base=kw.length?kw.slice(0,4).join(' '):words(t).slice(0,5).join(' ');
   return base.toUpperCase().slice(0,42);}
 function htmlPage(title,bodyCss,body){return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">'
   +'<meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title>'
   +'<style>body{font-family:system-ui,sans-serif;margin:0;background:#fafafa;color:#171717}'+bodyCss+'</style></head><body>'+body
   +'<footer style="text-align:center;padding:20px;color:#666;font-size:13px">Made with a free tool by <a href="https://alltoolfree.site">Sajidur</a> · Claude AI video editing system: <a href="https://earnwithskill.alltoolfree.site/product/claude-video-editing">get the ebook</a></footer></body></html>';}
 var title='',summary='';
 switch(slug){
 case 'openclaudeeditplan':{
   var sents=sentences(s('transcript')),target=n('duration')||35,style=s('style')||'fast-cut reel';
   var totalWords=words(s('transcript')).length,estDur=totalWords/2.5;
   var scale=estDur>0?target/estDur:1,cur=0;
   var shots=lines(s('screenshotNotes'));
   var segs=sents.map(function(sn,i){
     var dur=Math.max(1.2,words(sn).length/2.5*scale);
     var action=/\?/.test(sn)?'zoom-in punch + question text overlay'
       :/\d/.test(sn)?'number text overlay, scale pop'
       :/(galti|mistake|stop|ruk|never|secret)/i.test(sn)?'hard cut + red/yellow highlight text'
       :i===0?'HOOK: face close-up, big bold text, no intro logo'
       :i===sents.length-1?'CTA end card, follow button animation'
       :(style==='tutorial'?'screen recording / step visual':'jump cut, subtle zoom 105%');
     var seg={start:cur,end:cur+dur,label:i===0?'Hook':i===sents.length-1?'CTA':'Beat '+(i+1),
       action:action,text:sn,shot:shots[i]||''};
     cur+=dur;return seg;});
   metrics.segments=segs.length;metrics.plannedSeconds=Math.round(cur);
   sec('Second-by-second edit plan ('+style+', ~'+Math.round(cur)+'s)',
     segs.map(function(g){return ts(g.start)+'-'+ts(g.end)+'  ['+g.label+'] '+g.action
       +(g.shot?'\n   Shot: '+g.shot:'')+'\n   Say: "'+g.text+'"';}).join('\n'));
   sec('Honest note','Timings are estimated from word count (~2.5 words/sec) scaled to your target duration. Claude makes this plan; execute it in CapCut/Premiere — Claude does not render video.');
   var prompt='You are my video editing director. Topic: '+(s('topic')||'my video')+'. Style: '+style+'. Target: '+target+' seconds.\n'
     +'I am attaching screenshots + this transcript:\n"'+s('transcript')+'"\n'
     +'Give me: 1) second-by-second edit plan (cut, zoom, text overlay, B-roll, SFX per beat), '
     +'2) EDL as CSV with columns start,end,label,action, 3) caption text per beat (max 5 words), '
     +'4) 3 hook improvements for the first 3 seconds. Do not claim you can render the video.';
   sec('Claude prompt (paste with your screenshots)',prompt);
   dl('edit-plan.csv',toCSV([['start','end','label','action','spoken_text','shot']]
     .concat(segs.map(function(g){return [g.start.toFixed(2),g.end.toFixed(2),g.label,g.action,g.text,g.shot];}))),'text/csv');
   dl('edit-plan.json',JSON.stringify({topic:s('topic'),style:style,segments:segs},null,2),'application/json');
   dl('claude-prompt.txt',prompt);
   title='Edit plan ready';summary=segs.length+' beats planned over ~'+Math.round(cur)+'s, with EDL CSV/JSON + Claude prompt.';break;}
 case 'openviralreelblueprint':{
   var vt=s('viralTranscript'),vs=sentences(vt),vw=words(vt).length;
   var estSec=Math.round(vw/2.5),avgSent=vs.length?Math.round(vw/vs.length):0;
   var notes=lines(s('screenshotNotes'));
   var structure=vs.map(function(sn,i){
     var role=i===0?'HOOK':i===vs.length-1?'CTA / payoff':/\?/.test(sn)?'open loop / question':/\d/.test(sn)?'proof / number beat':'value beat';
     return {beat:i+1,role:role,seconds:Math.max(1,Math.round(words(sn).length/2.5)),text:sn,score:hookScore(sn)};});
   metrics.words=vw;metrics.estimatedSeconds=estSec;metrics.beats=structure.length;
   sec('Blueprint (from transcript you pasted — no link scraping)',
     'Estimated length: ~'+estSec+'s · '+vw+' words · avg sentence '+avgSent+' words ('
     +(avgSent<=8?'fast, punchy pace':avgSent<=14?'medium pace':'slow pace — many viral reels are tighter')+')\n'
     +'Hook: "'+(vs[0]||'')+'" (hook score '+hookScore(vs[0]||'')+')\n'
     +(notes.length?'Visual notes you saw:\n'+notes.map(function(x){return '- '+x;}).join('\n'):''));
   sec('Structure map',structure.map(function(b){return 'Beat '+b.beat+' ['+b.role+', ~'+b.seconds+'s] "'+b.text+'"';}).join('\n'));
   var topic=s('yourTopic')||'your topic',niche=s('yourNiche')||'your niche';
   sec('Remake plan for: '+topic,
     structure.map(function(b){return 'Beat '+b.beat+' ('+b.role+', ~'+b.seconds+'s): '
       +(b.role==='HOOK'?'Open with the pain in '+niche+': "'+topic+' me ye galti mat karo" — face close-up, big text.'
         :b.role==='CTA / payoff'?'Payoff + CTA: result dikhao, "Save karo, follow karo '+niche+' tips ke liye."'
         :b.role==='proof / number beat'?'Apna real number/proof dikhao (screenshot/result). Fake number mat lagana.'
         :'Ek point, ek visual. Text overlay: '+overlayOf(topic));}).join('\n'));
   sec('Honest note','This analyses only the transcript/notes you paste. It cannot open Instagram links or fetch view counts. Copy the structure, not the creator\'s words or footage.');
   dl('blueprint.csv',toCSV([['beat','role','seconds','original_text','hook_score']]
     .concat(structure.map(function(b){return [b.beat,b.role,b.seconds,b.text,b.score];}))),'text/csv');
   dl('remake-plan.txt','Topic: '+topic+'\nNiche: '+niche+'\n\n'+structure.map(function(b){return b.beat+'. '+b.role+' (~'+b.seconds+'s)';}).join('\n'));
   title='Blueprint ready';summary=structure.length+' beats mapped from ~'+estSec+'s reel, remake plan for "'+topic+'".';break;}
 case 'openedittoffmpeg':{
   var rows=parseEDL(s('edl')),vf=s('videoFile')||'raw.mp4',fmt=s('format');
   var scale=fmt.indexOf('vertical')>=0?',scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920'
     :fmt.indexOf('horizontal')>=0?',scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080'
     :fmt.indexOf('square')>=0?',scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080':'';
   metrics.segments=rows.length;
   var cmds=rows.map(function(r,i){
     var zoom=/zoom/i.test(r.action)?',scale=iw*1.15:ih*1.15,crop=iw/1.15:ih/1.15':'';
     return '# '+(i+1)+'. '+r.label+(r.action?' — '+r.action:'')
       +'\nffmpeg -ss '+r.start.toFixed(2)+' -to '+r.end.toFixed(2)+' -i "'+vf+'" -vf "fps=30'+scale+zoom+'" -c:v libx264 -c:a aac seg-'+pad2(i+1)+'.mp4';});
   var concat=rows.map(function(r,i){return "file 'seg-"+pad2(i+1)+".mp4'";}).join('\n');
   var all=cmds.join('\n\n')
     +'\n\n# Join all segments\nffmpeg -f concat -safe 0 -i concat.txt -c copy joined.mp4';
   if(s('captionsFile'))all+='\n\n# Burn captions\nffmpeg -i joined.mp4 -vf "subtitles='+s('captionsFile')+':force_style=\'FontSize=28,Bold=1,PrimaryColour=&H00FFFF&\'" -c:a copy final.mp4';
   sec('ffmpeg commands ('+rows.length+' segments, '+fmt+')',all||'No segments parsed. Use format: 0:00-0:03 | Hook | zoom in');
   sec('How to run','1) Save commands as edit.sh (download below). 2) Put '+vf+' in same folder. 3) Run: bash edit.sh (Windows: paste commands in terminal one by one). Zoom segments get a 15% punch-in crop.');
   dl('edit.sh','#!/usr/bin/env bash\nset -e\n'+all+'\n');
   dl('concat.txt',concat);
   dl('ffmpeg-commands.txt',all);
   title='ffmpeg commands ready';summary=rows.length+' segment commands + concat'+(s('captionsFile')?' + caption burn':'')+'.';break;}
 case 'opencaptionstyler':{
   var parsed=parseCues(s('srt')),preset=s('preset'),fs2=n('fontSize')||72;
   var styles={
     'Hormozi Yellow':{primary:'&H00FFFFFF',highlight:'&H0000FFFF',outline:'&H00000000',bold:-1,border:4},
     'MrBeast Pop':{primary:'&H00FFFFFF',highlight:'&H0000FF00',outline:'&H00000000',bold:-1,border:6},
     'Minimal White':{primary:'&H00FFFFFF',highlight:'&H00FFFFFF',outline:'&H00000000',bold:0,border:2},
     'Karaoke Green':{primary:'&H00FFFFFF',highlight:'&H0000FF7F',outline:'&H00000000',bold:-1,border:4}};
   var st=styles[preset]||styles['Hormozi Yellow'];
   var header='[Script Info]\nTitle: Styled Captions\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n'
     +'[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n'
     +'Style: Caption,Arial Black,'+fs2+','+st.primary+','+st.highlight+','+st.outline+',&H64000000,'+st.bold+',0,0,0,100,100,0,0,1,'+st.border+',2,2,60,60,420,1\n\n'
     +'[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
   var events=parsed.cues.map(function(c){
     var ws=words(c.text.toUpperCase());
     var longest=ws.reduce(function(a,w){return w.length>a.length?w:a;},'');
     var text=ws.map(function(w){return w===longest&&preset!=='Minimal White'
       ?'{\\c'+st.highlight+'}'+w+'{\\c'+st.primary+'}':w;}).join(' ');
     return 'Dialogue: 0,'+assTime(c.start)+','+assTime(c.end)+',Caption,,0,0,0,,'+text;});
   metrics.captions=parsed.cues.length;
   sec('Styled captions preview ('+preset+')',
     parsed.cues.slice(0,12).map(function(c){return ts(c.start)+'  '+c.text.toUpperCase();}).join('\n')
     +(parsed.estimated?'\n\nNote: no SRT timestamps found, timing ESTIMATED at 2.5 words/sec.':''));
   sec('Import','Download captions.ass. Premiere/DaVinci import ASS subtitles; CapCut: use SRT import for timing and apply the same font/color manually (CapCut ASS support varies by version — no fake guarantee).');
   dl('captions.ass',header+events.join('\n')+'\n');
   title='Styled captions ready';summary=parsed.cues.length+' captions in '+preset+' style (.ass download).';break;}
 case 'openbrollplanner':{
   var sceneLines=lines(s('script'));if(sceneLines.length<2)sceneLines=sentences(s('script'));
   var style2=s('style'),niche2=s('niche')||'creator';
   var plan=sceneLines.map(function(line,i){
     var shot=/phone|reel|instagram|screen|app|claude|capcut|edit/i.test(line)?'screen recording close-up'
       :/\?/.test(line)?'face cam, direct to camera'
       :/(result|proof|follow|save|comment)/i.test(line)?'result screenshot / CTA card'
       :['hands working close-up','wide desk shot','over-shoulder shot','text card on plain bg'][i%4];
     var kw2=keywords(line).slice(0,3);
     var stock=(kw2.join(' ')||niche2)+' vertical video';
     var aiPrompt='Vertical 9:16, '+style2+', '+line.replace(/[.!?]+$/,'')+', bright natural light, realistic, no text, no watermark';
     return {scene:i+1,line:line,shot:shot,stock:stock,ai:aiPrompt,
       overlay:overlayOf(line)};});
   metrics.scenes=plan.length;
   sec('B-roll shot list ('+plan.length+' scenes)',
     plan.map(function(p){return 'Scene '+p.scene+': "'+p.line+'"\n  Shot: '+p.shot+'\n  Overlay: '+p.overlay
       +'\n  Stock search: '+p.stock+'\n  AI prompt: '+p.ai;}).join('\n'));
   sec('Honest note','Stock keywords are search queries for Pexels/Pixabay — this tool does not fetch or license footage. Check each clip licence before commercial use.');
   dl('broll-plan.csv',toCSV([['scene','script_line','shot','overlay_text','stock_search','ai_prompt']]
     .concat(plan.map(function(p){return [p.scene,p.line,p.shot,p.overlay,p.stock,p.ai];}))),'text/csv');
   title='B-roll plan ready';summary=plan.length+' scenes with shot, stock keywords, AI prompts + CSV.';break;}
 case 'openclaudeeditprompt':{
   var goal=s('goal')||'edit plan',vt2=s('videoType'),dur=n('duration')||35;
   var master='You are an expert short-form video editor and retention strategist.\n'
     +'GOAL: '+goal+'\nVIDEO TYPE: '+vt2+' · TARGET: '+dur+' seconds · TONE: '+s('tone')+'\n'
     +'ASSETS I WILL ATTACH: '+(s('assets')||'transcript + screenshots')+'\n\n'
     +'RULES:\n1) You cannot render video or open links — only plan from what I attach. Say so if something is missing.\n'
     +'2) First 3 seconds = hook. No intro, no logo.\n3) A visual change or text change every 2-3 seconds.\n'
     +'4) Captions: max 5 words per line, Hinglish if I speak Hinglish.\n5) No fake stats, no copied script from any creator.\n\n'
     +'OUTPUT FORMAT (exactly this):\nA) Second-by-second table: time | spoken line | visual | text overlay | transition/SFX\n'
     +'B) EDL CSV block: start,end,label,action\nC) Caption lines list\nD) 3 hook alternatives\nE) QC checklist before export';
   var followups='FOLLOW-UP 1 (tighten): "Upar wale plan ko 20% shorter karo bina value khoye. Kaunsi beats cut hongi, batao."\n\n'
     +'FOLLOW-UP 2 (captions): "Is plan ke liye word-by-word caption text do, har line max 5 words, important word CAPS me."\n\n'
     +'FOLLOW-UP 3 (QC): "Export se pehle check karo: hook 3s me hai? captions safe zone me hain? CTA clear hai? Har point pe haan/na + fix do."';
   sec('Master Claude prompt (copy-paste)',master);
   sec('Follow-up prompts',followups);
   sec('How to use','Claude me screenshots/transcript attach karke master prompt paste karo. Output ka EDL CSV hissa OpenEditToFFmpeg / OpenPremiereXML me daal ke execute karo.');
   dl('claude-edit-prompt.txt',master+'\n\n'+followups);
   dl('claude-edit-prompt.md','# Claude Edit Prompt\n\n```\n'+master+'\n```\n\n'+followups);
   title='Prompt pack ready';summary='Master prompt + 3 follow-ups for '+vt2+' ('+dur+'s), output format locked.';break;}
 case 'openretentionmap':{
   var rs=sentences(s('transcript')),rdur=n('duration')||40;
   var rwords=words(s('transcript')).length,scale2=rwords>0?rdur/(rwords/2.5):1,cur2=0,lastHook=0;
   var risks=[];
   var map=rs.map(function(sn,i){
     var d=Math.max(1,words(sn).length/2.5*scale2),start=cur2;cur2+=d;
     var flags=[];
     if(words(sn).length>18)flags.push('long sentence ('+words(sn).length+' words) — split or add visual change');
     if(/(um|uh|matlab|basically|actually|toh phir)/i.test(sn))flags.push('filler words — cut in edit');
     if(start-lastHook>7&&hookScore(sn)===0)flags.push('no hook/question/number for 7s+ — drop risk');
     if(hookScore(sn)>=2)lastHook=start;
     if(flags.length)risks.push({at:ts(start),flags:flags,text:sn});
     return {start:start,end:cur2,text:sn,flags:flags,score:hookScore(sn)};});
   metrics.sentences=rs.length;metrics.riskPoints=risks.length;
   var kw3=keywords(s('transcript'));
   sec('Retention map (~'+Math.round(cur2)+'s, timing estimated)',
     map.map(function(m){return ts(m.start)+'-'+ts(m.end)+' '+(m.flags.length?'⚠ ':'✓ ')+'"'+m.text.slice(0,110)+'"'
       +(m.flags.length?'\n   '+m.flags.join('; '):'');}).join('\n'));
   sec('Re-hook fixes (use at risk points)',
     risks.map(function(r,i){return (i+1)+'. At '+r.at+': overlay "'+overlayOf(r.text)+'" + zoom punch, ya bolo: "'
       +(kw3[i%Math.max(1,kw3.length)]||'ye point')+' wala part sabse important hai — ruko."';}).join('\n')
     ||'No major risk points. Hook density is healthy.');
   dl('retention-map.csv',toCSV([['start','end','sentence','hook_score','flags']]
     .concat(map.map(function(m){return [m.start.toFixed(1),m.end.toFixed(1),m.text,m.score,m.flags.join('; ')];}))),'text/csv');
   title='Retention map ready';summary=risks.length+' risk point(s) in '+rs.length+' sentences, with re-hook fixes.';break;}
 case 'openeditbrief':{
   var brief=s('messyBrief'),low=brief.toLowerCase();
   var durM=brief.match(/(\d+)\s*(sec|second|minute|min)/i);
   var ctaM=brief.match(/(follow|subscribe|comment|dm|link in bio|buy|order|whatsapp)[^.,]*/i);
   var urlM=brief.match(/https?:\/\/\S+/);
   var has={duration:!!durM,captions:/caption|subtitle/i.test(brief),logo:/logo/i.test(brief),
     music:/music|song|audio/i.test(brief),cta:!!ctaM,reference:!!urlM||/reference|aisa|like this/i.test(brief),
     deadline:!!s('deadline'),rawFootage:/raw|footage|video bhej|drive/i.test(brief)};
   var missing=Object.keys(has).filter(function(k){return !has[k];});
   metrics.missingItems=missing.length;
   var doc='# Editor Brief — '+(s('client')||'Client')+'\n'
     +'Platform: '+s('platform')+' · Deadline: '+(s('deadline')||'confirm karo')+'\n'
     +'Duration: '+(durM?durM[0]:'confirm karo')+'\n'
     +'Captions: '+(has.captions?'yes, big bold':'confirm karo')+'\n'
     +'Logo: '+(has.logo?'yes':'not mentioned')+' · Music: '+(has.music?'mentioned':'confirm karo')+'\n'
     +'CTA: '+(ctaM?ctaM[0]:'confirm karo')+'\nReference: '+(urlM?urlM[0]:'none given')+'\n\n'
     +'Client ke original words:\n"'+brief+'"';
   sec('Clean editor brief',doc);
   sec('Deliverables checklist','☐ Hook first 3s, no intro\n☐ Captions safe zone me\n☐ CTA end card\n☐ Export 1080x1920, captions burned + SRT alag\n☐ Thumbnail/cover text\n☐ 1 revision round included — pehle confirm karo');
   sec('Client se ye confirm karo (missing)',missing.length?missing.map(function(m){
     return '- '+({duration:'Video kitne seconds ki ho?',captions:'Captions chahiye? Hinglish ya English?',
       logo:'Logo lagana hai? File bhejo.',music:'Music konsa? Copyright-free hona chahiye.',
       cta:'End me CTA kya ho — follow, DM, ya buy?',reference:'Koi reference reel/video hai jaisa style chahiye?',
       deadline:'Deadline exact date-time?',rawFootage:'Raw footage kahan hai — Drive link bhejo.'}[m]||m);}).join('\n')
     :'Sab kuch brief me hai. Kaam shuru karo.');
   dl('editor-brief.md',doc+'\n\nMissing to confirm: '+missing.join(', '));
   title='Brief cleaned';summary='Structured brief ready; '+missing.length+' item(s) to confirm with client.';break;}
 case 'openhookeditplan':{
   var hook=s('hookLine')||'Ruko, ye dekho',visual=s('visual'),niche3=s('niche')||'your niche';
   var hookWords=words(hook);
   var chunks=[];for(var i=0;i<hookWords.length;i+=3)chunks.push(hookWords.slice(i,i+3).join(' '));
   var steps=[
     {t:'0.0-0.5s',visual:visual==='face cam'?'Face close-up, eyes camera me, mid-expression freeze nahi — motion se shuru':visual+' full frame, fast push-in',
      text:overlayOf(hook),sfx:'whoosh / record-scratch stop sound'},
     {t:'0.5-1.5s',visual:'Zoom punch 110%, slight head tilt cut',text:(chunks[0]||hook).toUpperCase(),sfx:'pop on text entry'},
     {t:'1.5-2.5s',visual:'Cut to proof/problem visual (screenshot ya result)',text:(chunks[1]||'').toUpperCase()||overlayOf(niche3),sfx:'riser build'},
     {t:'2.5-3.0s',visual:'Back to face, open loop expression',text:'PURA VIDEO DEKHO 👇',sfx:'beat drop into body'}];
   metrics.hookWords=hookWords.length;
   sec('First 3 seconds, frame plan',
     steps.map(function(st){return st.t+'\n  Visual: '+st.visual+'\n  Text: '+st.text+'\n  SFX: '+st.sfx;}).join('\n'));
   sec('Hook check','Hook: "'+hook+'" ('+hookWords.length+' words, score '+hookScore(hook)+')\n'
     +(hookWords.length>12?'⚠ 12 words se lamba hai — 3 sec me bolna mushkil. Chhota karo.\n':'✓ Length theek hai.\n')
     +(/\d/.test(hook)?'✓ Number hai — curiosity strong.\n':'Number add karo to aur strong hoga (jaise "3 steps", "30 din").\n')
     +(/galti|mistake|ruk|stop|secret|never/i.test(hook)?'✓ Pattern-interrupt word hai.':'Pattern-interrupt add karo: Ruko / Galti / Secret / Stop.'));
   dl('hook-plan.csv',toCSV([['time','visual','text_overlay','sfx']]
     .concat(steps.map(function(st){return [st.t,st.visual,st.text,st.sfx];}))),'text/csv');
   title='Hook plan ready';summary='0-3s frame plan for "'+hook.slice(0,50)+'".';break;}
 case 'openscripttoedit':{
   var sceneL=lines(s('script'));if(sceneL.length<2)sceneL=sentences(s('script'));
   var trans=['hard cut','zoom punch','whip pan','jump cut','fade to text card'];
   var scenes2=sceneL.map(function(line,i){
     var clean=line.replace(/^(hook|problem|solution|cta|intro|body)\s*:\s*/i,'');
     return {scene:i+1,line:clean,visual:i===0?'face close-up, big text':/(screen|app|claude|capcut|phone)/i.test(clean)?'screen recording':'face cam + B-roll',
       overlay:overlayOf(clean),transition:i===0?'— (opening)':trans[i%trans.length],
       sfx:i===0?'whoosh':i===sceneL.length-1?'success ding':'pop / click'};});
   metrics.scenes=scenes2.length;
   sec('Editor instructions ('+s('platform')+')',
     scenes2.map(function(sc){return 'Scene '+sc.scene+': "'+sc.line+'"\n  Visual: '+sc.visual
       +'\n  Overlay: '+sc.overlay+'\n  Transition in: '+sc.transition+' · SFX: '+sc.sfx;}).join('\n'));
   sec('Note for editor','Captions Hinglish, max 5 words/line, safe zone ke andar. Har 2-3 sec me visual change. Export 1080x1920.'
     +(s('editorName')?' — '+s('editorName')+', doubt ho to pehle puch lena, guess mat karna.':''));
   dl('edit-instructions.csv',toCSV([['scene','spoken_line','visual','overlay','transition','sfx']]
     .concat(scenes2.map(function(sc){return [sc.scene,sc.line,sc.visual,sc.overlay,sc.transition,sc.sfx];}))),'text/csv');
   dl('edit-instructions.txt',scenes2.map(function(sc){return sc.scene+'. '+sc.line+' | '+sc.visual+' | '+sc.overlay;}).join('\n'));
   title='Instructions ready';summary=scenes2.length+' scenes with visual, overlay, transition, SFX.';break;}
 case 'openpremierexml':{
   var prows=parseEDL(s('edl')),fps=parseInt(s('fps'))||30;
   var vertical=s('resolution').indexOf('vertical')>=0,W=vertical?1080:1920,H=vertical?1920:1080;
   var cursor=0,clips='',markers='';
   prows.forEach(function(r,i){
     var inF=Math.round(r.start*fps),outF=Math.round(r.end*fps),durF=outF-inF;
     clips+='        <clipitem id="clip-'+(i+1)+'"><name>'+esc(r.label)+'</name>'
       +'<start>'+cursor+'</start><end>'+(cursor+durF)+'</end><in>'+inF+'</in><out>'+outF+'</out>'
       +'<file id="file-1"><name>source.mp4</name><pathurl>file://localhost/source.mp4</pathurl></file></clipitem>\n';
     markers+='      <marker><name>'+esc(r.label)+'</name><comment>'+esc(r.action||'')+'</comment>'
       +'<in>'+cursor+'</in><out>'+(cursor+durF)+'</out></marker>\n';
     cursor+=durF;});
   var xml='<?xml version="1.0" encoding="UTF-8"?>\n<xmeml version="5">\n  <sequence id="sequence-1">\n'
     +'    <name>'+esc(s('projectName')||'Claude Edit Plan')+'</name>\n'
     +'    <duration>'+cursor+'</duration>\n'
     +'    <rate><timebase>'+fps+'</timebase><ntsc>FALSE</ntsc></rate>\n'
     +'    <media><video><format><samplecharacteristics><width>'+W+'</width><height>'+H+'</height>'
     +'</samplecharacteristics></format>\n      <track>\n'+clips+'      </track></video></media>\n'
     +markers+'  </sequence>\n</xmeml>\n';
   metrics.clips=prows.length;metrics.totalFrames=cursor;
   sec('Premiere XML timeline',prows.length+' clips, '+fps+'fps, '+W+'x'+H+', total '+(cursor/fps).toFixed(1)+'s.\n'
     +prows.map(function(r,i){return (i+1)+'. '+r.label+' '+ts(r.start)+'-'+ts(r.end)+(r.action?' ('+r.action+')':'');}).join('\n'));
   sec('Import steps','Premiere: File → Import → timeline.xml. Clips "source.mp4" ko point karte hain — apni raw file se relink karo (right-click → Link Media). Markers me har segment ka action note hai.');
   dl('timeline.xml',xml,'application/xml');
   title='Premiere XML ready';summary=prows.length+' clips as importable Premiere timeline + markers.';break;}
 case 'opendavinciedl':{
   var drows=parseEDL(s('edl')),dfps=parseInt(s('fps'))||30,reel=(s('reelName')||'RAW001').toUpperCase().slice(0,8);
   var rec=3600; // record timecode starts 01:00:00:00
   var events=drows.map(function(r,i){
     var dur=r.end-r.start;
     var line=pad2(i+1)+'  '+reel+' V     C        '+tc(r.start,dfps)+' '+tc(r.end,dfps)+' '+tc(rec,dfps)+' '+tc(rec+dur,dfps)
       +'\n* FROM CLIP NAME: '+r.label+(r.action?' — '+r.action:'');
     rec+=dur;return line;});
   var edl='TITLE: Claude Edit Plan\nFCM: NON-DROP FRAME\n\n'+events.join('\n\n')+'\n';
   metrics.events=drows.length;
   sec('DaVinci EDL (CMX3600)',edl);
   sec('Import steps','DaVinci Resolve: File → Import → Timeline → edit.edl select karo, source folder me raw file rakho jiska naam reel se match kare. Marker CSV alag se import ho sakta hai.');
   dl('edit.edl',edl);
   dl('markers.csv',toCSV([['start_timecode','label','action']]
     .concat(drows.map(function(r){return [tc(r.start,dfps),r.label,r.action];}))),'text/csv');
   title='DaVinci EDL ready';summary=drows.length+' events at '+dfps+'fps + marker CSV.';break;}
 case 'openremotionedit':{
   var fps3=Math.max(12,n('fps')||30),style3=s('style');
   var sceneRows=lines(s('scenes')).map(function(l){var p=l.split('|').map(function(x){return x.trim();});
     return {text:p[0]||'',seconds:Math.max(0.5,parseFloat(p[1])||3)};}).filter(function(x){return x.text;});
   var totalF=sceneRows.reduce(function(a,x){return a+Math.round(x.seconds*fps3);},0);
   var bg=style3==='gradient cards'?'linear-gradient(150deg,#7c3aed,#db2777)':style3==='minimal'?'#ffffff':'#000000';
   var fg=style3==='minimal'?'#111111':'#ffffff';
   var from=0,seqs=sceneRows.map(function(sc,i){
     var durF=Math.round(sc.seconds*fps3);
     var code='      <Sequence from={'+from+'} durationInFrames={'+durF+'}>\n'
       +'        <Scene text={'+JSON.stringify(sc.text)+'} />\n      </Sequence>';
     from+=durF;return code;});
   var tsx='import React from "react";\n'
     +'import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from "remotion";\n\n'
     +'const Scene: React.FC<{ text: string }> = ({ text }) => {\n'
     +'  const frame = useCurrentFrame();\n'
     +'  const scale = interpolate(frame, [0, 8], [0.85, 1], { extrapolateRight: "clamp" });\n'
     +'  return (\n    <AbsoluteFill style={{ background: "'+bg+'", justifyContent: "center", alignItems: "center", padding: 80 }}>\n'
     +'      <div style={{ color: "'+fg+'", fontSize: 84, fontWeight: 900, textAlign: "center", transform: `scale(${scale})`, fontFamily: "Arial, sans-serif", lineHeight: 1.15 }}>{text}</div>\n'
     +'    </AbsoluteFill>\n  );\n};\n\n'
     +'export const ClaudeEdit: React.FC = () => (\n  <AbsoluteFill>\n'+seqs.join('\n')+'\n  </AbsoluteFill>\n);\n\n'
     +'// Composition: width 1080, height 1920, fps '+fps3+', durationInFrames '+totalF+'\n';
   metrics.scenes=sceneRows.length;metrics.durationInFrames=totalF;
   sec('Remotion component ('+sceneRows.length+' scenes, '+totalF+' frames @'+fps3+'fps)',tsx);
   sec('Use','Remotion project me ClaudeEdit.tsx rakho, Root me Composition register karo (1080x1920, fps '+fps3+', durationInFrames '+totalF+'), phir npx remotion render.');
   dl('ClaudeEdit.tsx',tsx);
   dl('scenes.json',JSON.stringify({fps:fps3,width:1080,height:1920,durationInFrames:totalF,scenes:sceneRows},null,2),'application/json');
   title='Remotion code ready';summary=sceneRows.length+' scenes → TSX component + scenes JSON.';break;}
 case 'opencapcutplan':{
   var crows=parseEDL(s('edl')),capLines=lines(s('captionsText'));
   metrics.steps=crows.length;
   var steps2=crows.map(function(r,i){
     var action=r.action||'cut';
     var how=/zoom/i.test(action)?'Clip select → Animation → Combo → Zoom In, ya keyframe scale 100→115%'
       :/caption|text/i.test(action)?'Text → Auto captions (Hindi) ya manual text, bold font, yellow highlight'
       :/b-roll/i.test(action)?'Overlay → Add overlay → stock/AI clip, full screen, 0.3s fade'
       :/music|sfx|sound/i.test(action)?'Audio → Sounds → whoosh/pop, volume -18dB'
       :'Split (Ctrl+B) yaha cut karo, faltu hissa delete';
     return {step:i+1,time:ts(r.start)+'-'+ts(r.end),label:r.label,action:action,how:how,
       overlay:capLines[i]||overlayOf(r.label)};});
   sec('CapCut checklist (tick karte jao)',
     steps2.map(function(st){return '☐ '+st.time+' ['+st.label+'] '+st.action+'\n   CapCut: '+st.how+'\n   Overlay text: '+st.overlay;}).join('\n'));
   sec('Honest note','CapCut project file (.draft) generate karna reliable nahi hai — format band hai aur version se toot jata hai. Isliye exact checklist + overlay timing di hai, 5-10 min me reel ban jayegi.');
   dl('capcut-checklist.txt',steps2.map(function(st){return st.time+' '+st.label+': '+st.how+' | Overlay: '+st.overlay;}).join('\n'));
   dl('overlay-timing.csv',toCSV([['start','end','overlay_text']]
     .concat(crows.map(function(r,i){return [r.start.toFixed(2),r.end.toFixed(2),capLines[i]||overlayOf(r.label)];}))),'text/csv');
   title='CapCut plan ready';summary=crows.length+' steps with exact CapCut actions + overlay timings.';break;}
 case 'opensilencecutter':{
   var raw2=s('detectOutput'),total=n('totalDuration')||0,pad=n('padding');
   if(!(pad>=0))pad=0.15;
   var silences=[],starts=[],ends=[];
   var re=/silence_(start|end):\s*([\d.]+)/g,mm;
   while((mm=re.exec(raw2))!==null){if(mm[1]==='start')starts.push(parseFloat(mm[2]));else ends.push(parseFloat(mm[2]));}
   for(var i2=0;i2<starts.length;i2++)silences.push({start:starts[i2],end:ends[i2]!=null?ends[i2]:total});
   if(!total&&silences.length)total=silences[silences.length-1].end+5;
   var keeps=[],cur3=0;
   silences.forEach(function(sil){
     var keepEnd=Math.max(cur3,sil.start+pad);
     if(keepEnd-cur3>0.2)keeps.push({start:cur3,end:keepEnd});
     cur3=Math.max(cur3,sil.end-pad);});
   if(total-cur3>0.2)keeps.push({start:cur3,end:total});
   var keptSec=keeps.reduce(function(a,k){return a+(k.end-k.start);},0);
   metrics.silences=silences.length;metrics.keepSegments=keeps.length;
   metrics.removedSeconds=Math.round((total-keptSec)*10)/10;
   var vf2=s('videoFile')||'raw.mp4';
   var filter=keeps.map(function(k,i){return '[0:v]trim='+k.start.toFixed(2)+':'+k.end.toFixed(2)+',setpts=PTS-STARTPTS[v'+i+'];'
     +'[0:a]atrim='+k.start.toFixed(2)+':'+k.end.toFixed(2)+',asetpts=PTS-STARTPTS[a'+i+']';}).join(';\n')
     +';\n'+keeps.map(function(k,i){return '[v'+i+'][a'+i+']';}).join('')+'concat=n='+keeps.length+':v=1:a=1[outv][outa]';
   var cmd='ffmpeg -i "'+vf2+'" -filter_complex "\n'+filter+'\n" -map "[outv]" -map "[outa]" no-silence.mp4';
   sec('Silence analysis',silences.length+' silence gaps found. Keep '+keeps.length+' speech segments, '
     +'remove ~'+metrics.removedSeconds+'s of '+total+'s (padding '+pad+'s kept around speech).');
   sec('Keep segments',keeps.map(function(k,i){return (i+1)+'. '+ts(k.start)+'-'+ts(k.end)+' ('+(k.end-k.start).toFixed(1)+'s)';}).join('\n'));
   sec('ffmpeg command',cmd);
   sec('silencedetect kaise chalaye','Pehle ye chalao: ffmpeg -i '+vf2+' -af silencedetect=noise=-35dB:d=0.4 -f null - 2>&1 | grep silence — output yaha paste karo.');
   dl('silence-cut.sh','#!/usr/bin/env bash\nset -e\n'+cmd+'\n');
   dl('keep-segments.csv',toCSV([['segment','start','end','duration']]
     .concat(keeps.map(function(k,i){return [i+1,k.start.toFixed(2),k.end.toFixed(2),(k.end-k.start).toFixed(2)];}))),'text/csv');
   title='Silence cut ready';summary=keeps.length+' keep segments, ~'+metrics.removedSeconds+'s silence removed.';break;}
 case 'openwordcaptions':{
   var ws2=words(s('transcript')),per=Math.max(1,Math.min(6,n('wordsPerGroup')||3));
   var groups=[];for(var i=0;i<ws2.length;i+=per)groups.push(ws2.slice(i,i+per));
   var cur4=0,srt='',assEvents=[];
   var hl=s('style').indexOf('green')>=0?'&H0000FF7F':s('style').indexOf('white')>=0?'&H00FFFFFF':'&H0000FFFF';
   groups.forEach(function(g,idx){
     var dur=Math.max(0.6,g.length/2.5);
     srt+=(idx+1)+'\n'+srtTime(cur4)+' --> '+srtTime(cur4+dur)+'\n'+g.join(' ').toUpperCase()+'\n\n';
     var karaoke=g.map(function(w){return '{\\k'+Math.round(dur/g.length*100)+'}'+w.toUpperCase();}).join(' ');
     assEvents.push('Dialogue: 0,'+assTime(cur4)+','+assTime(cur4+dur)+',Caption,,0,0,0,,'+karaoke);
     cur4+=dur;});
   metrics.groups=groups.length;metrics.estimatedSeconds=Math.round(cur4);
   var ass='[Script Info]\nTitle: Word Captions\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n'
     +'[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n'
     +'Style: Caption,Arial Black,72,&H00FFFFFF,'+hl+',&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,4,2,2,60,60,420,1\n\n'
     +'[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'+assEvents.join('\n')+'\n';
   sec('Word caption preview (ESTIMATED timing, ~2.5 words/sec)',
     groups.slice(0,15).map(function(g){return g.join(' ').toUpperCase();}).join('\n')
     +'\n\nTotal ~'+Math.round(cur4)+'s. Real speech speed alag hoti hai — editor me 1-2 frame adjust kar lena. Exact timing chahiye to SRT paste wala tool (OpenCaptionStyler) use karo.');
   dl('word-captions.srt',srt);dl('word-captions.ass',ass);
   title='Word captions ready';summary=groups.length+' caption groups, SRT + karaoke ASS (timing estimated).';break;}
 case 'opencaptionfixer':{
   var parsed2=parseCues(s('srt')),maxChars=n('maxChars')||42,maxCps=n('maxCps')||20;
   var issues={overlap:0,longLine:0,tooFast:0,tooShort:0};
   var cues2=parsed2.cues.map(function(c){return {start:c.start,end:c.end,text:c.text};});
   cues2.sort(function(a,b){return a.start-b.start;});
   for(var i=0;i<cues2.length;i++){
     if(i>0&&cues2[i].start<cues2[i-1].end){issues.overlap++;cues2[i].start=cues2[i-1].end+0.04;}
     if(cues2[i].end-cues2[i].start<0.8){issues.tooShort++;
       var nextStart=i+1<cues2.length?cues2[i+1].start:cues2[i].start+1.2;
       cues2[i].end=Math.min(nextStart-0.04,cues2[i].start+1.2);}
     if(cues2[i].text.length>maxChars*2)issues.longLine++;
     var cps=cues2[i].text.length/Math.max(0.1,cues2[i].end-cues2[i].start);
     if(cps>maxCps)issues.tooFast++;}
   function wrap(t){var ws3=words(t),out=[],line='';
     ws3.forEach(function(w){if((line+' '+w).trim().length>maxChars){out.push(line.trim());line=w;}else line+=' '+w;});
     if(line.trim())out.push(line.trim());return out.slice(0,2).join('\n');}
   var fixed=cues2.map(function(c,idx){return (idx+1)+'\n'+srtTime(c.start)+' --> '+srtTime(c.end)+'\n'+wrap(c.text)+'\n';}).join('\n');
   metrics.captions=cues2.length;metrics.overlapsFixed=issues.overlap;
   sec('Readability report',cues2.length+' captions checked.\n'
     +'Overlaps fixed: '+issues.overlap+'\nToo-short durations extended: '+issues.tooShort
     +'\nLines over '+(maxChars*2)+' chars (wrapped to 2 lines): '+issues.longLine
     +'\nReading speed over '+maxCps+' chars/sec: '+issues.tooFast
     +(issues.tooFast?' — in captions ko split karo ya duration badhao, warna viewers padh nahi payenge.':'')
     +(parsed2.estimated?'\nNote: input me timestamps nahi the, timing estimated hai.':''));
   sec('Fixed SRT preview',fixed.split('\n').slice(0,24).join('\n'));
   dl('captions-fixed.srt',fixed);
   title='Captions fixed';summary=cues2.length+' captions, '+issues.overlap+' overlaps fixed, readability report ready.';break;}
 case 'opentextoverlay':{
   var oLines=lines(s('script'));if(oLines.length<2)oLines=sentences(s('script'));
   var platform=s('platform');
   var safe={ 'Instagram Reel':'Bottom 320px (caption/buttons), top 220px (username), right 120px (like/comment) khali rakho. Text center band me rakho.',
     'YouTube Shorts':'Bottom 300px (title/channel), right 110px buttons. Text upper-center safe hai.',
     'TikTok':'Bottom 340px, right 120px. Text center-left rakho.',
     'YouTube Video':'Bottom 12% subtitle band chhodo, corners me logo-safe area.'}[platform]||'';
   var cur5=0;
   var overlays=oLines.map(function(line,i){
     var dur=Math.max(1.5,words(line).length/2.5);
     var o={start:cur5,end:cur5+dur,text:overlayOf(line),line:line,
       size:overlayOf(line).length<=14?'84px bold':'64px bold',
       pos:i===0?'upper-center (hook)':'center'};
     cur5+=dur;return o;});
   metrics.overlays=overlays.length;
   sec('Overlay plan ('+platform+')',
     overlays.map(function(o){return ts(o.start)+'-'+ts(o.end)+'  "'+o.text+'"  ('+o.size+', '+o.pos+')';}).join('\n'));
   sec('Safe zone — '+platform,safe+'\nFont: Arial Black / Montserrat ExtraBold, white text + black outline ya yellow highlight. Ek overlay = max 5 words.');
   dl('overlay-plan.csv',toCSV([['start','end','overlay_text','font_size','position','spoken_line']]
     .concat(overlays.map(function(o){return [o.start.toFixed(2),o.end.toFixed(2),o.text,o.size,o.pos,o.line];}))),'text/csv');
   title='Overlay plan ready';summary=overlays.length+' overlays with timings + '+platform+' safe-zone guide.';break;}
 case 'opencaptiontranslate':{
   var parsed3=parseCues(s('srt')),target2=s('target');
   var gloss=lines(s('glossary')).map(function(l){var p=l.split('=');return {term:(p[0]||'').trim(),keep:(p[1]||'').trim()};})
     .filter(function(g){return g.term;});
   var chunks=[];for(var i=0;i<parsed3.cues.length;i+=20)chunks.push(parsed3.cues.slice(i,i+20));
   var promptPack=chunks.map(function(chunk,ci){
     var srtChunk=chunk.map(function(c,idx){return (ci*20+idx+1)+'\n'+srtTime(c.start)+' --> '+srtTime(c.end)+'\n'+c.text;}).join('\n\n');
     return '--- PROMPT '+(ci+1)+' of '+chunks.length+' ---\n'
       +'Translate these SRT captions to '+target2+'. Rules:\n'
       +'1) Timestamps aur numbers BILKUL mat badlo. Sirf text translate karo.\n'
       +'2) Har caption max 42 characters per line, max 2 lines.\n'
       +'3) Natural spoken style, bookish translation nahi.\n'
       +(gloss.length?'4) Ye terms aise hi rakho: '+gloss.map(function(g){return g.term+' = '+g.keep;}).join(', ')+'\n':'')
       +'Output sirf SRT do, koi explanation nahi.\n\n'+srtChunk;}).join('\n\n');
   metrics.captions=parsed3.cues.length;metrics.prompts=chunks.length;
   sec('Translation prompt pack ('+chunks.length+' prompt(s), '+target2+')',promptPack);
   sec('Honest note','Ye tool khud translate nahi karta — fake translation se bachne ke liye Claude-ready prompts deta hai jisme timestamps lock hain. Claude ka output .srt save karke import karo.');
   dl('caption-translate-prompts.txt',promptPack);
   dl('glossary.csv',toCSV([['term','keep_as']].concat(gloss.map(function(g){return [g.term,g.keep];}))),'text/csv');
   title='Prompt pack ready';summary=parsed3.cues.length+' captions → '+chunks.length+' Claude prompt(s) for '+target2+', timestamps locked.';break;}
 case 'opencaptionhook':{
   var topic2=s('topic')||'video editing',niche4=s('niche')||'creators',pain=s('pain')||'time waste hota hai';
   var hooks=[
     'Ruko! '+topic2+' me ye galti mat karo 👇',
     'Nobody tells you this about '+topic2+'…',
     '3 din me '+topic2+' seekha, bina course ke',
     pain+'? Ye video tumhare liye hai',
     'Stop scrolling. '+topic2+' ka sach ye hai',
     'Maine 6 mahine waste kiye '+topic2+' me. Tum mat karo',
     'Why does '+topic2+' work for everyone except you?',
     'POV: '+pain+' wali problem khatam',
     '1 minute me samjho '+topic2+' ka pura game',
     topic2+' ke 5 rules jo gurus chhupate hain',
     'Agar '+niche4+' ho to ye save kar lo',
     'Ye '+topic2+' trick 90% logo ko nahi pata',
     'Galti #1 jo '+niche4+' roz karte hain',
     'Free me '+topic2+'? Haan, tareeka ye hai',
     'Result chahiye to pehle ye badlo 👇',
     topic2+': beginner se pro, step by step',
     'Sach batau? '+topic2+' mushkil nahi hai',
     '7 din ye karo, phir result batao',
     'Comment me batao: '+pain+' hota hai kya?',
     'Last slide tak dekho, bonus tip hai 🎁'];
   var scored=hooks.map(function(h){var sc=hookScore(h)+(h.length<=60?2:0)+(/👇|🎁/.test(h)?1:0);
     return {hook:h,score:sc};}).sort(function(a,b){return b.score-a.score;});
   metrics.hooks=scored.length;
   sec('20 caption first-lines, ranked',scored.map(function(h,i){return (i+1)+'. ['+h.score+'] '+h.hook;}).join('\n'));
   sec('Use kaise karein','Top 3 me se ek chuno. First line ke baad line break, phir value, phir CTA (save/comment). Ek hi hook har post pe mat repeat karo.');
   dl('caption-hooks.txt',scored.map(function(h){return h.hook;}).join('\n'));
   title='Hooks ready';summary='20 ranked caption hooks for '+topic2+'.';break;}
 case 'openpodcastclips':{
   var parsed4=parseCues(s('transcript')),target3=Math.max(15,n('clipSeconds')||40);
   var cues4=parsed4.cues;
   var wins=[];
   for(var i=0;i<cues4.length;i++){var j=i,txt='';
     while(j<cues4.length&&(cues4[j].end-cues4[i].start)<target3){txt+=' '+cues4[j].text;j++;}
     if(j===i)j=i+1;
     var speaker=(cues4[i].text.match(/^([A-Za-z ]{2,20}):/)||[])[1]||'';
     wins.push({start:cues4[i].start,end:cues4[j-1].end,text:txt.trim(),
       score:hookScore(txt)+Math.min(3,(j-i)/3),speaker:speaker});}
   wins.sort(function(a,b){return b.score-a.score;});
   var picked=[];
   wins.forEach(function(w){if(picked.length>=8)return;
     if(picked.some(function(p){return w.start<p.end&&w.end>p.start;}))return;picked.push(w);});
   picked.sort(function(a,b){return b.score-a.score;});
   var vf3=s('videoFile')||'podcast.mp4';
   var cmds2=picked.map(function(w,i){return 'ffmpeg -ss '+w.start.toFixed(1)+' -to '+w.end.toFixed(1)
     +' -i "'+vf3+'" -vf "crop=ih*9/16:ih,scale=1080:1920" -c:a copy podcast-clip-'+(i+1)+'.mp4';});
   metrics.clips=picked.length;
   sec('Ranked podcast clips'+(parsed4.estimated?' (timing ESTIMATED — SRT paste karo exact cuts ke liye)':''),
     picked.map(function(w,i){return 'Clip '+(i+1)+' ['+ts(w.start)+'-'+ts(w.end)+', score '+(Math.round(w.score*10)/10)+']'
       +(w.speaker?' Speaker: '+w.speaker:'')+'\n"'+w.text.slice(0,240)+'"';}).join('\n\n'));
   sec('ffmpeg commands (vertical crop included)',cmds2.join('\n'));
   dl('podcast-clip-commands.txt',cmds2.join('\n'));
   dl('podcast-clips.csv',toCSV([['clip','start','end','score','text']]
     .concat(picked.map(function(w,i){return [i+1,w.start.toFixed(1),w.end.toFixed(1),Math.round(w.score*10)/10,w.text];}))),'text/csv');
   title='Podcast clips ready';summary=picked.length+' ranked clips with vertical ffmpeg commands.';break;}
 case 'openyoutubetoshorts':{
   var inputLines=lines(s('input')),niche5=s('niche')||'creator';
   var chapters=inputLines.map(function(l){
     var m=l.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–]?\s*(.+)$/);
     return m?{start:parseTime(m[1]),title:m[2].trim()}:null;}).filter(Boolean);
   var shorts=[];
   if(chapters.length>=2){
     chapters.forEach(function(ch,i){
       var end=i+1<chapters.length?chapters[i+1].start:ch.start+60;
       shorts.push({start:ch.start,end:Math.min(end,ch.start+58),title:ch.title,score:hookScore(ch.title)+2});});
   }else{
     var parsed5=parseCues(s('input'));
     parsed5.cues.forEach(function(c){if(hookScore(c.text)>=3)
       shorts.push({start:c.start,end:Math.min(c.end+30,c.start+55),title:c.text.slice(0,70),score:hookScore(c.text)});});
     if(!shorts.length)parsed5.cues.slice(0,6).forEach(function(c){
       shorts.push({start:c.start,end:c.end+25,title:c.text.slice(0,70),score:1});});}
   shorts.sort(function(a,b){return b.score-a.score;});
   shorts=shorts.slice(0,10);
   metrics.shorts=shorts.length;
   sec('Shorts plan ('+shorts.length+' ideas, ranked)',
     shorts.map(function(sh,i){return 'Short '+(i+1)+' ['+ts(sh.start)+'-'+ts(sh.end)+']\n'
       +'  Title: '+sh.title.slice(0,60)+'\n'
       +'  Hook overlay: '+overlayOf(sh.title)+'\n'
       +'  Caption first line: Ruko! '+sh.title.slice(0,50)+' 👇 Full video channel pe hai.';}).join('\n'));
   sec('Note','Har Short ke end me full video ka CTA rakho. Chapters se bana plan hai to clip exact chapter se shuru karo, pehle 2 sec me hook text lagao.');
   dl('shorts-plan.csv',toCSV([['short','start','end','title','hook_overlay']]
     .concat(shorts.map(function(sh,i){return [i+1,sh.start.toFixed(1),sh.end.toFixed(1),sh.title,overlayOf(sh.title)];}))),'text/csv');
   title='Shorts plan ready';summary=shorts.length+' Shorts ideas with titles, hooks, captions.';break;}
 case 'openlivetoreels':{
   var parsed6=parseCues(s('transcript'));
   var extra=(s('keywords')||'').split(',').map(function(x){return x.trim().toLowerCase();}).filter(Boolean);
   var excite=['announcement','offer','secret','free','winner','congratulations','breaking','launch','discount','last chance','suno','badi khabar'];
   var moments=parsed6.cues.map(function(c){
     var low=c.text.toLowerCase(),sc=hookScore(c.text);
     excite.forEach(function(w){if(low.indexOf(w)>=0)sc+=3;});
     extra.forEach(function(w){if(low.indexOf(w)>=0)sc+=4;});
     if(/\[laughter\]|haha|😂/.test(low))sc+=2;
     return {start:c.start,end:Math.min(c.end+25,c.start+50),text:c.text,score:sc};})
     .filter(function(m){return m.score>=3;})
     .sort(function(a,b){return b.score-a.score;}).slice(0,10);
   metrics.moments=moments.length;
   sec('Highlight moments'+(parsed6.estimated?' (timing ESTIMATED from transcript)':''),
     moments.map(function(m,i){return 'Reel '+(i+1)+' ['+ts(m.start)+'-'+ts(m.end)+', score '+m.score+']\n"'+m.text.slice(0,220)+'"\n  Overlay: '+overlayOf(m.text);}).join('\n\n')
     ||'Koi strong moment nahi mila. Highlight keywords add karke dobara try karo.');
   dl('live-highlights.csv',toCSV([['reel','start','end','score','text']]
     .concat(moments.map(function(m,i){return [i+1,m.start.toFixed(1),m.end.toFixed(1),m.score,m.text];}))),'text/csv');
   title='Highlights ready';summary=moments.length+' clip-worthy moments from the live transcript.';break;}
 case 'openwebinarclips':{
   var parsed7=parseCues(s('transcript')),offer=s('offer')||'our offer',price=n('price');
   var ctaWords=['register','link','offer','price','bonus','seats','limited','join','enroll','discount','aaj hi','last'];
   var teachWords=['step','galti','mistake','framework','system','secret','rule','formula'];
   var reels=parsed7.cues.map(function(c){
     var low=c.text.toLowerCase();
     var isCta=ctaWords.some(function(w){return low.indexOf(w)>=0;});
     var isTeach=teachWords.some(function(w){return low.indexOf(w)>=0;});
     return {start:c.start,end:Math.min(c.end+30,c.start+55),text:c.text,
       type:isCta?'CTA / sales':isTeach?'teaching':'general',
       score:hookScore(c.text)+(isCta?3:0)+(isTeach?2:0)};})
     .filter(function(r){return r.type!=='general'||r.score>=4;})
     .sort(function(a,b){return b.score-a.score;}).slice(0,10);
   metrics.reels=reels.length;
   metrics.ctaMoments=reels.filter(function(r){return r.type==='CTA / sales';}).length;
   sec('Webinar sales reels'+(parsed7.estimated?' (timing ESTIMATED)':''),
     reels.map(function(r,i){return 'Reel '+(i+1)+' ['+r.type+', '+ts(r.start)+'-'+ts(r.end)+']\n"'+r.text.slice(0,220)+'"\n'
       +'  End CTA overlay: '+offer+(price?' — sirf '+money(price):'')+' · Link bio me';}).join('\n\n'));
   sec('Funnel tip','Teaching reels pehle post karo (value), CTA reel beech me. Har reel ke caption me ek hi CTA rakho — comment keyword ya bio link, dono nahi.');
   dl('webinar-reels.csv',toCSV([['reel','type','start','end','text']]
     .concat(reels.map(function(r,i){return [i+1,r.type,r.start.toFixed(1),r.end.toFixed(1),r.text];}))),'text/csv');
   title='Webinar reels ready';summary=reels.length+' reels, '+metrics.ctaMoments+' CTA moments marked.';break;}
 case 'openinterviewclips':{
   var qaLines=lines(s('transcript')),answers=[],curQ='';
   qaLines.forEach(function(l){
     if(/^q[:.)]/i.test(l)||/\?$/.test(l)&&l.length<160)curQ=l.replace(/^q[:.)]\s*/i,'');
     else if(/^a[:.)]/i.test(l)||curQ){answers.push({q:curQ,a:l.replace(/^a[:.)]\s*/i,'')});}});
   if(!answers.length)answers=sentences(s('transcript')).map(function(sn){return {q:'',a:sn};});
   var fillerRe=/\b(um+|uh+|erm|like|basically|actually|matlab|you know|sort of|kind of)\b[,\s]*/gi;
   var totalFillers=0;
   var ranked2=answers.map(function(x){
     var fillers=(x.a.match(fillerRe)||[]).length;totalFillers+=fillers;
     var cleaned=x.a.replace(fillerRe,'').replace(/\s+/g,' ').replace(/\s+([,.!?])/g,'$1').trim();
     cleaned=cleaned.charAt(0).toUpperCase()+cleaned.slice(1);
     return {q:x.q,a:x.a,cleaned:cleaned,fillers:fillers,
       score:hookScore(x.a)+Math.min(4,words(x.a).length/12)};})
     .sort(function(a,b){return b.score-a.score;});
   metrics.answers=ranked2.length;metrics.fillerWords=totalFillers;
   sec('Best answer clips (ranked)',
     ranked2.slice(0,8).map(function(x,i){return 'Clip '+(i+1)+' [score '+(Math.round(x.score*10)/10)+']'
       +(x.q?'\nQ: '+x.q:'')+'\nCleaned answer: "'+x.cleaned.slice(0,280)+'"'
       +(x.fillers?'\nFiller words removed: '+x.fillers:'');}).join('\n\n'));
   sec('Editing note','Filler cuts pe jump-cut zoom (105%) lagao taaki cut natural lage. Question ko text overlay me dikhao, answer face cam pe rakho.');
   dl('cleaned-transcript.txt',ranked2.map(function(x){return (x.q?'Q: '+x.q+'\n':'')+'A: '+x.cleaned;}).join('\n\n'));
   dl('interview-clips.csv',toCSV([['clip','question','cleaned_answer','score','fillers_removed']]
     .concat(ranked2.map(function(x,i){return [i+1,x.q,x.cleaned,Math.round(x.score*10)/10,x.fillers];}))),'text/csv');
   title='Interview clips ready';summary=ranked2.length+' answers ranked, '+totalFillers+' filler words cleaned.';break;}
 case 'openaibrollprompts':{
   var sceneL2=lines(s('scenes')),character=s('character')||'Indian creator, black t-shirt',style4=s('style');
   var prompts=sceneL2.map(function(scene,i){
     var base=character+', '+scene+', '+style4+', vertical 9:16 composition, bright natural light, sharp focus';
     return {scene:i+1,text:scene,
       image:base+', photorealistic detail, no text, no watermark, no extra fingers',
       video:base+', slow push-in camera movement, 4 seconds, smooth motion, no text overlay'};});
   metrics.scenes=prompts.length;
   sec('Character consistency sheet','Character (har prompt me same rakho): '+character
     +'\nStyle: '+style4+'\nSeed/reference image ek hi use karo. Kapde, hairstyle, background tone har scene me same likho — tabhi character consistent lagega.'
     +'\nNegative prompt: blurry, deformed hands, extra fingers, text, watermark, logo, low quality');
   sec('Scene prompts',prompts.map(function(p){return 'Scene '+p.scene+': '+p.text
     +'\n  IMAGE: '+p.image+'\n  VIDEO: '+p.video;}).join('\n'));
   dl('ai-broll-prompts.csv',toCSV([['scene','scene_text','image_prompt','video_prompt']]
     .concat(prompts.map(function(p){return [p.scene,p.text,p.image,p.video];}))),'text/csv');
   dl('ai-broll-prompts.txt',prompts.map(function(p){return 'SCENE '+p.scene+'\nIMAGE: '+p.image+'\nVIDEO: '+p.video;}).join('\n\n'));
   title='AI B-roll prompts ready';summary=prompts.length+' scenes with image + video prompts and consistency sheet.';break;}
 case 'openthumbnailbrief':{
   var title2=s('title')||'My Video',niche6=s('niche')||'creator',emotion=s('emotion');
   var kw4=keywords(title2);
   var threeWord=[(kw4.slice(0,3).join(' ')||title2).toUpperCase(),
     'BINA SEEKHE EDITING','CLAUDE SE EDITING','YE GALTI MAT KARO','SIRF 3 STEPS','RESULT DEKHO 👇']
     .filter(function(x,i,a){return a.indexOf(x)===i;}).slice(0,5);
   var concepts=threeWord.map(function(t,i){
     return {n:i+1,text:t,layout:['Face left ('+emotion+'), text right, arrow to phone screen',
       'Before/after split, red cross vs green tick','Big text center, face bottom-right pointing',
       'Phone mockup center, result screenshot, face corner','Dark bg, yellow text, shocked face close-up'][i%5]};});
   metrics.concepts=concepts.length;
   var body='<main style="max-width:820px;margin:0 auto;padding:32px 20px"><h1>Thumbnail Brief</h1>'
     +'<p><b>Title:</b> '+esc(title2)+'<br><b>Niche:</b> '+esc(niche6)+' · <b>Emotion:</b> '+esc(emotion)+'</p>'
     +concepts.map(function(c){return '<section style="background:#111;color:#fff;border-radius:16px;padding:26px;margin:16px 0">'
       +'<div style="font-size:44px;font-weight:900;color:#facc15">'+esc(c.text)+'</div>'
       +'<p>Concept '+c.n+': '+esc(c.layout)+'</p></section>';}).join('')
     +'<p>Rules: max 3-4 words, mobile pe padhna chahiye, face bada, contrast high, title aur thumbnail same baat repeat na karein.</p></main>';
   sec('Thumbnail concepts',concepts.map(function(c){return 'Concept '+c.n+': "'+c.text+'" — '+c.layout;}).join('\n'));
   sec('Claude critique prompt','Main thumbnail ke 3 options attach kar raha hu. Title: "'+title2+'". '
     +'Har option ko 1-10 rate karo: mobile readability, curiosity, face emotion, contrast. '
     +'Sabse strong chuno aur 3 specific fixes batao. Sirf design feedback do, image generate mat karo.');
   dl('thumbnail-brief.html',htmlPage('Thumbnail Brief — '+title2,'',body),'text/html');
   dl('thumbnail-concepts.txt',concepts.map(function(c){return c.n+'. '+c.text+' — '+c.layout;}).join('\n'));
   title='Thumbnail brief ready';summary=concepts.length+' concepts with 3-word text + HTML brief + Claude critique prompt.';break;}
 case 'openvoiceovertags':{
   var scriptSents=sentences(s('script')),vstyle=s('voiceStyle'),lang=s('language');
   var tagMap={'energetic creator':'[energetic]','calm teacher':'[calm]','storyteller':'[storytelling tone]','sales':'[confident]'};
   var tagged=scriptSents.map(function(sn,i){
     var tag=i===0?(tagMap[vstyle]||'[natural]'):'';
     if(/!/.test(sn)&&i>0)tag='[excited]';
     if(/\?/.test(sn))tag='[curious]';
     if(/(secret|ruk|stop|warning)/i.test(sn))tag='[dramatic pause]';
     return (tag?tag+' ':'')+sn;}).join(' [pause] ');
   var numbers=(s('script').match(/\b\d[\d,]*\b/g)||[]);
   var abbrev=(s('script').match(/\b[A-Z]{2,}\b/g)||[]);
   var pronounce=numbers.map(function(x){return x+' → "'+x+'" ko words me bolo (jaise 30 = tees/thirty, language ke hisaab se)';})
     .concat(abbrev.map(function(x){return x+' → letters alag-alag: '+x.split('').join('-');}));
   metrics.sentences=scriptSents.length;
   sec('ElevenLabs-ready script ('+vstyle+', '+lang+')',tagged);
   sec('Pronunciation list',pronounce.length?pronounce.join('\n'):'Koi number/abbreviation nahi mila.');
   sec('Settings tip','Stability 40-55, Similarity 75+, Style exaggeration '+(vstyle==='energetic creator'?'30-45':'15-25')
     +'. [pause] tags ko ElevenLabs v3 / audio tags support wale model me use karo; purane model me pause ke liye "..." lagao.');
   dl('voiceover-tagged.txt',tagged);
   dl('voiceover-clean.txt',scriptSents.join(' '));
   title='Voiceover script ready';summary=scriptSents.length+' sentences tagged for '+vstyle+' delivery.';break;}
 case 'openaudiocleanup':{
   var issue=s('issue'),platform2=s('platform'),fn=s('fileName')||'raw.mp4';
   var lufs=platform2==='Podcast'?-16:-14;
   var fixes={
     'background noise':['ffmpeg -i "'+fn+'" -af "afftdn=nf=-25" -c:v copy clean.mp4',
       'afftdn spectral noise reduction hai. nf=-25 se shuru karo; awaaz robot jaisi lage to -20 karo.'],
     'echo/room reverb':['ffmpeg -i "'+fn+'" -af "highpass=f=90,afftdn=nf=-20,equalizer=f=300:width_type=o:width=2:g=-4" -c:v copy clean.mp4',
       'Echo pura khatam nahi hota software se — kam hota hai. Asli fix: mic paas rakho, kamre me kapde/parda.'],
     'low volume':['ffmpeg -i "'+fn+'" -af "loudnorm=I='+lufs+':TP=-1.5:LRA=11" -c:v copy clean.mp4',
       'Loudnorm volume ko '+lufs+' LUFS pe le aata hai jo '+platform2+' ke liye sahi hai.'],
     'harsh/bright':['ffmpeg -i "'+fn+'" -af "equalizer=f=6000:width_type=o:width=2:g=-4,equalizer=f=10000:width_type=o:width=2:g=-3,deesser" -c:v copy clean.mp4',
       'Upar ki frequencies kam karne se kaan ko chubhne wali awaaz soft hoti hai.'],
     'electric hum':['ffmpeg -i "'+fn+'" -af "highpass=f=80,equalizer=f=50:width_type=q:width=10:g=-18,equalizer=f=100:width_type=q:width=10:g=-12" -c:v copy clean.mp4',
       'India me mains hum 50Hz pe hota hai. 50 aur 100Hz notch se hum ghatega.'],
     'all-in-one polish':['ffmpeg -i "'+fn+'" -af "highpass=f=80,afftdn=nf=-22,loudnorm=I='+lufs+':TP=-1.5:LRA=11" -c:v copy clean.mp4',
       'Highpass rumble hatata hai, afftdn noise, loudnorm final volume. Ek command me pura polish.']};
   var fix=fixes[issue]||fixes['all-in-one polish'];
   sec('Fix command — '+issue,fix[0]);
   sec('Samjho pehle',fix[1]+'\nTarget loudness: '+lufs+' LUFS ('+platform2+'), true peak -1.5 dB. '
     +'Pehle 10 second pe test karo, phir puri file pe chalao.');
   sec('Check command','ffmpeg -i clean.mp4 -af loudnorm=print_format=json -f null -  (output me input_i dekho, '+lufs+' ke paas hona chahiye)');
   dl('audio-fix.sh','#!/usr/bin/env bash\nset -e\n'+fix[0]+'\n');
   dl('audio-fix.txt',issue+'\n'+fix[0]+'\n'+fix[1]);
   title='Audio fix ready';summary=issue+' fix command + '+lufs+' LUFS target for '+platform2+'.';break;}
 case 'openclientrevision':{
   var fb=lines(s('feedback'));
   var cats=[['captions/text',/caption|text|font|subtitle|spelling/i],
     ['audio/music',/music|audio|sound|volume|loud|voice/i],
     ['color/grade',/color|colour|warm|bright|dark|filter/i],
     ['cuts/timing',/cut|jump|timing|slow|fast|trim|length/i],
     ['logo/branding',/logo|brand|watermark|intro|outro/i],
     ['visual/b-roll',/b-roll|visual|image|video change|zoom/i]];
   var tasks=fb.map(function(line,i){
     var cat='general';cats.forEach(function(c){if(c[1].test(line))cat=c[0];});
     var pri=/urgent|asap|jaldi|turant|abhi/i.test(line)?1:/galat|wrong|mistake|error/i.test(line)?2:3;
     return {n:i+1,task:line,category:cat,priority:pri};})
     .sort(function(a,b){return a.priority-b.priority;});
   metrics.tasks=tasks.length;
   metrics.urgent=tasks.filter(function(t){return t.priority===1;}).length;
   sec('Revision task list (priority order)',
     tasks.map(function(t,i){return (i+1)+'. [P'+t.priority+' · '+t.category+'] '+t.task;}).join('\n'));
   sec('Client ko reply','Hi! Feedback mil gaya, thanks. Maine saare points note kar liye hain'
     +(metrics.urgent?' — urgent wala pehle fix kar raha hu':'')
     +'. Revised version jald bhejta hu. Ek baar saare changes ek saath bhej dijiye taaki revision round waste na ho. — '+(s('editorName')||''));
   sec('Scope note','P1 = urgent, P2 = galti fix, P3 = preference. Agar feedback original brief se bahar hai to pehle politely confirm karo — free revision me sirf brief ke andar ke changes aate hain.');
   dl('revision-tasks.csv',toCSV([['priority','category','task','status']]
     .concat(tasks.map(function(t){return ['P'+t.priority,t.category,t.task,'pending'];}))),'text/csv');
   title='Revision list ready';summary=tasks.length+' tasks sorted, '+metrics.urgent+' urgent, reply drafted.';break;}
 default:
   sec('Unknown tool','This slug has no runner.');title='Unknown tool';summary='No runner for '+slug;
 }
 return {title:title,summary:summary,sections:sections,downloads:downloads,metrics:metrics,
   ebook:{title:'Claude AI Video Editing',url:'https://earnwithskill.alltoolfree.site/product/claude-video-editing',
     message:'Tool ne kaam kar diya. Ab Claude se pura editing system seekh lo'}};
}

function readHist(){try{return JSON.parse(fs.readFileSync(HIST,'utf8'));}catch(e){return[];}}
function saveHist(entry){fs.mkdirSync(DATA,{recursive:true});const h=readHist();h.unshift(entry);
  fs.writeFileSync(HIST,JSON.stringify(h.slice(0,200),null,2));}
function send(res,code,obj){const b=JSON.stringify(obj);res.writeHead(code,{'Content-Type':'application/json'});res.end(b);}
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'||url.pathname==='/index.html'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    return res.end(fs.readFileSync(path.join(__dirname,'index.html'),'utf8'));}
  if(url.pathname==='/api/health')return send(res,200,{ok:true,tool:TOOL.name,slug:TOOL.slug});
  if(url.pathname==='/api/history'&&req.method==='GET')return send(res,200,{history:readHist()});
  if((url.pathname==='/api/run'||url.pathname==='/api/check')&&req.method==='POST'){
    let body='';req.on('data',c=>{body+=c;if(body.length>2e6)req.destroy();});
    req.on('end',()=>{
      let payload;try{payload=JSON.parse(body||'{}');}catch(e){return send(res,400,{error:'Invalid JSON'});}
      const inputs=payload.inputs||{};
      let result;try{result=runTool(TOOL.slug,inputs);}
      catch(e){return send(res,500,{error:'Tool failed: '+String(e.message||e)});}
      const trimmed={};Object.keys(inputs).forEach(k=>{trimmed[k]=String(inputs[k]==null?'':inputs[k]).slice(0,2000);});
      const entry={at:new Date().toISOString(),inputs:trimmed,title:result.title,summary:result.summary};
      saveHist(entry);
      return send(res,200,{tool:TOOL.name,result:result});
    });return;}
  res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Not found'}));
});
server.listen(PORT,()=>console.log(TOOL.name+' running at http://localhost:'+PORT));
