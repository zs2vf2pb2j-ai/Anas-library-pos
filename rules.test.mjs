import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,updateDoc,deleteDoc,writeBatch,collection,serverTimestamp as TS} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
import {test,beforeEach,after} from 'node:test';
const [host,port]=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8080').split(':');
const env=await initializeTestEnvironment({projectId:'anas-rules-test',firestore:{rules:readFileSync('../firestore.rules','utf8'),host,port:+port}});
after(()=>env.cleanup());
const C=(uid,prov='anonymous')=>env.authenticatedContext(uid,{firebase:{sign_in_provider:prov}}).firestore();
const OWNER=()=>C('owner','password'),ADMIN=()=>C('dAdmin'),CASH=()=>C('dCash'),STORE=()=>C('dStore'),OFF=()=>C('dOff'),ANON=()=>C('nobody'),STRANGER=()=>C('stranger','password');
const CASHR=()=>C('dCashR');
const POS={dAdmin:'POS1',dCash:'POS2',dStore:'POS3',dCashR:'POS5'};
const st=(uid)=>({by:POS[uid],dev:uid,createdAt:TS()});
beforeEach(async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{const d=c.firestore(),S=(p,v)=>setDoc(doc(d,p),v);
 await S('meta/owner',{uid:'owner',email:'o@x.com',at:1});await S('meta/devcounter',{n:3});await S('meta/counters',{sales:1000});
 await S('devices/dAdmin',{role:'admin',pos:'POS1',label:'',active:true});await S('devices/dCash',{role:'cashier',pos:'POS2',label:'',active:true,perms:{dash:true,pos:true,sales:true,orders:true,cust:true}});await S('devices/dCashR',{role:'cashier',pos:'POS5',label:'',active:true,perms:{pos:true,sales:true,ret:true,cust:true}});
 await S('devices/dStore',{role:'storekeeper',pos:'POS3',label:'',active:true,perms:{dash:true,prods:true,pur:true,adj:true}});await S('devices/dOff',{role:'cashier',pos:'POS4',label:'',active:false});
 await S('products/a',{name:'أ',sku:'a',costPrice:50,sellPrice:70,stock:10,minStock:5,active:true});await S('catalog/a',{name:'أ',price:70,show:true,inStock:true});
 await S('customers/c1',{name:'ع',phone:'1',balance:500});await S('suppliers/s1',{name:'م',phone:'1',balance:300});
 await S('sales/inv1',{invoiceNo:'INV-1001',day:'2026-11-30',items:[{id:'a',name:'أ',qty:2,cost:50,price:70}],subtotal:140,discount:0,total:140,paid:140,remaining:0,customer:'',custId:'',by:'POS2',dev:'dCash'});
 for(let i=0;i<16;i++){await S('products/p'+i,{name:'p'+i,costPrice:5,sellPrice:10,stock:10,active:true});await S('catalog/p'+i,{price:10,show:true,inStock:true})}})});
// ---------- أدوات بناء عمليات كاملة (batch) كما يرسلها التطبيق ----------
const sale=(db,uid,{lines=[{id:'a',q:1,price:70}],disc=0,paid,key='n1',cashType='مبيعات',extra={}}={})=>{const b=writeBatch(db),sub=lines.reduce((a,l)=>a+l.q*l.price,0),total=sub-disc,pd=paid??total;
 b.update(doc(db,'meta/counters'),{sales:1001});
 b.set(doc(db,'sales/'+key),{invoiceNo:'INV-1001',day:'2026-11-30',items:lines.map(l=>({id:l.id,name:'x',qty:l.q,cost:5,price:l.price})),subtotal:sub,discount:disc,total,paid:pd,cashPaid:pd,elecPaid:0,method:'نقدي',remaining:total-pd,customer:'',custId:'',...st(uid),...extra});
 lines.forEach((l,i)=>{const stock=10;b.update(doc(db,'products/'+l.id),{stock:stock-l.q,lastMv:'m'+i,updatedAt:TS()});b.update(doc(db,'catalog/'+l.id),{inStock:true});
  b.set(doc(db,'movements/m'+i),{pid:l.id,name:'x',type:'صرف مبيعات',qty:-l.q,ref:'INV-1001',...st(uid)})});
 if(pd>0)b.set(doc(db,'cash/c1'),{type:cashType,amount:pd,dir:'in',ch:'c',sid:key,ref:'INV-1001',...st(uid)});return b.commit()};
