// Checks the database rules on the separate test database, which is emptied first. Run: npm run test:db
import pg from 'pg'; import fs from 'node:fs'; import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('..',import.meta.url));
const url=process.env.TEST_DATABASE_URL;
if(!url||new URL(url).pathname!=='/almighty_test'||new URL(url).hostname!=='localhost') throw Error('TEST_DATABASE_URL must be the local almighty_test database');
const client=new pg.Client({connectionString:url}); await client.connect();
const db={query:(s,p)=>client.query(s,p),exec:s=>client.query(s),
 transaction:async f=>{await client.query('begin');try{const r=await f(client);await client.query('commit');return r}catch(e){await client.query('rollback');throw e}}};
await db.exec('drop schema public cascade; create schema public');
console.log((await db.query('select version()')).rows[0].version.slice(0,16));
await db.exec(fs.readFileSync(dir+'/schema.sql','utf8')); await db.exec(fs.readFileSync(dir+'/seed.sql','utf8'));
let ok=0,bad=0; const q=async(s,p)=>(await db.query(s,p)).rows;
const good=async(n,f)=>{try{const r=await f(); if(r===false) throw Error('returned false'); ok++; console.log('ok  ',n)}catch(e){bad++;console.log('FAIL',n,'->',e.message)}};
const no=async(n,re,f)=>{try{await f();bad++;console.log('FAIL',n,'-> was allowed')}catch(e){ if(re.test(e.message)){ok++;console.log('ok  ',n)}else{bad++;console.log('FAIL',n,'-> other error:',e.message)}}};
let c=1000000;
const login=async k=>(await q(`insert into logins(kind,login_name,password_hash) values($1,$2,'x') returning id`,[k,'u'+(++c)]))[0].id;
const place=async(p,s)=>(await q('insert into tree_places(parent_id,side) values($1,$2) returning id',[p,s]))[0].id;
let mob=9000000000;
const member=async(o)=>db.transaction(async t=>{ c++;
  const l=(await t.query(`insert into logins(kind,login_name,password_hash) values('member',$1,'x') returning id`,['alm'+c])).rows[0].id;
  let pl=null; if(o.parent!==undefined) pl=(await t.query('insert into tree_places(parent_id,side) values($1,$2) returning id',[o.parent,o.side??null])).rows[0].id; else pl=o.place;
  return (await t.query(`insert into members(member_code,login_id,sponsor_id,place_id,full_name,date_of_birth,mobile,pan_hash,pan_encrypted,pan_last4,type,orange_at,upgrade_deadline,green_at,red_expires_on)
   values($1,$2,$3,$4,'T','1990-01-01',$5,$6,'\\x00','1234',$7,$8,$9,$10,'2027-01-31') returning id,place_id`,
   ['ALM'+c,l,o.sponsor??null,pl,o.mobile??String(++mob),Buffer.from(o.pan??('p'+c)),o.type??'red',o.type==='orange'?new Date():null,o.type==='orange'?'2027-01-30':null,o.type==='green'?new Date():null])).rows[0]; });

await no('plan with missing values cannot be activated',/check constraint/,()=>q(`update plan_versions set status='active'`));
await q(`update plan_versions set orange_min_paise=50000,week_closes_on=7,red_valid_days=30,orange_upgrade_days=30,tds_bp=200,effective_from='2020-01-01'`);
await q(`update plan_versions set status='active'`);
await no('active plan cannot be edited',/active plan/,()=>q(`update plan_versions set pair_income_paise=1`));
await no('active plan levels cannot be edited',/active plan/,()=>q(`update plan_levels set commission_bp=1`));

