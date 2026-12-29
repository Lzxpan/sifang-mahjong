import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('啟動時歷程檔暫時被占用，解鎖後可保留舊資料並寫入新紀錄',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'mahjong-start-'))
  const file=join(dir,'mahjong-history.sqlite')
  const db=new DatabaseSync(file)
  t.after(()=>{ db.close(); rmSync(dir,{recursive:true,force:true}) })
  db.exec('CREATE TABLE marker(n INTEGER); INSERT INTO marker VALUES(42); BEGIN EXCLUSIVE')
  const child=spawn(process.execPath,['--import','tsx','--input-type=module','-e',`
    await import('./server/wallet.ts')
    console.log('ready')
    const {record}=await import('./server/history.ts')
    if(!record('fixture','local','start','test','ok')) process.exitCode=1
  `],{env:{...process.env,GAME_DATA:dir},timeout:10000})
  let errors=''
  child.stderr.on('data',part=>{errors+=part})
  let unlock:NodeJS.Timeout|undefined
  child.stdout.once('data',()=>{unlock=setTimeout(()=>db.exec('ROLLBACK'),300)})
  const [code]=await once(child,'close')
  clearTimeout(unlock)
  assert.equal(code,0,errors)
  assert.equal(db.prepare('SELECT n FROM marker').get()!.n,42)
  assert.equal(db.prepare('SELECT count(*) AS n FROM events').get()!.n,1)
})
