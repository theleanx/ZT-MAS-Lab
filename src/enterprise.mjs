// Reproducible synthetic linked enterprise; independent of customer data.
export function enterprise(seed=20261208){
 let x=seed>>>0;const rand=n=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x%n};
 const rows=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
 const plants=rows(3,i=>({id:'P'+i})),centers=rows(2,i=>({id:'DC'+i})),suppliers=rows(20,i=>({id:'S'+i})),customers=rows(50,i=>({id:'C'+i}));
 const materials=rows(500,i=>({id:'M'+i,kind:i<50?'finished':'component',supplier:suppliers[rand(20)].id,leadTime:10+rand(21),cost:100+rand(10000)}));
 const boms=rows(50,i=>({product:materials[i].id,components:[{material:materials[50+i*3].id,qty:1+rand(5)},{material:materials[51+i*3].id,qty:1+rand(5)}]}));
 const workCenters=rows(30,i=>({id:'WC'+i,plant:plants[i%3].id,hours:80+rand(80)}));
 const inventory=plants.flatMap(p=>materials.map(m=>({plant:p.id,material:m.id,qty:rand(2000),safety:100+rand(100),quality:rand(10)!==0})));
 const sales=rows(1000,i=>({id:'SO'+i,customer:customers[rand(50)].id,product:materials[rand(50)].id,qty:1+rand(500)}));
 const production=rows(1000,i=>{const sale=sales[i],wc=workCenters[rand(30)];return {id:'PR'+i,sale:sale.id,product:sale.product,plant:wc.plant,workCenter:wc.id,qty:sale.qty,hours:1+rand(80),day:1+rand(30)}});
 const purchases=rows(1000,i=>{const m=materials[rand(500)];return {id:'PO'+i,material:m.id,supplier:m.supplier,plant:plants[rand(3)].id,qty:1+rand(500)}});
 const inspections=rows(500,i=>({id:'QL'+i,purchase:purchases[i].id,qty:purchases[i].qty,passed:rand(10)!==0}));
 return {seed,plants,centers,suppliers,customers,materials,boms,workCenters,inventory,sales,production,purchases,inspections};
}
export function counts(d){return Object.fromEntries(Object.entries(d).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length]))}