const top=await member({parent:null,type:'green'});
const A=await member({parent:top.place_id,side:'L',sponsor:top.id,type:'green'});
const B=await member({parent:top.place_id,side:'R',sponsor:top.id});
await no('same place cannot be taken twice',/unique/,()=>member({parent:top.place_id,side:'L',sponsor:top.id}));
await no('nobody below a Red member',/below a Red/,()=>member({parent:B.place_id,side:'L',sponsor:top.id}));
await no('Red cannot sponsor',/sponsor must be/,()=>member({parent:A.place_id,side:'L',sponsor:B.id}));
await no('only one top place',/unique/,()=>place(null,null));
let cur=A; for(let i=0;i<7;i++) cur=await member({parent:cur.place_id,side:'L',sponsor:top.id,type:'green',pan:'SAMEPAN'});
await no('8th account on one PAN refused',/PAN already has 7/,()=>member({parent:cur.place_id,side:'L',sponsor:top.id,pan:'SAMEPAN'}));
for(let i=0;i<7;i++) cur=await member({parent:cur.place_id,side:'R',sponsor:top.id,type:'green',mobile:'9811111111'});
await no('8th account on one mobile refused',/mobile number already has 7/,()=>member({parent:cur.place_id,side:'R',sponsor:top.id,mobile:'9811111111'}));
await good('expired Red frees the place for a new person',async()=>{ await q(`update members set status='blocked',blocked_reason='red_expired',place_id=null where id=$1`,[B.id]); await member({place:B.place_id,sponsor:top.id,type:'orange'}); });
await no('Green cannot go back to Orange',/cannot go from/,()=>q(`update members set type='orange',green_at=null,orange_at=now(),upgrade_deadline='2027-01-01' where id=$1`,[A.id]));
await no('sponsor cannot be changed',/sponsor cannot be changed/,()=>q(`update members set sponsor_id=$1 where id=$2`,[cur.id,A.id]));
await good('is_in_team true for own team',async()=>(await q('select is_in_team($1,$2) x',[A.place_id,cur.place_id]))[0].x===true);
await good('is_in_team false for others',async()=>(await q('select is_in_team($1,$2) x',[B.place_id,cur.place_id]))[0].x===false);

// The remembered nearest place must match a slow search through the whole tree, after every kind of change.
const slow=async(p,s)=>{ let next=[[p,s]]; while(next.length){ const deeper=[]; for(const [par,sd] of next){
  const r=(await q(`select t.id,m.type from tree_places t left join members m on m.place_id=t.id where t.parent_id=$1 and t.side=$2`,[par,sd]))[0];
  if(!r||!r.type) return [par,sd]; if(r.type!=='red') deeper.push([r.id,'L'],[r.id,'R']); } next=deeper; } return [null,null]; };
const fast=async(p,s)=>{const r=(await q('select parent,on_side from nearest_empty_place($1,$2)',[p,s]))[0];return [r.parent,r.on_side]};
let seed=5; const rnd=n=>{seed=(seed*1103515245+12345)%2147483648;return Math.floor(seed/65536)%n};
await good('nearest empty place is right after 250 random joinings, payments and expiries',async()=>{ const all=[top,A];
  for(let i=0;i<250;i++){ const from=all[rnd(all.length)],sd='LR'[rnd(2)],x=rnd(10);
    const reds=(await q(`select id from members where type='red' and place_id is not null order by id`)).map(r=>r.id);
    if(x<2&&reds.length) await q(`update members set status='blocked',blocked_reason='red_expired',place_id=null where id=$1`,[reds[rnd(reds.length)]]);
    else if(x<5&&reds.length){ const id=reds[rnd(reds.length)]; await q(`update members set type='orange',orange_at=now(),upgrade_deadline='2027-01-30' where id=$1`,[id]); all.push((await q('select id,place_id from members where id=$1',[id]))[0]); }
    else { const [par,s]=await fast(from.place_id,sd); if(par){ const old=(await q('select id from tree_places where parent_id=$1 and side=$2',[par,s]))[0]; await member(old?{place:old.id,sponsor:top.id}:{parent:par,side:s,sponsor:top.id}); } }
    const t=all[rnd(all.length)],w='LR'[rnd(2)],[f,g]=[await fast(t.place_id,w),await slow(t.place_id,w)]; if(String(f)!==String(g)) throw Error(`step ${i}: ${f} instead of ${g}`);
  }
  return (await q(`select count(*)::int n from tree_places t where depth<>coalesce((select depth+1 from tree_places u where u.id=t.parent_id),0)`))[0].n===0; });
