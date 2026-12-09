// No names, tokens, chat, IP addresses or gameplay payloads enter D1.
type Session={session_id:string;player_key:string;started_ms:number;ended_ms:number;closed:number};
type Meta={peak:number};
export type PlaySession={id:string;player:string;started:number;lastRecorded:number};
const CHECKPOINT_MS=60_000;
const RETRY_MS=60_000;
export class PlayAnalytics{
  private nextSync=0;
  private busy=false;
  private dirty=false;
  private enabled=false;
  constructor(private ctx:DurableObjectState,private db?:D1Database){
    if(!db)return;
    try{
      const s=ctx.storage.sql;
      s.exec('CREATE TABLE IF NOT EXISTS analytics_identity (member TEXT PRIMARY KEY, player_key TEXT NOT NULL)');
      s.exec('CREATE TABLE IF NOT EXISTS analytics_outbox (session_id TEXT PRIMARY KEY, player_key TEXT NOT NULL, started_ms INTEGER NOT NULL, ended_ms INTEGER NOT NULL, closed INTEGER NOT NULL)');
      s.exec('CREATE TABLE IF NOT EXISTS analytics_meta (id INTEGER PRIMARY KEY, peak INTEGER NOT NULL)');
      s.exec('INSERT OR IGNORE INTO analytics_meta(id,peak) VALUES(1,0)');
      // Old in-memory connections cannot survive a Worker restart. Mark
      // any pending checkpoint as final without inventing additional time.
      s.exec('UPDATE analytics_outbox SET closed=1 WHERE closed=0');
      this.enabled=true;
      this.dirty=true;
    }catch{console.warn('Sabage analytics initialization failed');}
  }
  start(member:string,now:number,concurrent:number):PlaySession|undefined{
    if(!this.enabled)return;
    try{
      const s=this.ctx.storage.sql;
      const row=s.exec<{player_key:string}>('SELECT player_key FROM analytics_identity WHERE member=?',member).toArray()[0];
      const player=row?.player_key??crypto.randomUUID();
      if(!row)s.exec('INSERT INTO analytics_identity(member,player_key) VALUES(?,?)',member,player);
      const p={id:crypto.randomUUID(),player,started:now,lastRecorded:now};
      s.exec('INSERT INTO analytics_outbox VALUES(?,?,?,?,0)',p.id,p.player,now,now);
      s.exec('UPDATE analytics_meta SET peak=MAX(peak,?) WHERE id=1',concurrent);
      this.dirty=true;this.sync(now);return p;
    }catch{console.warn('Sabage analytics start failed');}
  }
  checkpoint(p:PlaySession|undefined,lastContact:number,now:number,closed=false){
    if(!this.enabled||!p||(!closed&&now-p.lastRecorded<CHECKPOINT_MS))return;
    try{
      const end=Math.max(p.started,Math.min(now,lastContact));
      this.ctx.storage.sql.exec('INSERT INTO analytics_outbox VALUES(?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET ended_ms=MAX(ended_ms,excluded.ended_ms),closed=MAX(closed,excluded.closed)',p.id,p.player,p.started,end,closed?1:0);
      p.lastRecorded=now;this.dirty=true;
      // Close events are flushed promptly; checkpoint writes are batched.
      if(closed)this.sync(now);
    }catch{console.warn('Sabage analytics checkpoint failed');}
  }
  sync(now:number){
    if(!this.enabled||!this.db||!this.dirty||this.busy||now<this.nextSync)return;
    this.busy=true;this.dirty=false;
    this.ctx.waitUntil(this.flush(now).catch(()=>{
      this.dirty=true;this.nextSync=Date.now()+RETRY_MS;
      console.warn('Sabage analytics sync failed; checkpoint retained');
    }).finally(()=>{this.busy=false;if(this.dirty)this.sync(Date.now());}));
  }
  private async flush(now:number){
    const s=this.ctx.storage.sql,db=this.db!;
    const rows=s.exec<Session>('SELECT * FROM analytics_outbox ORDER BY closed DESC,started_ms LIMIT 40').toArray();
    const count=s.exec<{n:number}>('SELECT COUNT(*) AS n FROM totals').toArray()[0].n;
    const peak=s.exec<Meta>('SELECT peak FROM analytics_meta WHERE id=1').toArray()[0].peak;
    const statements=rows.map(r=>db.prepare('INSERT INTO play_sessions(session_id,player_key,started_ms,ended_ms,closed) VALUES(?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET ended_ms=MAX(ended_ms,excluded.ended_ms),closed=MAX(closed,excluded.closed)').bind(r.session_id,r.player_key,r.started_ms,r.ended_ms,r.closed));
    statements.push(db.prepare('INSERT INTO arena_totals(id,lifetime_players,peak_concurrent,updated_ms) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET lifetime_players=MAX(lifetime_players,excluded.lifetime_players),peak_concurrent=MAX(peak_concurrent,excluded.peak_concurrent),updated_ms=MAX(updated_ms,excluded.updated_ms)').bind(count,peak,now));
    await db.batch(statements);
    // Preserve updates that arrived while the remote batch was in flight.
    // Open rows stay in the local outbox so a restart can mark them closed.
    for(const r of rows)if(r.closed)s.exec('DELETE FROM analytics_outbox WHERE session_id=? AND ended_ms=? AND closed=?',r.session_id,r.ended_ms,r.closed);
    // More than one batch can exist following an outage; drain on later ticks.
    if(rows.length===40)this.dirty=true;
  }
}
