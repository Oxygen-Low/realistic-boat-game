import {execFile, fork} from 'node:child_process'
import {existsSync} from 'node:fs'
import {access, mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {promisify} from 'node:util'

const execute=promisify(execFile)
const interval=180_000

export async function checkUpdate(cwd, deploy){
  const options={cwd,windowsHide:true,timeout:120_000,
    env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never'}}
  const git=async (...args)=>(await execute('git',args,options)).stdout.trim()
  const npm=async (...args)=>{
    const windows=process.platform==='win32'
    await execute(windows?'cmd.exe':'npm',windows?['/d','/c','npm.cmd',...args]:args,
      {...options,timeout:600_000,maxBuffer:8*1024*1024})
  }
  const work=join(cwd,'.adrift-update')
  const pending=join(work,'pending')
  const stage=join(work,'next')
  await mkdir(work,{recursive:true})
  const before=await git('rev-parse','HEAD')
  const retry=existsSync(pending) && await readFile(pending,'utf8')===before
  try{
    await git('pull','--ff-only','--no-rebase','--no-autostash')
  }catch(error){
    if(!retry)throw error
    console.warn('Pull failed. Retrying the previously downloaded build.',error.message)
  }
  const head=await git('rev-parse','HEAD')
  if(head===before && !retry)return
  await writeFile(pending,head)
  const localChanges=await git('status','--porcelain')
  console.log('Installing and building Adrift',head.slice(0,8))
  await npm('ci','--no-audit','--no-fund')
  await npm('run','build','--','--outDir','.adrift-update/next','--emptyOutDir')
  await access(join(stage,'index.html'))
  if(await git('rev-parse','HEAD')!==head || await git('status','--porcelain')!==localChanges){
    throw new Error('Sources changed during build')
  }
  await writeFile(join(stage,'.version'),head)
  await deploy(stage)
  await rm(pending)
}

export async function supervise(cwd){
  const dist=join(cwd,'dist')
  const backup=join(cwd,'.adrift-update','previous')
  if(!existsSync(dist) && existsSync(backup))await rename(backup,dist)
  let active
  let timer
  function start(args=[]){
    return new Promise((resolve,reject)=>{
      const child=fork(join(cwd,'serve.mjs'),args,{cwd})
      child.once('error',reject)
      child.once('message',()=>{
        active=child
        resolve()
      })
      child.once('exit',code=>{
        if(active===child){
          clearInterval(timer)
          process.exitCode=code??1
        }else if(code===0 && args.includes('--open')){
          resolve()
        }else reject(new Error('Adrift server stopped before startup'))
      })
    })
  }
  async function deploy(stage){
    await rm(backup,{recursive:true,force:true})
    const old=active
    active=undefined
    await new Promise(resolve=>{
      old.once('exit',resolve)
      old.disconnect()
    })
    try{
      await rename(dist,backup)
      await rename(stage,dist)
      await start()
    }catch(error){
      if(existsSync(backup)){
        if(existsSync(dist))await rename(dist,stage)
        await rename(backup,dist)
      }
      await start()
      throw error
    }
  }
  await start(process.argv.slice(2))
  if(!active)return
  let busy=false
  async function tick(){
    if(busy)return
    busy=true
    try{await checkUpdate(cwd,deploy)}
    catch(error){console.warn('Adrift update failed:',error.message)}
    finally{busy=false}
  }
  timer=setInterval(tick,interval)
  await tick()
}