await good('nearest empty place is right after joinings at the same moment',async()=>{ const pool=new pg.Pool({connectionString:url,max:12}); let made=0;
  const people=[]; for(let i=0;i<60;i++) people.push([(await login('member')),'ALM'+(++c),String(++mob),Buffer.from('q'+c)]);
  await Promise.all(people.map(async([l,code,mo,pan])=>{ for(let k=0;k<80;k++){ const t=await pool.connect(); try{ await t.query('begin');
      const n=(await t.query(`select parent,on_side from nearest_empty_place($1,'R')`,[top.place_id])).rows[0]; if(!n.parent) throw Error('no place');
      const pl=(await t.query('insert into tree_places(parent_id,side) values($1,$2) on conflict do nothing returning id',[n.parent,n.on_side])).rows[0]?.id??(await t.query('select id from tree_places where parent_id=$1 and side=$2',[n.parent,n.on_side])).rows[0].id;
      await t.query(`insert into members(member_code,login_id,sponsor_id,place_id,full_name,date_of_birth,mobile,pan_hash,pan_encrypted,pan_last4,red_expires_on,type,orange_at,upgrade_deadline) values($1,$2,$3,$4,'T','1990-01-01',$5,$6,'\\x00','1234','2027-01-31','orange',now(),'2027-01-30')`,[code,l,top.id,pl,mo,pan]);
      await t.query('commit'); made++; return; }catch(e){ await t.query('rollback'); if(!['23505','40P01'].includes(e.code)) throw e; }finally{ t.release(); } } }));
  await pool.end(); for(const [pid] of (await q('select place_id from members where place_id is not null and type<>$1',['red'])).map(r=>[r.place_id])) for(const s of 'LR'){ const [f,g]=[await fast(pid,s),await slow(pid,s)]; if(String(f)!==String(g)) throw Error(`${pid}${s}: ${f} instead of ${g}`); }
  return made===60; });

const cust=(await q(`insert into customers(login_id,full_name,mobile) values($1,'C','9822222222') returning id`,[await login('customer')]))[0].id;
await no('member login cannot be used for a customer',/foreign key/,async()=>q(`insert into customers(login_id,full_name,mobile) values($1,'C','9822222223')`,[await login('member')]));
const ord=(k,x)=>q(`insert into orders(order_no,kind,customer_id,member_id,purpose,price_type,items_paise,dp_value_paise,ship_to) values($1,$2,$3,$4,$5,$6,1000,800,'{}') returning id`,['O'+(++c),k,...x]);
await no('retail order at DP refused',/check constraint/,()=>ord('retail',[cust,null,'retail','DP']));
await no('joining at DP refused',/check constraint/,()=>ord('member',[null,A.id,'joining','DP']));
const ro=(await ord('retail',[cust,null,'retail','MRP']))[0].id, mo=(await ord('member',[null,A.id,'repurchase','DP']))[0].id;
await no('retail order cannot be placed by a sponsor',/check constraint/,()=>q(`update orders set placed_by=$2 where id=$1`,[ro,A.id]));
await no('unpaid order cannot be confirmed',/check constraint/,()=>q(`update orders set status='confirmed' where id=$1`,[ro]));
await no('shipping needs a tracking number',/check constraint/,()=>q(`update orders set status='shipped',paid_at=now() where id=$1`,[ro]));
await no('paid member order cannot be cancelled',/check constraint/,()=>q(`update orders set status='cancelled',paid_at=now() where id=$1`,[mo]));
const mk=async(s)=>(await q(`insert into admins(login_id,full_name,email,mobile,is_super) values($1,'A',$2,$2,$3) returning id`,[await login('admin'),'a'+(++c),s]))[0].id;
const s1=await mk(true), a1=await mk(false), a2=await mk(false);
await no('last super admin cannot be turned off',/last super admin/,()=>q(`update admins set is_active=false where id=$1`,[s1]));
await no('member order cannot be returned',/foreign key/,()=>q(`insert into returns(order_id,reason,recorded_by) values($1,'x',$2)`,[mo,a1]));
await good('retail order can be returned',()=>q(`insert into returns(order_id,reason,recorded_by) values($1,'x',$2)`,[ro,a1]));
await q(`insert into payments(order_id,provider_order_id,provider_payment_id,amount_paise,status,confirmed_at) values($1,'p','pay1',1000,'confirmed',now())`,[ro]);
await no('one order cannot be paid twice',/unique/,()=>q(`insert into payments(order_id,provider_order_id,provider_payment_id,amount_paise,status,confirmed_at) values($1,'p','pay2',1000,'confirmed',now())`,[ro]));
const cat=(await q(`insert into categories(slug,name) values('c','{"en":"C"}') returning id`))[0].id;
await no('product without prices cannot be published',/check constraint/,()=>q(`insert into products(code,slug,category_id,name,is_published) values('p','p',$1,'{"en":"P"}',true)`,[cat]));
await no('cannot reserve more than stock',/check constraint/,()=>q(`insert into products(code,slug,category_id,name,stock,reserved) values('p','p',$1,'{"en":"P"}',1,2)`,[cat]));