// =================== أ) تسجيل الأجهزة والحساب الرئيسي ===================
test('أ1 مستخدم مجهول لا ينشئ جهازًا بصلاحية مدير',()=>assertFails(setDoc(doc(ANON(),'devices/nobody'),{role:'admin',pos:'POS9',label:'',active:true,createdAt:TS()})));
test('أ2 مستخدم بكلمة مرور (غير الحساب الرئيسي) لا ينشئ جهازًا',()=>assertFails(setDoc(doc(STRANGER(),'devices/x'),{role:'admin',pos:'POS9',label:'',active:true,createdAt:TS()})));
test('أ3 الحساب الرئيسي ينشئ جهازًا',()=>assertSucceeds(setDoc(doc(OWNER(),'devices/new1'),{role:'cashier',pos:'POS5',label:'',active:true,createdAt:TS()})));
test('أ4 الحساب الرئيسي لا ينشئ دورًا غير معرّف',()=>assertFails(setDoc(doc(OWNER(),'devices/new1'),{role:'superadmin',pos:'POS5',label:'',active:true,createdAt:TS()})));
test('أ5 لا يمكن إنشاء/استبدال/تعديل meta/owner بعد وجوده (مجهول أو كلمة مرور أو الحساب نفسه)',async()=>{
 await assertFails(setDoc(doc(ANON(),'meta/owner'),{uid:'nobody',email:'a@a.com',at:1}));
 await assertFails(setDoc(doc(STRANGER(),'meta/owner'),{uid:'stranger',email:'a@a.com',at:1}));
 await assertFails(setDoc(doc(OWNER(),'meta/owner'),{uid:'owner',email:'o@x.com',at:2}));await assertFails(updateDoc(doc(OWNER(),'meta/owner'),{uid:'stranger'}))});
test('أ6 أول حساب رئيسي: ينجح مرة واحدة بكلمة مرور فقط وبمعرّفه هو',async()=>{await env.clearFirestore();
 await assertFails(setDoc(doc(ANON(),'meta/owner'),{uid:'nobody',email:'a@a.com',at:1}));
 await assertFails(setDoc(doc(STRANGER(),'meta/owner'),{uid:'someone-else',email:'a@a.com',at:1}));
 await assertSucceeds(setDoc(doc(STRANGER(),'meta/owner'),{uid:'stranger',email:'a@a.com',at:1}));
 await assertFails(setDoc(doc(C('late','password'),'meta/owner'),{uid:'late',email:'b@b.com',at:1}))});
test('أ7 مسار التسجيل الأول كاملًا (owner + devcounter + device في عملية واحدة)',async()=>{await env.clearFirestore();const db=C('first','password'),b=writeBatch(db);
 b.set(doc(db,'meta/owner'),{uid:'first',email:'f@f.com',at:1});b.set(doc(db,'meta/devcounter'),{n:1});b.set(doc(db,'devices/dFirst'),{role:'admin',pos:'POS1',label:'',active:true,createdAt:TS()});await assertSucceeds(b.commit())});
test('أ8 الكاشير لا يرفع دوره ولا يعدّل غيره؛ المدير يعدّل الآخرين لا نفسه',async()=>{
 await assertFails(updateDoc(doc(CASH(),'devices/dCash'),{role:'admin'}));await assertFails(updateDoc(doc(CASH(),'devices/dStore'),{role:'admin'}));
 await assertFails(setDoc(doc(CASH(),'devices/evil'),{role:'admin',pos:'POS9',label:'',active:true,createdAt:TS()}));
 await assertSucceeds(updateDoc(doc(ADMIN(),'devices/dCash'),{role:'storekeeper',pos:'المكتبة'}));await assertFails(updateDoc(doc(ADMIN(),'devices/dAdmin'),{active:false}))});
test('أ9 جهاز موقوف أو بلا سجل لا يقرأ بيانات؛ العميل يقرأ الكتالوج فقط',async()=>{
 await assertFails(getDoc(doc(OFF(),'products/a')));await assertFails(getDoc(doc(ANON(),'products/a')));await assertFails(getDoc(doc(ANON(),'sales/inv1')));
 await assertSucceeds(getDoc(doc(ANON(),'catalog/a')));await assertSucceeds(getDoc(doc(CASH(),'products/a')))});
