import type {Voyage} from './voyage'

const SAVE='current'
const open=new Promise<IDBDatabase>((resolve,reject)=>{
  const req=indexedDB.open('adrift.voyages',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('voyage')
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
export async function readSave(){
  const db=await open
  return new Promise<Voyage|undefined>((resolve,reject)=>{
    const request=db.transaction('voyage').objectStore('voyage').get(SAVE)
    request.onsuccess=()=>resolve(request.result?.health>0?request.result:undefined)
    request.onerror=()=>reject(request.error)
  })
}
export function save(current:Voyage, create=false) {
  return writeVoyage(create?undefined:current.id,current.health>0?structuredClone(current):undefined)
}

export function resetVoyage(id:string) {
  return writeVoyage(id,undefined)
}

async function writeVoyage(expectedId:string|undefined,snapshot:Voyage|undefined) {
  const db=await open
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('voyage','readwrite',{durability:'strict'})
    const store=tx.objectStore('voyage')
    const prior=store.get(SAVE)
    prior.onsuccess=()=>{
      // Check and write in one transaction. An old tab must neither restore
      // a deleted voyage nor erase a different voyage after a reset.
      if(expectedId===undefined ? prior.result : prior.result?.id!==expectedId){tx.abort();return}
      if(snapshot)store.put(snapshot,SAVE)
      else store.delete(SAVE)
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error??new Error('Voyage changed in another tab'))
  })
}
