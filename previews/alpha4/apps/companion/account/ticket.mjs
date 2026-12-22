// A separate store is intentional. This record is never included in backups or workspace uploads.
function store(key,record){
 return new Promise((resolve,reject)=>{
   const open=indexedDB.open('magua-local-unlock',1)
   open.onblocked=open.onerror=()=>reject(Error('请检查本机存储权限'))
   open.onupgradeneeded=()=>open.result.createObjectStore('tickets')
   open.onsuccess=()=>{
     const db=open.result
     try{
       const tx=db.transaction('tickets',record===undefined?'readonly':'readwrite')
       const bag=tx.objectStore('tickets')
       const request=record===undefined?bag.get(key):record===null?bag.delete(key):bag.put(record,key)
       tx.oncomplete=()=>{db.close();resolve(request.result)}
       tx.onabort=tx.onerror=()=>{db.close();reject(Error('本机解锁设置未保存'))}
     }catch(e){db.close();reject(e)}
   }
 })
}
export const localTicket=typeof indexedDB==='undefined'?null:store