test('أ10 إعادة تسجيل جهاز بعد فقدان بياناته: هوية جديدة لا تسجل نفسها؛ المدير فقط، وعداد الأسماء لا يُعاد ضبطه',async()=>{
 await assertFails(setDoc(doc(C('dNew2'),'devices/dNew2'),{role:'cashier',pos:'POS2',label:'',active:true,createdAt:TS()}));
 await assertFails(updateDoc(doc(OWNER(),'meta/devcounter'),{n:1}));
 await assertSucceeds(updateDoc(doc(OWNER(),'meta/devcounter'),{n:4}));});
test('[ثغرة معروفة] أ11 القواعد لا تمنع تكرار اسم POS لجهاز جديد يسجله المدير (التفرد ليس قابلًا للفرض في القواعد)',()=>assertSucceeds(setDoc(doc(OWNER(),'devices/dDup'),{role:'cashier',pos:'POS2',label:'',active:true,createdAt:TS()})));
// =================== ب) محاولات التلاعب ===================
test('ب1 بيع سليم من كاشير ينجح (فاتورة + حركة + مخزون + نقدية + عدّاد)',()=>assertSucceeds(sale(CASH(),'dCash')));
test('[ثغرة معروفة] ب2 تغيير سعر المنتج داخل طلب البيع (سعر 1 بدل 70) يُقبل — لا يُمنع بدون خادم',()=>assertSucceeds(sale(CASH(),'dCash',{lines:[{id:'a',q:1,price:1}]})));
test('ب3 مرتجع بلا فاتورة أصلية يُرفض، ومع فاتورة حقيقية وتحديث الكميات المرتجعة ينجح',async()=>{
 const ret=(db,saleId,upd,key='r1')=>{const b=writeBatch(db);if(upd)b.update(doc(db,'sales/inv1'),{returned:{a:1},remaining:0});
  b.set(doc(db,'returns/'+key),{saleId,invoiceNo:'INV-1001',items:[{id:'a',qty:1,price:70,cost:50}],value:70,cashOut:70,day:'2026-11-30',...st('dCashR')});
  b.update(doc(db,'products/a'),{stock:11,lastMv:'mr',updatedAt:TS()});b.set(doc(db,'movements/mr'),{pid:'a',name:'x',type:'مرتجع مبيعات',qty:1,ref:'INV-1001',...st('dCashR')});
  b.set(doc(db,'cash/cr'),{type:'مرتجع',amount:70,dir:'out',rid:key,ref:'INV-1001',...st('dCashR')});return b.commit()};
 await assertFails(ret(CASHR(),'ghost',false));await assertFails(ret(CASHR(),'inv1',false));await assertSucceeds(ret(CASHR(),'inv1',true))});
test('ب4 تحصيل بلا مديونية حقيقية: تعديل مباشر للرصيد يُرفض، والتحصيل الصحيح ينجح، وما زاد على الدين يُرفض',async()=>{
 const col=(db,amt,withCash=true,withLg=true)=>{const b=writeBatch(db);b.update(doc(db,'customers/c1'),{balance:500+amt,lastLg:'l1'});
  if(withLg)b.set(doc(db,'ledger/l1'),{party:'c',pid:'c1',type:'تحصيل',amount:amt,ref:'',day:'2026-11-30',...st('dCash')});
  if(withCash)b.set(doc(db,'cash/k1'),{type:'تحصيل عميل',amount:-amt,dir:'in',lg:'l1',ref:'ع',...st('dCash')});return b.commit()};
 await assertFails(updateDoc(doc(CASH(),'customers/c1'),{balance:0}));await assertSucceeds(col(CASH(),-200));
 await assertFails(col(CASH(),-600));  // يجعل الرصيد سالبًا
 await assertFails(setDoc(doc(CASH(),'cash/solo'),{type:'تحصيل عميل',amount:100,dir:'in',lg:'none',ref:'ع',...st('dCash')}))});
