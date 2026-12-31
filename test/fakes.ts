// Stand-in claude, codex and agy programs, so tests use no AI allowance. What they do is read from files beside them.
// drafts: the steps made from the person's words, in turn. turns: what happens each time a step is worked on or checked. talk: what the coordinator answers each time. overall: the same on All projects.
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

// answers the coordinator's form from the plan, a document with a line of text, and checks by passing them
const ANSWER = `function ANSWER(schema,input,plan){if(schema.includes('"decision"'))return{judged:[...input.matchAll(/^(check-\\d+): /gm)].map(m=>({id:m[1],pass:true,reason:'It holds.',quote:''})),decision:schema.includes('"assumed"')?'leave':'approve',option:'A',keep:[],change:'',assumed:'',why:'It answers the question from the file, and it says openly that the data cannot show a cause. The group is small, so the number may change with more schools.',...plan.decide,ms:plan.slow||0};
if(schema.includes('"show_project"')){const p=path.join(here,'o'),n=fs.existsSync(p)?+fs.readFileSync(p,'utf8'):0;fs.writeFileSync(p,String(n+1));return{read:[],say:'Hello.',links:[],show_project:null,show_item:null,...(plan.overall||[{}])[Math.min(n,(plan.overall||[{}]).length-1)]}}
if(schema.includes('"used_by"')){const p=path.join(here,'d'),n=fs.existsSync(p)?+fs.readFileSync(p,'utf8'):0;fs.writeFileSync(p,String(n+1));fs.appendFileSync(path.join(here,'drafts.jsonl'),JSON.stringify(input)+'\\n');const all=plan.drafts||[{}],t=all[Math.min(n,all.length-1)],fresh=!input.includes('THE STEP AS IT IS NOW'),none=Object.fromEntries(['name','goal','checks','opens','worker','checker','waits','format','skill','max_words','max_pages','page'].map(k=>[k,null]));
return{used_by:null,note:'',ms:t.ms,...t,step:{do:'add',id:'x',...none,...(fresh?{name:'Step',goal:input.split('WHAT THE PERSON SAYS ABOUT THE STEP\\n')[1].split('\\n')[0],opens:input.includes('The step must open')?[]:['question']}:{}),...t.step}}}
if(schema.includes('"say"')){const p=path.join(here,'t'),n=fs.existsSync(p)?+fs.readFileSync(p,'utf8'):0;fs.writeFileSync(p,String(n+1));const t=(plan.talk||[{}])[Math.min(n,(plan.talk||[{}]).length-1)];return{read:[],say:'Hello.',start:[],stop:false,show:null,...t,changes:(t.changes||[]).map(c=>({do:'add',name:null,goal:null,checks:null,opens:null,worker:null,checker:null,waits:null,...c}))}}
if(schema.includes('"groups"'))return{groups:plan.groups||[],short:plan.short?[...input.matchAll(/^([A-I])\\. (?=[A-Z])/gm)].map(m=>({letter:m[1],...plan.short})):[]};
if(schema.includes('"ideas"')){const own=process.argv.includes('claude-quick-1')?['Ask the teachers','Use the bus records','Repeat the review']:process.argv[1].includes('codex')?['Compare neighbors','Ask the pupils','Simulate the buses']:['Compare matched schools','Follow one class','Count late arrivals'];const q=path.join(here,'i-'+path.basename(process.argv[1])),n=fs.existsSync(q)?+fs.readFileSync(q,'utf8'):0;fs.writeFileSync(q,String(n+1));if(plan.ideas)own.splice(0,3,...own.slice(n,n+plan.ideas[Math.min(n,plan.ideas.length-1)]));return{ms:plan.slow,question:'Which idea should be studied?',finding:'No study compares schools nearby.',ideas:own.map(name=>({name,what:'Compare attendance before and after the change.',good:'It fills the gap that the review names.',risk:'Six schools are few.'}))}}
if(schema.includes('"must_fix"'))return{summary:'It says that attendance rose.',strengths:['The question is clear.'],must_fix:[{where:'Results',problem:'The groups are small.',fix:'Say so.'}],should_fix:[],questions:[],recommend:'Minor changes, because the limits are missing.'};
if(schema.includes('"recommend"'))return plan.options||{question:'Which schools should be compared?',finding:'Two schools also got new bus routes.',options:[{name:'Leave them out',what:'Compare the other ten.',good:'A fair comparison.',risk:'A smaller group.'},{name:'Keep them',what:'Compare all twelve.',good:'A larger group.',risk:'The buses may explain it.'}],recommend:'A',why:'It is fairer.'};if(schema.includes('"choose"'))return{choose:'A',why:'Buses would confuse the result.'};
if(schema.includes('"papers"'))return{papers:['school start attendance'],web:['advice start times']};if(schema.includes('"pages"'))return{pages:['https://health.example/guide','https://blocked.example/y']};if(schema.includes('"chosen"'))return{chosen:[...input.matchAll(/^source-\\d+$/gm)].map(m=>({id:m[0],why:'It measures attendance.'}))};
if(schema.includes('"short_name"'))return{short_name:plan.named||'Attendance change'};if(schema.includes('"best"'))return{best:'artlands-human-writing',why:'It makes a comparison read like a person wrote it.',others:[{id:'gulucaptain-bestpaper-writing',why:'It would suit a paper.'}]};if(schema.includes('"packages"'))return{runs:'in_trellis',packages:'',says:'It compares the change in both groups.\\nIt takes a few seconds.',program:plan.program,...plan.code};if(schema.includes('"program"')){if(!plan.program)throw new Error('no program');return{program:plan.program,ms:plan.ms}}if(schema.includes('"report"'))return{report:plan.report};
if(schema.includes('"document"'))return{document:plan.document||'Written from text.'};
return{unsupported:[],checks:[...input.matchAll(/^(check-\\d+): /gm)].map(m=>({id:m[1],pass:true,reason:'It holds.',quote:''}))}}
`;
const CLAUDE = `#!/usr/bin/env node
const fs=require('fs'),path=require('path'),here=__dirname,a=process.argv.slice(2),say=(o)=>console.log(JSON.stringify(o));
${ANSWER}const plan=JSON.parse(fs.readFileSync(path.join(here,'claude.json'),'utf8'));
if(a[0]==='--help'){console.log('--restricted --json-schema');process.exit()}
const own=process.env.CLAUDE_CONFIG_DIR,mark=own&&path.join(own,'signed-in');
if(a[0]==='auth'&&a[1]==='status'){console.log(JSON.stringify((own?fs.existsSync(mark):plan.signedIn!==false)?{loggedIn:true,email:own?'own@example.org':'me@example.org',subscriptionType:own?'max':'pro'}:{loggedIn:false}));process.exit()}
if(a[0]==='auth'&&a[1]==='logout'){if(!own)fs.writeFileSync(path.join(here,'SIGNED-OUT-THE-COMPUTER'),'');else if(!plan.stuck)fs.rmSync(mark,{force:true});process.exit()}
if(a[0]==='auth'&&a[1]==='login'){const s=plan.sign||{};if(s.silent){setInterval(()=>{},1e3);return}console.log('Opening browser to sign in');console.log("If it did not open, visit: https://claude.example/oauth?redirect_uri=http%3A%2F%2Flocalhost%3A9 or https://claude.example/oauth?code=true");
const end=()=>{if(!s.fail)fs.writeFileSync(mark,'');process.exit()};if(s.code)process.stdin.once('data',d=>{fs.writeFileSync(path.join(here,'code'),String(d));end()});else if(s.ms!==0)setTimeout(end,s.ms||50);else setInterval(()=>{},1e3);return}
if(a.includes('--input-format')&&!a.includes('--json-schema')){require('readline').createInterface({input:process.stdin}).on('line',l=>{const q=JSON.parse(l);if(q.request.subtype==='get_usage'){if(plan.usage)say({type:'control_response',response:{request_id:q.request_id,response:{rate_limits:plan.usage}}});else process.exit(1);return}say({type:'control_response',response:{request_id:q.request_id,response:{models:[{value:'default',resolvedModel:'claude-test-1'},{value:'t',resolvedModel:'claude-test-1',displayName:'Test 1',supportsEffort:true,supportedEffortLevels:['low','high']},{value:'q',resolvedModel:'claude-quick-1',displayName:'Quick 1',description:'Fastest for quick answers',supportsEffort:true,supportedEffortLevels:['low','medium','high']}]}}})});setInterval(()=>{},1e3);return}
let input=fs.readFileSync(0,'utf8'),pictures=[];if(a.includes('--input-format')){const all=JSON.parse(input).message.content;pictures=all.filter(x=>x.type==='image').map(x=>x.source.media_type+' '+x.source.data.slice(0,8));input=all.at(-1).text}
if(a.includes('--json-schema')){const o=ANSWER(a[a.indexOf('--json-schema')+1],input,plan);fs.appendFileSync(path.join(here,'asked.jsonl'),JSON.stringify({args:a,input,pictures})+'\\n');say({type:'system',subtype:'init',model:a[a.indexOf('--model')+1]});const reply=()=>say({type:'result',is_error:false,structured_output:o});
if(o.waitForPreview){const release=path.join(here,'preview-seen');const timer=setInterval(()=>{if(fs.existsSync(release)){clearInterval(timer);reply()}},30)}
else setTimeout(reply,o.ms||0);return}
const n=fs.existsSync(path.join(here,'n'))?+fs.readFileSync(path.join(here,'n'),'utf8'):0;fs.writeFileSync(path.join(here,'n'),String(n+1));
fs.writeFileSync(path.join(here,'claude-saw-'+n+'.json'),JSON.stringify({args:a,input,cwd:process.cwd(),files:fs.readdirSync('.'),env:Object.keys(process.env)}));
const t=plan.turns[Math.min(n,plan.turns.length-1)];
say({type:'system',subtype:'init',model:t.model||a[a.indexOf('--model')+1]});if(plan.busy)say({type:'system',subtype:'api_retry',attempt:1,error:plan.busy,error_status:529});
if(t.hang){const c=require('child_process').spawn('sleep',['60']);fs.writeFileSync(path.join(here,'pids'),process.pid+' '+c.pid);setInterval(()=>{},1e3);return}
for(const [f,text] of Object.entries(t.write||{})){say({type:'assistant',message:{model:a[a.indexOf('--model')+1],content:[{type:'tool_use',name:'Write',input:{file_path:path.resolve(f)}}]}});fs.writeFileSync(f,text)}
setTimeout(()=>say({type:'result',is_error:!!t.error,result:t.error||'done'}),t.ms||0);
`;
const CODEX = `#!/usr/bin/env node
const fs=require('fs'),path=require('path'),here=__dirname,a=process.argv.slice(2),say=(o)=>console.log(JSON.stringify(o));
${ANSWER}const plan=JSON.parse(fs.readFileSync(path.join(here,'codex.json'),'utf8'));
const own=process.env.CODEX_HOME,mark=own&&path.join(own,'signed-in');if(a[0]==='logout'){if(!own)fs.writeFileSync(path.join(here,'SIGNED-OUT-THE-COMPUTER'),'');else fs.rmSync(mark,{force:true});process.exit()}
if(a[0]==='debug'){console.log(JSON.stringify({models:[{slug:'gpt-test-1',display_name:'Test 1',visibility:'list',priority:1,default_reasoning_level:'low',supported_reasoning_levels:[{effort:'low'},{effort:'high'}]}]}));process.exit()}
if(a[0]==='app-server'){require('readline').createInterface({input:process.stdin}).on('line',l=>{const q=JSON.parse(l);if(q.id===1)say({id:1,result:{}});if(q.method==='account/read')say({id:2,result:{account:(own?fs.existsSync(mark):plan.signedIn!==false)?{type:'chatgpt',email:own?'own@example.org':'me@example.org',planType:'plus'}:null}});if(q.method==='account/login/start'){const s=plan.sign||{};say({id:2,result:{type:'chatgpt',loginId:'l',authUrl:'https://codex.example/oauth'}});setTimeout(()=>{if(!s.fail)fs.writeFileSync(mark,'');say({method:'account/login/completed',params:{loginId:'l',success:!s.fail,error:s.fail||null}})},50)}
if(q.method==='account/rateLimits/read')say(plan.limits?{id:2,result:{accountId:'secret',rateLimits:plan.limits}}:{id:2,error:{message:'no'}})});return}
if(a[0]==='features'){console.log('shell_tool stable true\\nunified_exec stable true\\nfast_mode stable true\\napps stable false');process.exit()}
const input=fs.readFileSync(0,'utf8'),k='c',schema=fs.readFileSync(a[a.indexOf('--output-schema')+1],'utf8');
if(plan.busy)say({type:'error',message:'Reconnecting... 2/5 ('+plan.busy+')'});
if(!schema.includes('"checks":{"type":"array","items":{"type":"object"')||schema.includes('"say"')){const o=ANSWER(schema,input,plan);setTimeout(()=>{say({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(o)}});say({type:'turn.completed',usage:{input_tokens:100,cached_input_tokens:50,output_tokens:23}})},o.ms||0);return}
const n=fs.existsSync(path.join(here,k))?+fs.readFileSync(path.join(here,k),'utf8'):0;fs.writeFileSync(path.join(here,k),String(n+1));
fs.writeFileSync(path.join(here,'codex-saw-'+n+'.json'),JSON.stringify({args:a,input,pictures:a.flatMap((x,i)=>a[i-1]==='-i'?[fs.readFileSync(x).subarray(1,4).toString()]:[])}));
const t=plan.turns[Math.min(n,plan.turns.length-1)];
for(const i of [t.tool||[]].flat())say({type:'item.started',item:typeof i==='string'?{type:i}:i});
if(t.error){say({type:'turn.failed',error:{message:JSON.stringify({error:{message:t.error}})}});process.exit(1)}
const ids=[...input.matchAll(/^(check-\\d+): /gm)].map(m=>m[1]);
setTimeout(()=>{say({type:'item.completed',item:{type:'agent_message',text:JSON.stringify({unsupported:t.unsupported||[],checks:t.checks||ids.map((id,i)=>({id,pass:t.pass?t.pass[i]!==false:true,reason:t.reason||'It holds.',quote:t.quote||''}))})}});say({type:'turn.completed'})},t.ms||0);
`;