const wk=(await q(`insert into periods(kind,starts_on,ends_on) values('week','2027-01-04','2027-01-10') returning id`))[0].id;
const ev=(k,m)=>q(`insert into team_events(event_key,kind,place_id,member_id,period_id,period_kind) values($1,'green',$2,$3,$4,'week')`,[k,m.place_id,m.id,wk]);
await ev('green:'+A.id,A); await no('same Green counted once',/unique/,()=>ev('other',A));
await q('update periods set closed_at=now() where id=$1',[wk]);
await no('closed week accepts nothing new',/period is closed/,()=>ev('green:'+top.id,top));
const run=async()=>(await q(`insert into payout_runs(period_id,plan_version_id) values($1,1) returning id`,[wk]))[0].id;
const r1=await run(); await no('one week cannot have two runs',/unique/,run);
await no('same admin cannot check and approve',/check constraint/,()=>q(`update payout_runs set checked_by=$1,approved_by=$1,status='approved' where id=$2`,[a1,r1]));
const wr=(m,v)=>q(`insert into weekly_results(run_id,member_id,left_brought,right_brought,left_new,right_new,total_pairs,pairs,left_carry,right_carry,earned_paise,limit_paise,paid_paise,level_no,tail_completed,nano_achieved) values($1,$2,${v},1,true,false) returning lost_paise`,[r1,m]);
await good('510/500 example: ₹3,70,000 lost',async()=>Number((await wr(top.id,'0,0,510,500,500,500,10,0,50000000,13000000,13000000'))[0].lost_paise)===37000000);
await no('payout above the weekly limit refused',/check constraint/,()=>wr(A.id,'0,0,510,500,500,500,10,0,50000000,13000000,14000000'));
await no('wrong carry forward refused',/check constraint/,()=>wr(A.id,'0,0,3,1,1,1,1,0,100000,13000000,100000'));
const fl5=(f,l,r)=>q(`insert into weekly_results(run_id,member_id,left_brought,right_brought,left_new,right_new,flushed_pairs,total_pairs,pairs,left_carry,right_carry,earned_paise,limit_paise,paid_paise,level_no,tail_completed,nano_achieved) values($1,$2,5,3,0,0,${f},0,0,${l},${r},0,13000000,0,1,false,false)`,[r1,cur.id]);
await no('flushed pairs must come off both sides',/check constraint/,()=>fl5(3,2,3));
await good('Orange after the limit, 5 and 3: 3 pairs flushed, 2 stay',()=>fl5(3,2,0));
const mr=(m,v)=>q(`insert into monthly_results values($1,$2,${v})`,[r1,m]);
await good('₹5,000/₹12,000 example',()=>mr(top.id,'0,0,500000,1200000,500000,0,700000,1,1000,100000,100000,50000,0'));
await good('missed month: commission 0, missed ₹500',()=>mr(A.id,'0,0,500000,1200000,500000,0,700000,1,1000,0,100000,0,50000'));
await no('commission without monthly purchase refused',/check constraint/,()=>mr(cur.id,'0,0,500000,1200000,500000,0,700000,1,1000,0,100000,50000,0'));
const inc=(r)=>q(`insert into incomes(run_id,member_id,kind,income_key,amount_paise,reason) values($1,$2,'sponsor','sponsor:5',50000,'{}')`,[r,top.id]);
await inc(r1); await no('same income cannot be saved twice',/unique/,()=>inc(r1));
await good('rejected run can be prepared again',async()=>{ await q(`update payout_runs set status='rejected',reject_reason='x' where id=$1`,[r1]); await q('update incomes set is_void=true where run_id=$1',[r1]); await inc(await run()); });
await no('levels cannot be saved before approval',/check constraint/,()=>q(`update payout_runs set applied_at=now() where status='preparing'`));
await no('no payout without KYC',/check constraint/,()=>q(`insert into payouts(run_id,member_id,earned_paise,status) values($1,$2,100,'ready')`,[r1,top.id]));
const po=(await q(`insert into payouts(run_id,member_id,earned_paise,status,hold_reason) values($1,$2,100000,'held','kyc') returning id`,[r1,top.id]))[0].id;
await no('payout amounts cannot be changed',/cannot be changed/,()=>q('update payouts set earned_paise=200000 where id=$1',[po]));
const fl=async()=>(await q(`insert into files(storage_key,purpose,is_private,mime_type,size_bytes) values('k'||random(),'kyc',true,'image/jpeg',1) returning id`))[0].id, ff=[await fl(),await fl(),await fl(),await fl()];
const ky=(await q(`insert into kyc_requests(member_id,status,aadhaar_encrypted,aadhaar_last4,bank_holder,bank_name,bank_account_encrypted,bank_account_last4,bank_account_hash,ifsc,pan_file_id,aadhaar_front_file_id,aadhaar_back_file_id,passbook_file_id,nominee_name,nominee_relation,reviewed_by) values($1,'approved','x','1111','T','B','x','2222','x','SBIN0001234',$2,$3,$4,$5,'N','mother',$6) returning id`,[top.id,...ff,a1]))[0].id;
const bf=(await q('insert into bank_files(run_id,file_no,payouts,total_paise,made_by) values($1,1,1,100000,$2) returning id',[r1,a1]))[0].id;
await no('money cannot be sent before the list is approved',/not approved/,()=>q(`update payouts set status='sent',kyc_id=$2,bank_file_id=$3 where id=$1`,[po,ky,bf]));
await no('payout cannot be sent without a bank file',/check constraint/,()=>q(`insert into payouts(run_id,member_id,earned_paise,status,kyc_id) values($1,$2,100,'sent',$3)`,[r1,A.id,ky]));
await no('money added to a later payout cannot be paid again',/later payout/,async()=>{ await q(`update payouts set status='moved' where id=$1`,[po]); await q(`update payouts set status='ready',kyc_id=$2 where id=$1`,[po,ky]); });
await no('one member cannot have two approved KYC',/unique/,()=>q(`insert into kyc_requests(member_id,status,aadhaar_encrypted,aadhaar_last4,bank_holder,bank_name,bank_account_encrypted,bank_account_last4,bank_account_hash,ifsc,pan_file_id,aadhaar_front_file_id,aadhaar_back_file_id,passbook_file_id,nominee_name,nominee_relation,reviewed_by) select member_id,status,aadhaar_encrypted,aadhaar_last4,bank_holder,bank_name,bank_account_encrypted,bank_account_last4,bank_account_hash,ifsc,pan_file_id,aadhaar_front_file_id,aadhaar_back_file_id,passbook_file_id,nominee_name,nominee_relation,reviewed_by from kyc_requests where id=$1`,[ky]));
const la=(await q('select id from ledger_accounts order by id')).map(r=>r.id);
const j=(k,...am)=>db.transaction(async t=>{const i=(await t.query(`insert into ledger_journals(journal_key,description) values($1,'x') returning id`,[k])).rows[0].id; for(const [n,a] of am.entries()) await t.query('insert into ledger_entries(journal_id,account_id,amount_paise) values($1,$2,$3)',[i,la[n],a]);});
await good('balanced ledger entry saved',()=>j('k1',100,-100));
await no('unbalanced ledger entry refused',/not balanced/,()=>j('k2',100,-90));
await no('empty ledger entry refused',/not balanced/,()=>j('k3'));
await no('ledger cannot be edited',/cannot be changed/,()=>q('update ledger_entries set amount_paise=5'));
await q(`insert into audit_log(action,entity) values('x','y')`); await no('audit log cannot be deleted',/cannot be changed/,()=>q('delete from audit_log'));
// master lists, GST and returns
await good('36 states and union territories loaded',async()=>Number((await q('select count(*) n from states'))[0].n)===36);
await q(`insert into pincodes values('380001','Test area','Ahmedabad','24')`);
await no('pincode with an unknown state refused',/foreign key/,()=>q(`insert into pincodes values('380002','A','B','99')`));
await no('product with a GST rate not in the list refused',/foreign key/,()=>q(`insert into products(code,slug,category_id,name,gst_bp) values('g','g',$1,'{"en":"P"}',777)`,[cat]));
await no('product without HSN code cannot be published',/check constraint/,()=>q(`insert into products(code,slug,category_id,name,mrp_paise,dp_paise,gst_bp,is_published) values('h','h',$1,'{"en":"P"}',1000,800,500,true)`,[cat]));
const pr=(await q(`insert into products(code,slug,category_id,name,mrp_paise,dp_paise,gst_bp,hsn_code,is_published) values('ok','ok',$1,'{"en":"P"}',1000,800,500,'3004',true) returning id`,[cat]))[0].id;
const grp=(await q(`insert into product_groups(name,options) values('{"en":"P"}','[{"en":"Flavour"}]') returning id`))[0].id, vr=(code,key)=>q(`insert into products(code,slug,category_id,name,group_id,choices,choice_key) values($1,$1,$2,'{"en":"P"}',$3,'[{"en":"Mango"}]',$4)`,[code,cat,grp,key]);
await good('product with a flavour saved',()=>vr('v1','mango')); await no('the same flavour twice refused',/unique/,()=>vr('v2','mango')); await no('group without a flavour refused',/check constraint/,()=>q(`update products set choices=null where code='v1'`));
await no('gallery photo without a picture refused',/check constraint/,()=>q(`insert into gallery(kind) values('photo')`));
await no('blog post cannot be sent as a newsletter',/check constraint/,()=>q(`insert into articles(kind,slug,title,body,send_email) values('blog','a','{"en":"x"}','{"en":"x"}',true)`));
await no('email without a receiver refused',/check constraint/,()=>q(`insert into sent_messages(template_code,channel,body) values('newsletter','email','x')`));
await no('two delivery charges for the same order value refused',/unique/,async()=>{for(let i=0;i<2;i++) await q('insert into delivery_rates(order_from_paise,charge_paise) values(0,5000)')});
const inv=(o,n,c,s,i)=>q(`insert into invoices(order_id,invoice_no,state_code,taxable_paise,cgst_paise,sgst_paise,igst_paise,seller) values($1,$2,'24',952,$3,$4,$5,'{}')`,[o,n,c,s,i]);
await no('invoice with both kinds of GST refused',/check constraint/,()=>inv(ro,'I1',24,24,48));
await good('same-state invoice saved',()=>inv(ro,'I1',24,24,0));
const item=async o=>(await q(`insert into order_items(order_id,product_id,product_name,quantity,mrp_paise,dp_paise,price_paise,gst_bp,hsn_code) values($1,$2,'{"en":"P"}',1,1000,800,1000,500,'3004') returning id`,[o,pr]))[0].id;
const i1=await item(ro), i2=await item(mo), rt=(await q('select id from returns'))[0].id;
const back=i=>q('insert into return_items(return_id,order_id,order_item_id,quantity,back_to_stock) values($1,$2,$3,1,true)',[rt,ro,i]);
await good('returned product recorded',()=>back(i1));
await no('product from another order cannot be returned',/foreign key/,()=>back(i2));
await no('SMS without an approval number cannot be switched on',/check constraint/,()=>q(`insert into message_templates(code,channel,body,is_active) values('paid','sms','{"en":"x"}',true)`));
await good('switch login is its own permission',()=>q(`insert into admin_permissions(admin_id,module_code,action,granted_by) values($1,'members','switch_login',$2)`,[a1,s1]));
await no('unknown permission refused',/check constraint/,()=>q(`insert into admin_permissions(admin_id,module_code,action,granted_by) values($1,'members','anything',$2)`,[a1,s1]));
await good('4 ready-made roles loaded',async()=>Number((await q('select count(distinct role_id) n from role_permissions'))[0].n)===4);