test('[ثغرة معروفة] ب5 كاشير يصفّر دين عميل بقيد دفتر مطابق دون أي نقدية داخلة (لا يُمنع بدون ربط بخادم/إيصال)',async()=>{
 const b=writeBatch(CASH());b.update(doc(CASH(),'customers/c1'),{balance:0,lastLg:'l1'});b.set(doc(CASH(),'ledger/l1'),{party:'c',pid:'c1',type:'تحصيل',amount:-500,ref:'',day:'2026-11-30',...st('dCash')});await assertSucceeds(b.commit())});
test('ب6 تعديل رصيد عميل/مورد مباشرةً: يُرفض للكاشير وأمين المخزن، ويُقبل للمدير فقط',async()=>{
 await assertFails(updateDoc(doc(CASH(),'customers/c1'),{balance:1}));await assertFails(updateDoc(doc(STORE(),'suppliers/s1'),{balance:1}));
 await assertFails(updateDoc(doc(STORE(),'customers/c1'),{balance:1}));await assertSucceeds(updateDoc(doc(ADMIN(),'customers/c1'),{balance:1}))});
test('ب7 زيادة المخزون دون حركة صحيحة: مباشرة أو بحركة ناقصة/بفرق خاطئ/بنوع غير مسموح للكاشير',async()=>{
 await assertFails(updateDoc(doc(CASH(),'products/a'),{stock:110}));await assertFails(updateDoc(doc(STORE(),'products/a'),{stock:110}));
 const mv=(db,uid,type,qty,newStock)=>{const b=writeBatch(db);b.update(doc(db,'products/a'),{stock:newStock,lastMv:'m',updatedAt:TS()});b.set(doc(db,'movements/m'),{pid:'a',name:'x',type,qty,ref:'t',...st(uid)});return b.commit()};
 await assertFails(mv(CASH(),'dCash','تسوية',100,110));await assertFails(mv(CASH(),'dCash','مرتجع مبيعات',5,110));
 await assertSucceeds(mv(STORE(),'dStore','تسوية',100,110));});
test('[ثغرة معروفة] ب8 كاشير يؤلف حركة «مرتجع مبيعات» بلا مرتجع فعلي ليزيد المخزون (الحركة مرتبطة بجهازه لكنها مقبولة)',async()=>{
 const b=writeBatch(CASH());b.update(doc(CASH(),'products/a'),{stock:110,lastMv:'m',updatedAt:TS()});b.set(doc(CASH(),'movements/m'),{pid:'a',name:'x',type:'مرتجع مبيعات',qty:100,ref:'t',...st('dCash')});await assertSucceeds(b.commit())});
test('ب9 فاتورة بـ15 صنفًا تُقبل (حد عمليات الوصول)، و16 تُرفض',async()=>{
 const L=n=>Array.from({length:n},(_,i)=>({id:'p'+i,q:1,price:10}));await assertSucceeds(sale(CASH(),'dCash',{lines:L(15)}));await env.clearFirestore();});
test('ب10 فاتورة بـ16 صنفًا تُرفض',async()=>assertFails(sale(CASH(),'dCash',{lines:Array.from({length:16},(_,i)=>({id:'p'+i,q:1,price:10}))})));
test('ب11 نقدية: خروج «مصروف» ومبلغ سالب ومرتجع بلا مستند يُرفض للكاشير',async()=>{
 await assertFails(setDoc(doc(CASH(),'cash/z1'),{type:'مصروف',amount:500,dir:'out',ref:'x',...st('dCash')}));
 await assertFails(setDoc(doc(CASH(),'cash/z2'),{type:'مبيعات',amount:-5,dir:'in',sid:'inv1',ref:'x',...st('dCash')}));
 await assertFails(setDoc(doc(CASH(),'cash/z3'),{type:'مرتجع',amount:500,dir:'out',rid:'nothing',ref:'x',...st('dCash')}))});
test('ب12 فاتورة: خصم من الكاشير، مدفوع سالب، اسم نقطة بيع مزوّر، جهاز آخر — كلها تُرفض',async()=>{
 await assertFails(sale(CASH(),'dCash',{disc:10}));await assertFails(sale(CASH(),'dCash',{paid:-20}));
 await assertFails(sale(CASH(),'dCash',{extra:{by:'POS1'}}));await assertFails(sale(CASH(),'dCash',{extra:{dev:'dAdmin'}}))});