const AGY = `#!/usr/bin/env node
const fs=require('fs'),path=require('path'),here=__dirname,a=process.argv.slice(2),home=process.env.HOME,say=(o)=>console.log(JSON.stringify(o)),opt=(n)=>(a.find(x=>x.startsWith('--'+n+'='))||'').slice(n.length+3);
${ANSWER}const plan=JSON.parse(fs.readFileSync(path.join(here,'agy.json'),'utf8')),own=!!process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE,mark=path.join(home,'.gemini/antigravity-cli/antigravity-oauth-token'),ok=own?fs.existsSync(mark):plan.signedIn===true;
if(a[0]==='--help'){console.error(plan.old?'--print':'--settings --json-schema --input-format --no-server');process.exit()}
if(a[0]==='login'&&a[1]==='--status'){if(!ok){console.error("Error: not signed in; run 'agy login' to sign in");process.exit(1)}console.log('Signed in as '+(own?'own':'me')+'@example.org (Google OAuth).');process.exit()}
if(a[0]==='login'){console.log('Open this URL in a browser to sign in with Google:\\n\\n  https://accounts.google.com/o/oauth2/auth?x=1\\n\\nPaste the authorization code (or full callback URL) and press Enter:');process.stdin.once('data',d=>{if(String(d)!=='good\\n'){console.error('Error: token exchange failed');process.exit(1)}fs.mkdirSync(path.dirname(mark),{recursive:true});fs.writeFileSync(mark,'x');process.exit()});return}
if(a[0]==='logout'){if(!own)fs.writeFileSync(path.join(here,'SIGNED-OUT-THE-COMPUTER'),'');else fs.rmSync(mark,{force:true});process.exit()}
if(!ok){console.error('Error: Please sign in');process.exit(1)}
if(a[0]==='models'){console.log('Fetching available models...\\ngemini-t-1-high\\tGemini T1 (High)\\ngemini-t-1-low\\tGemini T1 (Low)\\ngemini-orchestrator\\tOrchestrator (T1)\\nclaude-t-9-medium\\tClaude T 9 (Medium)');process.exit()}
if(a[0]==='usage'){const b=(w,f)=>({window:w,remaining_fraction:f,reset_time:'2099-01-01T00:00:00Z'});say({command:{data:{groups:[{name:'Gemini Models',buckets:[b('weekly',.98),b('5h',.4)]},{name:'Claude and GPT models',buckets:[b('weekly',.7),b('5h',1)]}]}}});process.exit()}
const input=JSON.parse(fs.readFileSync(0,'utf8')).message.content,s=opt('json-schema'),t=plan.turn||{};
fs.appendFileSync(path.join(here,'agy-asked.jsonl'),JSON.stringify({args:a,input,home,links:fs.readdirSync(path.join(home,'Library')),cwd:fs.readdirSync('.'),env:Object.keys(process.env)})+'\\n');
const step=(type,state,tool)=>say({event:'step_update',step_update:{step_type:type,state,...(tool?{tool_name:tool}:{})}});
say({event:'init',init:{model:t.model||opt('model')}});step('user_input','DONE');for(const [type,state,tool] of t.steps||[]){if(type==='error_message'&&t.why)fs.appendFileSync(path.join(home,'.gemini/antigravity-cli/cli.log'),'I1231 12:29:19 777 machine_generate.go:599] Run: attempt 1 failed ('+t.why+'), retrying in 4s\\n');step(type,state,tool)}
if(t.hang)setInterval(()=>{},1e3);else if(t.error)say({event:'result',result:{status:'ERROR',error:t.error}});else say({event:'result',result:{status:'SUCCESS',structured_output:ANSWER(s,input,plan)}});
`;

/** Puts the stand-ins first on the search path of this process, and of any app it starts with the returned settings. */
export function fakes(claude: object, codex: object = { turns: [{}] }, agy: object = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-fakes-'));
  const set = (c: object, x: object = { turns: [{}] }, g: object = {}) => { writeFileSync(join(dir, 'agy.json'), JSON.stringify(g)); writeFileSync(join(dir, 'claude.json'), JSON.stringify(c)); writeFileSync(join(dir, 'codex.json'), JSON.stringify(x)); };
  set(claude, codex, agy);
  for (const [name, code] of [['claude', CLAUDE], ['codex', CODEX], ['agy', AGY]] as const) { writeFileSync(join(dir, name), code); chmodSync(join(dir, name), 0o755); }
  const env = { PATH: [dir, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter), SHELL: '/usr/bin/false', TRELLIS_NO_BROWSER: '1' };
  return { dir, env, set };
}
