import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {mkdtemp,writeFile,readFile,copyFile,rm,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {checkUpdate} from '../update.mjs'

test('local Git updates install, retry failed builds and restart the game',async t=>{
  await mkdir('qa-output',{recursive:true})
  const base=await mkdtemp(join(process.cwd(),'qa-output','adrift-'))
  t.after(()=>rm(base,{recursive:true,force:true,maxRetries:5}))
  const source=join(base,'source'),game=join(base,'game')
  const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
  await mkdir(source)
  git(source,'init','-q','-b','main')
  const bundle=join(base,'updates.bundle')
  for(const name of ['serve.mjs','update.mjs','.gitignore']){
    await copyFile(new URL('../'+name,import.meta.url),join(source,name))
  }
  const commit=async value=>{
    await writeFile(join(source,'release'),value)
    git(source,'add','.')
    git(source,'-c','user.name=Test','-c','user.email=test@example.org','commit','-qm',value)
    git(source,'bundle','create',bundle,'main')
  }
  await writeFile(join(source,'package.json'),JSON.stringify({name:'fixture',scripts:{build:'node build.cjs'}}))
  await writeFile(join(source,'package-lock.json'),'{"lockfileVersion":3,"packages":{"":{}}}')
  await writeFile(join(source,'build.cjs'),`
    const fs=require('node:fs')
    const dir=process.argv[3]
    if(fs.existsSync('failure.log'))process.exit(1)
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(dir+'/index.html','<head></head>'+fs.readFileSync('release'))
  `)
  await commit('one')
  git(base,'clone','-q','-b','main',bundle,game)
  await mkdir(join(game,'dist'))
  await writeFile(join(game,'dist/index.html'),'<head></head>one')
  await checkUpdate(game,()=>assert.fail('unchanged checkout'))
  await commit('two')
  await writeFile(join(game,'failure.log'),'')
  await assert.rejects(checkUpdate(game,()=>assert.fail('failed build')),/run build/)
  assert.equal(await readFile(join(game,'dist/index.html'),'utf8'),'<head></head>one')
  await rm(join(game,'failure.log'))
  await checkUpdate(game,async stage=>{
    assert.match(await readFile(join(stage,'index.html'),'utf8'),/two$/)
  })
  await commit('three')
  const probe=createServer().listen(0,'127.0.0.1')
  await once(probe,'listening')
  const port=probe.address().port
  probe.close()
  const child=spawn(process.execPath,['serve.mjs'],{cwd:game,windowsHide:true,
    env:{...process.env,ADRIFT_PORT:String(port),ADRIFT_AUTO_UPDATE:'1'}})
  let log=''
  for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>log+=chunk)
  try{
    const url='http://127.0.0.1:'+port
    for(let i=0;i<300 && child.exitCode===null;i++){
      await delay(100)
      if(log.match(/Leave this window/g)?.length!==2)continue
      const page=await fetch(url).then(r=>r.text()).catch(error=>{
        if(error.cause?.code!=='EACCES')throw error
        t.diagnostic('Loopback blocked. Checking the restarted server’s files directly.')
      })
      if(page===undefined){
        assert.match(await readFile(join(game,'dist/index.html'),'utf8'),/three$/)
        assert.equal(await readFile(join(game,'dist/.version'),'utf8'),git(source,'rev-parse','HEAD'))
        return
      }
      if(page.endsWith('three')){
        const head=git(source,'rev-parse','HEAD')
        assert.ok(page.includes(head))
        assert.equal(await (await fetch(url+'/__adrift_version')).text(),head)
        assert.equal(log.match(/Leave this window/g).length,2)
        return
      }
    }
    assert.fail(log)
  }finally{
    if(child.exitCode===null){const closed=once(child,'close');child.kill();await closed}
  }
})