test('ب13 الكاشير لا يغيّر الإعدادات ولا يقرأ السجل ولا النقدية ولا يكمل طلبًا بلا فاتورة',async()=>{
 await assertFails(setDoc(doc(CASH(),'settings/main'),{name:'x'}));await assertFails(getDoc(doc(CASH(),'audit/x')));await assertFails(getDoc(doc(CASH(),'cash/c1')));
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'orders/'+'a'.repeat(24)),{status:'مقبول',name:'x',phone:'1',items:[],estimate:5}));
 await assertFails(updateDoc(doc(CASH(),'orders/'+'a'.repeat(24)),{status:'مكتمل',invoiceNo:'INV-1',by:'POS2',dev:'dCash',updatedAt:TS()}))});
test('ب14 طلب خارجي: العميل ينشئ بكود صالح فقط ولا يعدّله',async()=>{
 const o={name:'ع',phone:'0100',method:'توصيل',address:'x',notes:'',items:[{id:'a',name:'أ',qty:1,price:70}],estimate:70,status:'جديد',day:'2026-11-30',createdAt:TS()};
 await assertSucceeds(setDoc(doc(ANON(),'orders/'+'b'.repeat(24)),o));await assertFails(setDoc(doc(ANON(),'orders/short'),o));
 await assertFails(updateDoc(doc(ANON(),'orders/'+'b'.repeat(24)),{status:'مكتمل'}))});

// =================== ج) الصلاحيات التفصيلية وإعادة الربط (المرحلة 3) ===================
test('ج1 الخصم يلزمه تفويض: يُرفض للكاشير، ثم يُقبل بعد أن يمنحه المدير صلاحية disc',async()=>{
 await assertFails(sale(CASH(),'dCash',{disc:10}));
 await assertSucceeds(updateDoc(doc(ADMIN(),'devices/dCash'),{perms:{dash:true,pos:true,sales:true,orders:true,cust:true,disc:true}}));
 await assertSucceeds(sale(CASH(),'dCash',{disc:10}))});
test('ج2 البيع الآجل (متبقٍ > 0) بلا صلاحية credit يُرفض',()=>assertFails(sale(CASH(),'dCash',{paid:10})));
test('ج3 المرتجعات بلا صلاحية ret تُرفض (تعديل كميات الفاتورة المرتجعة)',()=>assertFails(updateDoc(doc(CASH(),'sales/inv1'),{returned:{a:1},remaining:0})));
test('ج4 تعديل الصلاحيات للمدير فقط وبمفاتيح معروفة فقط، ولا يعدّل جهازه بنفسه',async()=>{
 await assertFails(updateDoc(doc(CASH(),'devices/dCash'),{perms:{disc:true}}));await assertFails(updateDoc(doc(CASH(),'devices/dCashR'),{perms:{disc:true}}));
 await assertFails(updateDoc(doc(ADMIN(),'devices/dCash'),{perms:{root:true}}));await assertSucceeds(updateDoc(doc(ADMIN(),'devices/dCash'),{perms:{pos:true}}));
 await assertFails(updateDoc(doc(ADMIN(),'devices/dAdmin'),{perms:{pos:true}}))});
test('ج5 تسوية المخزون تلزمها صلاحية adj: تُسحب فتُرفض',async()=>{
 const adj=()=>{const db=STORE(),b=writeBatch(db);b.update(doc(db,'products/a'),{stock:12,lastMv:'m',updatedAt:TS()});b.set(doc(db,'movements/m'),{pid:'a',name:'x',type:'تسوية',qty:2,ref:'جرد',...st('dStore')});return b.commit()};
 await assertSucceeds(adj());await assertSucceeds(updateDoc(doc(ADMIN(),'devices/dStore'),{perms:{prods:true,pur:true}}));
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'products/a'),{stock:10}));await assertFails(adj())});
test('ج6 صلاحيات القراءة: كاشير لا يقرأ المشتريات ولا الموردين؛ أمين مخزن لا يقرأ العملاء ولا الفواتير',async()=>{
 await assertFails(getDoc(doc(CASH(),'purchases/x')));await assertFails(getDoc(doc(CASH(),'suppliers/s1')));
 await assertFails(getDoc(doc(STORE(),'customers/c1')));await assertFails(getDoc(doc(STORE(),'sales/inv1')));await assertSucceeds(getDoc(doc(CASH(),'sales/inv1')))});