// two people at the same moment, on two connections
const two=async(n,f)=>{const cs=[0,1].map(()=>new pg.Client({connectionString:url})); await Promise.all(cs.map(x=>x.connect()));
 const out=await Promise.allSettled(cs.map(async(x,i)=>{await x.query('begin');try{await f(x,i);await x.query('select pg_sleep(0.3)');await x.query('commit')}catch(e){await x.query('rollback');throw e}}));
 await Promise.all(cs.map(x=>x.end())); const saved=out.filter(o=>o.status==='fulfilled').length;
 if(saved===1){ok++;console.log('ok  ',n)}else{bad++;console.log('FAIL',n,'-> saved',saved,out.map(o=>o.reason?.message))}};
const free=(await q(`select t.id from tree_places t join members m on m.place_id=t.id and m.type='green' where not exists(select 1 from tree_places c where c.parent_id=t.id) limit 1`))[0].id;
await two('same place taken by two people together: one saved',x=>x.query(`insert into tree_places(parent_id,side) values($1,'L')`,[free]));
let at=cur; for(let i=0;i<6;i++) at=await member({parent:at.place_id,side:'R',sponsor:top.id,type:'green',pan:'RACE'});
await two('accounts 7 and 8 on one PAN together: one saved',async(x,i)=>{const code='ALM'+(9000000+i);
 const l=(await x.query(`insert into logins(kind,login_name,password_hash) values('member',$1,'x') returning id`,[code.toLowerCase()])).rows[0].id;
 const pl=(await x.query('insert into tree_places(parent_id,side) values($1,$2) returning id',[at.place_id,'LR'[i]])).rows[0].id;
 await x.query(`insert into members(member_code,login_id,sponsor_id,place_id,full_name,date_of_birth,mobile,pan_hash,pan_encrypted,pan_last4,red_expires_on) values($1,$2,$3,$4,'T','1990-01-01',$5,$6,'\\x00','1234','2027-01-31')`,[code,l,top.id,pl,'970000000'+i,Buffer.from('RACE')])});
await two('same payment message together: one saved',x=>x.query(`insert into payment_messages(event_id,payload) values('evt1','{}')`));
console.log(`\n${ok} passed, ${bad} failed`); await client.end(); process.exit(bad?1:0);
