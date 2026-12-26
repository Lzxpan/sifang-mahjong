import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export const game = 'mahjong'
export const minimum:number = 400
export const sandbox = process.env.GAME_TEST === '1' && process.env.NODE_ENV !== 'production'
export const appOrigin = 'https://appassets.androidplatform.net'
export const site = 'https://cbc6r6ef.basicdeploy.com'
export const googleClient = '251804066273-83b23gt16cfr21fe3u11j19iao4t0juq.apps.googleusercontent.com'
export const rewardUnit = '6535542501'
export const title = '四方好局'
export const uid = () => randomBytes(24).toString('base64url')
export const digest = (value: string) => createHash('sha256').update(game + '/' + value).digest('hex')
const dir = process.env.GAME_DATA || (sandbox ? 'runtime/sandbox' : 'runtime/accounts')
if (dir !== ':memory:') mkdirSync(dir, { recursive: true, mode: 0o700 })
const db = new DatabaseSync(dir === ':memory:' ? dir : join(dir,game + '.sqlite'))
db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS accounts (
  user TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance>=0), day TEXT
);
CREATE TABLE IF NOT EXISTS journal (
  user TEXT REFERENCES accounts ON DELETE CASCADE, event TEXT, delta INTEGER, after_balance INTEGER,
  at INTEGER, PRIMARY KEY(user,event)
);
CREATE TABLE IF NOT EXISTS holds (
  user TEXT REFERENCES accounts ON DELETE CASCADE, match TEXT, remaining INTEGER CHECK(remaining>=0),
  expires INTEGER, PRIMARY KEY(user,match)
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user TEXT REFERENCES accounts ON DELETE CASCADE, expires INTEGER
);
CREATE TABLE IF NOT EXISTS rewards (
  ticket TEXT PRIMARY KEY, user TEXT REFERENCES accounts ON DELETE CASCADE, expires INTEGER, tx TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS blocks (owner TEXT, target TEXT, PRIMARY KEY(owner,target));
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, author TEXT, target TEXT, kind TEXT, evidence TEXT, at INTEGER, status TEXT DEFAULT '待處理');
CREATE TABLE IF NOT EXISTS sanctions (target TEXT PRIMARY KEY, at INTEGER);
`)

if(!db.prepare("PRAGMA table_info(journal)").all().some(c=>c.name==='held'))
  db.exec('ALTER TABLE journal ADD COLUMN held INTEGER')
class Denied extends Error {}
export function reason(e: unknown) { return e instanceof Denied ? e.message : '目前無法核對點數，請稍後再試。' }
export function requireValid(ok: unknown, why: string): asserts ok { if (!ok) throw new Denied(why) }
export function atomic<T>(update: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try { const value=update(); db.exec('COMMIT'); return value }
  catch(e) { db.exec('ROLLBACK'); throw e }
}
const now = Date.now
const day = (time: number) => new Date(time + 8*3600000).toISOString().slice(0,10)
export function wallet(user:string, time=now()) {
  const row=db.prepare('SELECT balance,day FROM accounts WHERE user=?').get(user)
  requireValid(row,'請重新登入。')
  const held=Number(db.prepare('SELECT COALESCE(sum(remaining),0) AS held FROM holds WHERE user=? AND expires>?').get(user,time)!.held)
  return {balance:Number(row.balance), held, available:Number(row.balance)-held, minimum, daily:row.day!==day(time) && !held && Number(row.balance)<minimum}
}
function booked(user:string,event:string) {
  return !!db.prepare('SELECT 1 FROM journal WHERE user=? AND event=?').get(user,event)
}
function change(user:string,event:string,delta:number) {
  requireValid(wallet(user).available+delta>=0,'點數不足，請回大廳補點。')
  db.prepare('UPDATE accounts SET balance=balance+? WHERE user=?').run(delta,user)
  const after=wallet(user)
  db.prepare('INSERT INTO journal(user,event,delta,after_balance,at,held) VALUES(?,?,?,?,?,?)').run(user,event,delta,after.balance,now(),after.held)
}
// 同一 Google 帳號只在首次建立時發點。帳號及交易各自限制在單一遊戲內。
export function login(subject:string) {
  return atomic(()=>{
    const user=digest('google/'+subject), session=uid()
    if (db.prepare('INSERT OR IGNORE INTO accounts(user,balance) VALUES(?,0)').run(user).changes)
      change(user,'welcome',5000)
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now())
    db.prepare('DELETE FROM rewards WHERE tx IS NULL AND expires<=?').run(now())
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(session),user,now()+86400000*7)
    return {session,account:user.slice(0,16),...wallet(user)}
  })
}
export function identify(token:unknown) {
  requireValid(typeof token==='string' && token.length===32,'請重新登入。')
  const user=db.prepare('SELECT user FROM sessions WHERE token=? AND expires>?').get(digest(token),now())?.user
  requireValid(typeof user==='string','請重新登入。')
  return user
}
export function logout(token:string) { db.prepare('DELETE FROM sessions WHERE token=?').run(digest(token)) }
export function erase(subject:string) {
  const user=digest('google/'+subject)
  atomic(()=>{
    requireValid(!db.prepare('SELECT 1 FROM holds WHERE user=? AND expires>?').get(user,now()),'請先結束牌局再刪除帳號。')
    db.prepare('DELETE FROM blocks WHERE owner=? OR target=?').run(user,user)
    db.prepare('DELETE FROM reports WHERE author=? OR target=?').run(user,user)
    db.prepare('DELETE FROM sanctions WHERE target=?').run(user)
    db.prepare('DELETE FROM accounts WHERE user=?').run(user)
  })
}
export function refill(user:string,time=now()) {
  return atomic(()=>{
    const w=wallet(user,time)
    if(w.daily) {
      change(user,'daily/'+day(time),minimum-w.balance)
      db.prepare('UPDATE accounts SET day=? WHERE user=?').run(day(time),user)
    }
    return wallet(user,time)
  })
}
export function reserve(user:string,match:string) {
  const existing=db.prepare('SELECT expires FROM holds WHERE user=? AND match=?').get(user,match)
  if(existing && Number(existing.expires)>now()) return
  requireValid(!booked(user,'hold/'+match),'牌桌已結束，請重新入桌。')
  requireValid(wallet(user).available>=400,'麻將至少需要 400 點才能入桌。')
  db.prepare('INSERT INTO holds VALUES(?,?,400,?)').run(user,match,now()+1800000)
  change(user,'hold/'+match,0)
}
export function release(user:string,match:string) {
  if(db.prepare('DELETE FROM holds WHERE user=? AND match=?').run(user,match).changes) change(user,'release/'+match,0)
}
// 先扣預留額再記帳。座位離線時由牌桌略過，回到同一莊仍使用相同交易編號。
export function deal(user:string,match:string,round:number) {
  requireValid(Number.isInteger(round)&&round>=1&&round<=4,'無效莊次。')
  const event='round/'+match+'/'+round
  if(booked(user,event)) {
    requireValid(db.prepare('SELECT 1 FROM holds WHERE user=? AND match=? AND expires>?').get(user,match,now()),'牌桌已結束，請重新入桌。')
    return
  }
  const result=db.prepare('UPDATE holds SET remaining=remaining-100,expires=? WHERE user=? AND match=? AND remaining>=100 AND expires>?').run(now()+1800000,user,match,now())
  requireValid(result.changes,'預留點數已釋放，請重新入桌。')
  change(user,event,-100)
}
export function refreshHold(user:string,match:string) {
  db.prepare('UPDATE holds SET expires=? WHERE user=? AND match=? AND expires>?').run(now()+1800000,user,match,now())
}
// 同房再戰採用新的編號。雙方同時成功才提交，避免其中一人扣點後無法開局。
export function beginBanqi(users:string[],match:string) {
  atomic(()=>{
    for(const user of users) if(!booked(user,'start/'+match)) change(user,'start/'+match,-100)
  })
}
export function issueTicket(user:string) {
  const ticket=uid()
  db.prepare('INSERT INTO rewards VALUES(?,?,?,NULL)').run(ticket,user,now()+86400000)
  return ticket
}
export function grant(ticket:string,tx:string) {
  return atomic(()=>{
    const row=db.prepare('SELECT * FROM rewards WHERE ticket=?').get(ticket)
    requireValid(row,'無效的獎勵。')
    if(row.tx===tx) return
    requireValid(!row.tx && Number(row.expires)>now() && !db.prepare('SELECT 1 FROM rewards WHERE tx=?').get(tx),'無效的獎勵。')
    db.prepare('UPDATE rewards SET tx=? WHERE ticket=?').run(tx,ticket)
    change(String(row.user),'reward/'+tx,1000)
  })
}
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const terms=('幹你娘,干你娘,操你媽,操你妈,草泥馬,他媽的,他妈的,去死吧,死全家,白痴,智障,廢物,废物,垃圾人,王八蛋,fuckyou,shithead,色情交易,加賴領錢,代儲點數,'+(process.env.BLOCK_WORDS || '')).split(',').map(normalized).filter(Boolean)
export function sensitive(s:string) {
  const value=normalized(s)
  return terms.some(word=>value.includes(word))
}
export function blocked(owner:string,target:string) {
  return !!db.prepare('SELECT 1 FROM blocks WHERE owner=? AND target=?').get(owner,target)
}
export function muted(user:string) { return !!db.prepare('SELECT 1 FROM sanctions WHERE target=?').get(user) }
export function moderate(owner:string,target:string,action:string,kind:string,content:string) {
  requireValid(owner!==target && !!target,'無法辨認玩家。')
  if(action==='block') db.prepare('INSERT OR IGNORE INTO blocks VALUES(?,?)').run(owner,target)
  else if(action==='unblock') db.prepare('DELETE FROM blocks WHERE owner=? AND target=?').run(owner,target)
  else if(action==='report') {
    requireValid(!db.prepare('SELECT 1 FROM reports WHERE author=? AND target=? AND at>?').get(owner,target,now()-10000),'已收到檢舉，請勿重複送出。')
    db.prepare('INSERT INTO reports(author,target,kind,evidence,at) VALUES(?,?,?,?,?)').run(owner,target,kind,content.slice(0,600),now())
  } else requireValid(false,'無效操作。')
}
export function review(id:number,action:'mute'|'dismiss') {
  return atomic(()=>{
    const item=db.prepare("SELECT target FROM reports WHERE id=? AND status='待處理'").get(id)
    requireValid(item,'查無待處理案件。')
    if(action==='mute') db.prepare('INSERT OR REPLACE INTO sanctions VALUES(?,?)').run(item.target,now())
    db.prepare('UPDATE reports SET status=?,evidence=NULL WHERE id=?').run(action==='mute'?'已禁言':'已結案',id)
  })
}
export function pending() { return db.prepare("SELECT id,kind,evidence,at FROM reports WHERE status='待處理' ORDER BY id LIMIT 50").all() }