test('ج7 إعادة ربط جهاز مفقود: تنجح فقط بإيقاف القديم في العملية نفسها وبالاسم نفسه؛ ولا يعيد المدير تفعيل القديم',async()=>{
 const nd=(over={})=>({role:'cashier',pos:'POS2',label:'',active:true,perms:{pos:true},replaces:'dCash',createdAt:TS(),...over});
 await assertFails(setDoc(doc(OWNER(),'devices/dNew'),nd()));                       // بدون إيقاف القديم
 await assertFails(setDoc(doc(C('dNew'),'devices/dNew'),nd()));                     // الجهاز لا يسجل نفسه
 const go=(over)=>{const db=OWNER(),b=writeBatch(db);b.set(doc(db,'devices/dNew'),nd(over));b.update(doc(db,'devices/dCash'),{active:false,replacedBy:'dNew'});return b.commit()};
 await assertFails(go({pos:'POS99'}));await assertSucceeds(go());
 await assertFails(updateDoc(doc(ADMIN(),'devices/dCash'),{active:true}))});

// =================== د) المرحلة 4-أ: الباركود والوحدات والأرصدة الافتتاحية ===================
test('د1 فهرس الباركود: ينشأ مرة واحدة ولا يُستبدل بمنتج آخر، ولا يكتبه الكاشير، ويُحذف ثم يُعاد إنشاؤه بصلاحية المنتجات',async()=>{
 await assertSucceeds(setDoc(doc(STORE(),'barcodes/1234567'),{pid:'a'}));
 await assertFails(setDoc(doc(STORE(),'barcodes/1234567'),{pid:'p1'}));
 await assertFails(setDoc(doc(CASH(),'barcodes/777'),{pid:'a'}));
 await assertSucceeds(deleteDoc(doc(STORE(),'barcodes/1234567')));await assertSucceeds(setDoc(doc(STORE(),'barcodes/1234567'),{pid:'p1'}))});
test('د2 رصيد افتتاحي لعميل/مورد: للمدير فقط ويلزمه قيد دفتر بالمبلغ نفسه',async()=>{
 const mk=(db,uid,col,id,bal,lgAmt,party)=>{const b=writeBatch(db);b.set(doc(db,col+'/'+id),{name:'ن',phone:'1',balance:bal,lastLg:'lg1',createdAt:TS()});
  b.set(doc(db,'ledger/lg1'),{party,pid:id,type:'رصيد افتتاحي',amount:lgAmt,ref:'',day:'2026-11-30',...st(uid)});return b.commit()};
 await assertSucceeds(mk(ADMIN(),'dAdmin','customers','cNew',100,100,'c'));await assertFails(mk(ADMIN(),'dAdmin','customers','cNew2',100,90,'c'));
 await assertFails(mk(CASH(),'dCash','customers','cNew3',100,100,'c'));await assertSucceeds(mk(ADMIN(),'dAdmin','suppliers','sNew',50,50,'s'));
 await assertFails(setDoc(doc(STORE(),'suppliers/sX'),{name:'ن',phone:'1',balance:0,createdAt:TS()}))});
test('د3 كميات كسرية (المتر): فرق الرصيد والحركة يُقبل بالتسامح 0.0005 ويُرفض إن اختلف',async()=>{
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'products/m'),{name:'م',sku:'m',unit:'متر',costPrice:5,sellPrice:10,stock:10.3,active:true}));
 const mv=(stock,qty)=>{const db=CASH(),b=writeBatch(db);b.update(doc(db,'products/m'),{stock,lastMv:'mm',updatedAt:TS()});b.set(doc(db,'movements/mm'),{pid:'m',name:'x',type:'صرف مبيعات',qty,ref:'t',...st('dCash')});return b.commit()};
 await assertFails(mv(10.1,-0.1));await assertSucceeds(mv(10.2,-0.1))});
test('د4 رصيد افتتاحي للخزينة: للمدير فقط',async()=>{
 await assertSucceeds(setDoc(doc(ADMIN(),'cash/open1'),{type:'رصيد افتتاحي',amount:1000,dir:'in',ref:'افتتاحي',...st('dAdmin')}));
 await assertFails(setDoc(doc(CASH(),'cash/open2'),{type:'رصيد افتتاحي',amount:1000,dir:'in',ref:'افتتاحي',...st('dCash')}))});

