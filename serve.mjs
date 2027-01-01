// Serve only the bundled game, on loopback, using Node's built-in HTTP server.
import {createServer} from 'node:http'
import {readFile,realpath} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join,relative,extname,isAbsolute} from 'node:path'
import {spawn} from 'node:child_process'
const port=Number(process.env.ADRIFT_PORT||5184)
const host='127.0.0.1'
const origin='http://'+host+':'+port+'/'
const root=await realpath(fileURLToPath(new URL('./dist/',import.meta.url)))
const mime={
 '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
 '.wasm':'application/wasm','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml',
 '.woff2':'font/woff2','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.mp3':'audio/mpeg','.txt':'text/plain; charset=utf-8',
 '.png':'image/png',
 '.hdr':'application/octet-stream','.json':'application/json','.bin':'application/octet-stream'
}
const server=createServer(async(req,res)=>{
 const fail=code=>{res.writeHead(code);res.end()}
 if(req.headers.host!==host+':'+port)return fail(403)
 if(!['GET','HEAD'].includes(req.method))return fail(405)
 try{
   const path=decodeURIComponent(new URL(req.url,origin).pathname)
   const asset=await realpath(join(root,path==='/'?'index.html':path))
   const local=relative(root,asset)
   if(!local||local.startsWith('..')||isAbsolute(local))return fail(404)
   const type=mime[extname(asset)]
   if(!type)return fail(404)
   const bytes=await readFile(asset)
   res.writeHead(200,{'Content-Type':type,'Content-Length':bytes.length,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
   res.end(req.method==='HEAD'?undefined:bytes)
 }catch{fail(404)}
})
function openGame(){
 console.log('Adrift    '+origin)
 if(process.argv.includes('--open')&&process.platform==='win32')spawn('explorer.exe',[origin],{windowsHide:true,detached:true,stdio:'ignore'}).unref()
}
server.on('error',async e=>{
 if(e.code==='EADDRINUSE'){
   try{
     const page=await fetch(origin,{redirect:'error',signal:AbortSignal.timeout(3000)})
     if((await page.text()).includes('<title>Adrift · South Pacific</title>')){openGame();return}
   }catch{}
 }
 console.error(e.message);process.exitCode=1
})
server.listen(port,host,()=>{openGame();console.log('Leave this window running while playing. Press Ctrl+C to stop.')})
