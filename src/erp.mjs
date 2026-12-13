// Read-only adapter boundary. No ERP write capability is exposed.
const sap={products:'API_PRODUCT_SRV/A_Product',orders:'API_PRODUCTION_ORDER_2_SRV/A_ProductionOrder_2'};
export function createERP({kind,base,token='',allowLoopback=false}){
 if(!['sap','rest'].includes(kind))throw Error('Unsupported ERP');
 const u=new URL(base);
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||(allowLoopback&&u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname))))throw Error('ERP base must be a trusted HTTPS origin');
 const endpoints=kind==='sap'?Object.fromEntries(Object.entries(sap).map(([k,v])=>[k,'/sap/opu/odata/sap/'+v])):{products:'/api/products',orders:'/api/production-orders'};
 return {async read(resource,limit=25){
  if(!Object.hasOwn(endpoints,resource)||!Number.isInteger(limit)||limit<1||limit>100)throw Error('Invalid ERP resource or limit');
  const url=new URL(endpoints[resource],u);url.searchParams.set(kind==='sap'?'$top':'limit',String(limit));if(kind==='sap')url.searchParams.set('$format','json');
  const response=await fetch(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json',...(token?{Authorization:'Bearer '+token}:{})}});
  if(!response.ok)throw Error('ERP read failed: '+response.status);
  let size=0;const chunks=[];for await(const chunk of response.body){size+=chunk.length;if(size>2_000_000)throw Error('ERP response too large');chunks.push(chunk)}
  const payload=JSON.parse(Buffer.concat(chunks).toString());const rows=payload.d?.results??payload.value??payload.items??payload;
  if(!Array.isArray(rows))throw Error('Unexpected ERP collection response');
  return {kind,resource,fetchedAt:new Date().toISOString(),rows:rows.slice(0,limit),truncated:rows.length>limit||!!(payload.d?.__next||payload['@odata.nextLink']),readOnly:true};
 }};
}