// =================== هـ) المرحلة 4-ب: طرق الدفع ومرتجعات المشتريات ===================
test('هـ1 دفع مختلط: قيدا النقدية والإلكتروني مربوطان بمبلغي الفاتورة، وأي اختلاف يُرفض',async()=>{
 const mix=(db,cashAmt,elecAmt,over={})=>{const b=writeBatch(db);b.update(doc(db,'meta/counters'),{sales:1001});
  b.set(doc(db,'sales/n1'),{invoiceNo:'INV-1001',day:'2026-11-30',items:[{id:'a',name:'x',qty:1,cost:50,price:70}],subtotal:70,discount:0,total:70,paid:70,cashPaid:40,elecPaid:30,method:'مختلط',remaining:0,customer:'',custId:'',...st('dCash'),...over});
  b.update(doc(db,'products/a'),{stock:9,lastMv:'m0',updatedAt:TS()});b.set(doc(db,'movements/m0'),{pid:'a',name:'x',type:'صرف مبيعات',qty:-1,ref:'INV-1001',...st('dCash')});
  b.set(doc(db,'cash/c1'),{type:'مبيعات',amount:cashAmt,dir:'in',ch:'c',sid:'n1',ref:'INV-1001',...st('dCash')});b.set(doc(db,'cash/c2'),{type:'مبيعات',amount:elecAmt,dir:'in',ch:'e',sid:'n1',ref:'INV-1001',...st('dCash')});return b.commit()};
 await assertFails(mix(CASH(),70,0));await assertFails(mix(CASH(),40,40));await assertFails(mix(CASH(),40,30,{paid:75}));await assertFails(mix(CASH(),40,30,{method:'شيك'}));await assertSucceeds(mix(CASH(),40,30))});
test('هـ2 مرتجع المشتريات (مدير): ينجح مع مشتريات حقيقية وتحديث الكميات المرتجعة، ويُرفض بدونهما ولغير المدير',async()=>{
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'purchases/pu1'),{no:'PUR-101',supplierId:'s1',items:[{id:'a',name:'أ',qty:5,cost:50}],total:250,paid:0,remaining:250,day:'2026-11-30',by:'POS1',dev:'dAdmin'}));
 const pret=(db,uid,{upd=true,pid='pu1'}={})=>{const b=writeBatch(db);if(upd)b.update(doc(db,'purchases/pu1'),{returned:{a:2},remaining:150});
  b.set(doc(db,'preturns/pr1'),{purchaseId:pid,no:'PUR-101',items:[{id:'a',name:'أ',qty:2,cost:50}],value:100,cashIn:0,day:'2026-11-30',...st(uid)});
  b.update(doc(db,'products/a'),{stock:8,lastMv:'mp',updatedAt:TS()});b.set(doc(db,'movements/mp'),{pid:'a',name:'أ',type:'مرتجع مشتريات',qty:-2,ref:'PUR-101',...st(uid)});
  b.update(doc(db,'suppliers/s1'),{balance:200,lastLg:'lp'});b.set(doc(db,'ledger/lp'),{party:'s',pid:'s1',type:'مرتجع مشتريات',amount:-100,ref:'PUR-101',day:'2026-11-30',...st(uid)});return b.commit()};
 await assertFails(pret(ADMIN(),'dAdmin',{upd:false}));await assertFails(pret(ADMIN(),'dAdmin',{pid:'ghost'}));await assertFails(pret(STORE(),'dStore'));await assertSucceeds(pret(ADMIN(),'dAdmin'))});
test('هـ3 مرتجع المشتريات: الكاشير وأمين المخزن لا يعدّلان فاتورة المشتريات مباشرة',async()=>{
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'purchases/pu1'),{no:'PUR-101',supplierId:'s1',items:[],total:250,paid:0,remaining:250,day:'d',by:'POS1',dev:'dAdmin'}));
 await assertFails(updateDoc(doc(STORE(),'purchases/pu1'),{remaining:0}));await assertFails(updateDoc(doc(CASH(),'purchases/pu1'),{remaining:0}));await assertFails(updateDoc(doc(ADMIN(),'purchases/pu1'),{remaining:999}))});
