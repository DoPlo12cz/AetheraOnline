#!/usr/bin/env python3
"""AETHERA browser port: the original rule-based learning brain, without an external LLM."""
from __future__ import annotations
import os, re, time, sqlite3, secrets, difflib, random
from pathlib import Path
from datetime import datetime
from typing import Optional
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("AETHERA_DB_PATH", str(ROOT / "data" / "aethera_brain.db")))
ACCESS_KEY = os.environ.get("AETHERA_ACCESS_KEY", "").strip()
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
SECRET = re.compile(r"\b(?:password|passcode|passphrase|pin(?: code| number)?|cvv|cvc|card number|credit card|iban|ssn|social security)\b|\b\d{12,19}\b", re.I)
TEACH_RE = re.compile(r"(?:when|if|whenever) i (?:say|type|ask|tell you)\s+['\"]?(.+?)['\"]?\s*[,:]?\s*(?:then\s+)?(?:you\s+)?(?:should\s+)?(?:say|reply|respond|answer)(?:\s+with)?\s*[:,]?\s*['\"]?(.+?)['\"]?", re.I)
TEACH2_RE = re.compile(r"teach(?: you)?\s*:\s*(.+?)\s*(?:=>|->|=)\s*(.+)", re.I)
FIX_RE = re.compile(r"(?:no,?\s+)?(?:you should (?:say|reply)|you should have said|instead,? say|say instead|a better answer (?:is|would be))\s*:?\s*(.+)", re.I)
MOODS = [
 ("heavy", r"\b(?:i want to die|suicid\w*|kill myself|hurt myself|self[- ]harm|end it all)\b"),
 ("anxious", r"\b(?:anxious|nervous|worried|panic(?:king)?|stressed)\b"),
 ("sad", r"\b(?:sad|down|depressed|unhappy|lonely|miserable|upset|crying)\b"),
 ("angry", r"\b(?:angry|mad|furious|annoyed|frustrated)\b"),
 ("tired", r"\b(?:tired|exhausted|sleepy|worn out)\b"),
 ("excited", r"\b(?:excited|can't wait|thrilled|hyped)\b"),
 ("happy", r"\b(?:happy|great|good|amazing|wonderful|glad)\b")]
MOOD_REPLIES = {
 "heavy": ["I'm sorry things feel this difficult. You deserve support from someone you trust. If you may be in immediate danger, contact local emergency services now."],
 "anxious": ["That sounds stressful. We can take it one step at a time.", "It sounds like a lot is weighing on you. What feels most urgent right now?"],
 "sad": ["I'm sorry it's a difficult day. You don't have to solve everything at once.", "That sounds heavy. Would talking through what's bothering you help?"],
 "angry": ["Something has clearly frustrated you. What happened?", "I can see why you'd want to get that off your chest."] ,
 "tired": ["You sound exhausted. It may be worth taking a proper break.", "Sounds like you could use some rest. We can keep things simple."],
 "excited": ["That's exciting. What happened?", "I can tell you're looking forward to it."],
 "happy": ["That's good to hear.", "Glad something is going well."]}

class ChatIn(BaseModel): message: str = Field(min_length=1, max_length=8000)
class TextIn(BaseModel): text: str = Field(max_length=12000)
class SettingIn(BaseModel): key: str; value: bool

app = FastAPI(title="AETHERA", docs_url=None, redoc_url=None)

def db():
    c=sqlite3.connect(DB_PATH, timeout=15); c.row_factory=sqlite3.Row
    c.executescript('''CREATE TABLE IF NOT EXISTS facts(key TEXT PRIMARY KEY,text TEXT NOT NULL,ts REAL);
    CREATE TABLE IF NOT EXISTS taught(phrase TEXT PRIMARY KEY,reply TEXT NOT NULL,uses INTEGER DEFAULT 0,ts REAL);
    CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY AUTOINCREMENT,ts REAL,role TEXT,text TEXT);
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE IF NOT EXISTS habits(ts REAL,kind TEXT,target TEXT);
    CREATE TABLE IF NOT EXISTS suggest_log(ts REAL,target TEXT,outcome TEXT);
    CREATE TABLE IF NOT EXISTS contacts(name TEXT PRIMARY KEY,email TEXT,phone TEXT,discord TEXT);''')
    return c

def auth(x_aethera_key: Optional[str]):
    if not ACCESS_KEY:
        raise HTTPException(503, 'AETHERA_ACCESS_KEY is not configured. Set it in your hosting environment.')
    if not x_aethera_key or not secrets.compare_digest(x_aethera_key, ACCESS_KEY):
        raise HTTPException(401, 'Incorrect access key.')

def setting(c,k,default):
    r=c.execute('SELECT value FROM settings WHERE key=?',(k,)).fetchone(); return r['value'] if r else default

def set_setting(c,k,v): c.execute('INSERT OR REPLACE INTO settings VALUES(?,?)',(k,str(v)))
def norm(s): return re.sub(r'\s+',' ',re.sub(r"[^\w\s']",' ',s.lower())).strip()
def facts_text(c): return [r['text'] for r in c.execute('SELECT text FROM facts ORDER BY ts LIMIT 30')]
def save_fact(c,key,text): c.execute('INSERT OR REPLACE INTO facts VALUES(?,?,?)',(key,text,time.time()))
def save_lesson(c,phrase,reply): c.execute('INSERT OR REPLACE INTO taught VALUES(?,?,COALESCE((SELECT uses FROM taught WHERE phrase=?),0),?)',(phrase,reply,phrase,time.time()))
def taught_reply(c,text):
    n=norm(text)
    if len(n)<2:return None
    rows={r['phrase']:r['reply'] for r in c.execute('SELECT phrase,reply FROM taught')}
    hit=n if n in rows else None
    if not hit and len(n)>=4:
        m=difflib.get_close_matches(n,list(rows),n=1,cutoff=.88); hit=m[0] if m else None
    if hit: c.execute('UPDATE taught SET uses=uses+1 WHERE phrase=?',(hit,)); return rows[hit]
    return None

def parse_fact(text):
    t=text.strip().rstrip('.!'); low=t.lower()
    def val(m,g): return t[m.start(g):m.end(g)].strip()
    if m:=re.fullmatch(r'remember (?:that )?(.+)',low):
        v=val(m,1); return f'note:{norm(v)[:80]}',f'You told me: {v}',f"Got it. I'll remember: {v}."
    if m:=re.fullmatch(r'my favou?rite ([\w ]+?) is (.+)',low): return f'favorite {m.group(1)}',f'Your favorite {m.group(1)} is {val(m,2)}',None
    if m:=re.fullmatch(r"i (?:really |absolutely |totally )?(like|love|enjoy|hate|dislike|can't stand) (.+)",low):
        obj=val(m,2)
        if len(obj.split())<=6 and not re.match(r'(?:you|it|this|that|them|him|her|when|how|being|the way|to|myself|my life)\b',obj.lower()):
            kind='likes' if m.group(1) in ('like','love','enjoy') else 'dislikes'; return f'{kind}:{obj.lower()}',f'You {m.group(1)} {obj}',None
    patterns=[(r'i live in (.+)','lives',lambda m:f'You live in {val(m,1)}'),(r"i(?:'m| am) from (.+)",'from',lambda m:f"You're from {val(m,1)}"),(r'i work (as an?|as|at|in|for) (.+)','work',lambda m:f'You work {m.group(1)} {val(m,2)}'),(r'i study (.+)','study',lambda m:f'You study {val(m,1)}'),(r'my birthday is (.+)','birthday',lambda m:f'Your birthday is {val(m,1)}')]
    for pat,key,fn in patterns:
        if m:=re.fullmatch(pat,low): return key,fn(m),None
    if m:= (re.fullmatch(r'i have an? (dog|cat|bird|fish|rabbit|hamster) (?:called|named) (.+)',low) or re.fullmatch(r"my (dog|cat|bird|fish|rabbit|hamster)(?:'s name)? is (?:called |named )?(.+)",low)):
        return f'pet:{m.group(1)}',f'You have a {m.group(1)} named {val(m,2)}',None
    return None

def mood_of(s):
    low=s.lower()
    for mood,pat in MOODS:
        if re.search(pat,low): return mood
    return None

def habit_rows(c,days=90): return c.execute('SELECT ts,kind,target FROM habits WHERE ts>? ORDER BY ts',(time.time()-days*86400,)).fetchall()
def bucket(h): return 'morning' if 5<=h<12 else 'afternoon' if 12<=h<17 else 'evening' if 17<=h<22 else 'night'
def habit_summary(c):
    rows=habit_rows(c)
    if len(rows)<5:return f"I'm still learning. I've only seen {len(rows)} thing{'s' if len(rows)!=1 else ''} so far. Keep using me and I'll pick up your routines."
    groups={}
    for r in rows: groups.setdefault((r['kind'],r['target']),[]).append(datetime.fromtimestamp(r['ts']))
    lines=[]
    for (kind,target),evs in sorted(groups.items(),key=lambda kv:-len(kv[1]))[:6]:
        counts={}
        for e in evs: counts[bucket(e.hour)]=counts.get(bucket(e.hour),0)+1
        top=max(counts,key=counts.get); when=('usually '+('at night' if top=='night' else 'in the '+top)) if counts[top]/len(evs)>=.5 else 'at all times of day'
        wk=sum(e.weekday()>=5 for e in evs)/len(evs)
        if len(evs)>=4 and wk>=.75:when+=', mostly weekends'
        elif len(evs)>=4 and wk<=.1:when+=', mostly weekdays'
        label={'open':'open '+target,'search':'search '+target}.get(kind,target)
        lines.append(f"  - {label}: {len(evs)} times, {when}")
    return "What I've noticed (last 3 months):\n"+'\n'.join(lines)+"\nI only save names and times, never what you search for. Say 'stop learning my habits' any time."

def habit_candidates(c,now):
    groups={}
    for r in habit_rows(c):groups.setdefault((r['kind'],r['target']),[]).append(datetime.fromtimestamp(r['ts']))
    out=[]
    for (kind,target),evs in groups.items():
        since=time.time()-14*86400
        no=c.execute("SELECT COUNT(*) n FROM suggest_log WHERE target=? AND outcome='no' AND ts>?",(target,since)).fetchone()['n']
        yes=c.execute("SELECT COUNT(*) n FROM suggest_log WHERE target=? AND outcome='yes' AND ts>?",(target,since)).fetchone()['n']
        if kind=='search' or (no>=2 and yes==0) or any(e.date()==now.date() for e in evs):continue
        near=[e for e in evs if (e.weekday()>=5)==(now.weekday()>=5) and min(abs(e.hour*60+e.minute-now.hour*60-now.minute),1440-abs(e.hour*60+e.minute-now.hour*60-now.minute))<=75]
        if len({e.date() for e in near})>=3 and len(near)/len(evs)>=.4:out.append((len(near),kind,target))
    return sorted(out,reverse=True)

def brain_command(c,orig,state):
    low=orig.lower().rstrip('?.! ')
    if state.get('confirm_wipe'):
        state['confirm_wipe']=False
        if re.fullmatch(r'(?:yes,?\s*)?(?:forget everything|wipe it|do it|yes|confirm)',low):
            for table in ('facts','taught','chats','habits','suggest_log','contacts'):c.execute(f'DELETE FROM {table}')
            return "I've cleared the learning database and conversation history."
        return "Okay, I'll keep everything."
    if re.fullmatch(r'(?:forget everything|clear (?:your |my )?memory|wipe (?:your |my )?memory|reset (?:your )?brain)',low):state['confirm_wipe']=True;return "That erases everything I've learned and all saved chats. Say 'yes' to confirm."
    if re.fullmatch(r"what(?:'s| are| is) my habits|my habits|show (?:my )?habits|what do i use (?:the )?most|what have you noticed about me|what do you know about my habits",low):return habit_summary(c)
    if re.fullmatch(r'suggest something|any suggestions|what should i do(?: now)?|what do i usually do(?: now| today)?',low):
        candidates=habit_candidates(c,datetime.now())
        if candidates:
            _,kind,target=candidates[0]; phrase=target if kind=='routine' else f'open {target}'
            c.execute('INSERT INTO suggest_log VALUES(?,?,?)',(time.time(),target,'shown'));state['pending_suggest']=[kind,target]
            return f'You usually {phrase} around this time. Want me to?'
        return "I haven't spotted a pattern for this time of day yet. Keep using me and I'll learn."
    if re.fullmatch(r"(?:stop|don't) (?:learning|tracking) (?:my )?habits",low):set_setting(c,'habits',0);return "Okay, I've stopped learning your habits. Say 'forget my habits' to delete what I already noted."
    if re.fullmatch(r'(?:start|resume) (?:learning|tracking) (?:my )?habits',low):set_setting(c,'habits',1);return "Okay, I'll learn your habits again."
    if re.fullmatch(r'(?:stop|no more) suggest(?:ing(?: things)?|ions)',low):set_setting(c,'suggest_on',0);return "Okay, no more suggestions. I'll still learn quietly."
    if re.fullmatch(r'(?:start|resume|turn on) suggest(?:ing(?: things)?|ions)',low):set_setting(c,'suggest_on',1);return "Okay, I'll suggest things when I spot a routine."
    if re.fullmatch(r'(?:forget|clear|delete) (?:my )?habits',low):c.execute('DELETE FROM habits');c.execute('DELETE FROM suggest_log');return "I've forgotten all your habits."
    m=TEACH_RE.fullmatch(orig) or TEACH2_RE.fullmatch(orig)
    if m:
        phrase,reply=norm(m.group(1)),m.group(2).strip().strip("'\"")
        if SECRET.search(phrase+' '+reply):return "I won't store passwords, PINs or card numbers."
        if phrase and reply:save_lesson(c,phrase,reply);return f'Got it. When you say "{phrase}", I’ll say: {reply}'
    if (m:=FIX_RE.fullmatch(orig)) and state.get('last_user'):
        reply=m.group(1).strip().strip("'\"")
        if SECRET.search(reply):return "I won't store passwords, PINs or card numbers."
        save_lesson(c,norm(state['last_user']),reply);return "Thanks. I'll use that answer next time."
    if m:=re.fullmatch(r'unlearn (.+)|forget (?:the )?lesson (.+)',low):
        phrase=norm(m.group(1) or m.group(2));cur=c.execute('DELETE FROM taught WHERE phrase=?',(phrase,));return "Okay, I've unlearned that." if cur.rowcount else "I don't have a lesson like that."
    if re.fullmatch(r'what have you learned|what did i teach you|(?:show|list) (?:your |my )?lessons',low):
        rows=c.execute('SELECT phrase,reply FROM taught ORDER BY ts DESC LIMIT 15').fetchall();return "Here's what you've taught me:\n"+'\n'.join(f'  - "{r["phrase"]}" -> {r["reply"]}' for r in rows) if rows else "Nothing yet. Say: when I say hello, reply hey you."
    if re.fullmatch(r'forget (?:my name|me)',low):return None
    if m:=re.fullmatch(r'forget (that )?(.+)',low):
        what=norm(m.group(2));what2=re.sub(r'\bmy\b','your',re.sub(r'\bi\b','you',what));rows=c.execute('SELECT key FROM facts WHERE lower(text) LIKE ? OR lower(text) LIKE ?',(f'%{what}%',f'%{what2}%')).fetchall()
        for r in rows:c.execute('DELETE FROM facts WHERE key=?',(r['key'],))
        return f"Okay, I've forgotten {len(rows)} thing{'s' if len(rows)!=1 else ''}." if rows else ("I don't have anything like that." if m.group(1) else None)
    if m:=re.fullmatch(r"what(?:'s| is) my favou?rite ([\w ]+)",low):
        r=c.execute('SELECT text FROM facts WHERE key=?',(f'favorite {m.group(1).strip()}',)).fetchone();return r['text']+'.' if r else f"I don't know yet. Tell me: 'my favorite {m.group(1)} is ...'"
    if low=='where do i live':
        r=c.execute("SELECT text FROM facts WHERE key='lives'").fetchone();return r['text']+'.' if r else "I don't know yet. Tell me: 'I live in ...'"
    if low=='what do i like':
        rows=c.execute("SELECT text FROM facts WHERE key LIKE 'likes:%'").fetchall();return 'Things you like: '+', '.join(re.sub(r'^You (?:like|love|enjoy) ','',r['text']) for r in rows)+'.' if rows else "I don't know yet. Tell me things like 'I like pizza'."
    if re.fullmatch(r'what do you (?:know|remember)(?: about me)?|what have you learned about me|show (?:my )?memories',low):
        rows=facts_text(c);return "Here's what I know:\n"+'\n'.join('  - '+x for x in rows) if rows else "Not much yet. Tell me things like 'my favorite color is blue', 'I like pizza' or 'remember that ...'."
    if not orig.endswith('?') and (fact:=parse_fact(orig)):
        key,sentence,ack=fact
        if SECRET.search(orig):return "I won't store passwords, PINs or card numbers."
        save_fact(c,key,sentence);return ack or f"Got it. I'll remember that {sentence[:1].lower()+sentence[1:]} .".replace(' .','.')
    if re.fullmatch(r"(?:stop|don't) (?:saving|logging|remembering) (?:our |my )?(?:chats?|conversations?)",low):set_setting(c,'save_chats',0);return "Okay, I'll stop saving our chats. I'll still remember facts you tell me."
    if re.fullmatch(r'(?:start|resume) (?:saving|logging) (?:our |my )?(?:chats?|conversations?)',low):set_setting(c,'save_chats',1);return "Okay, I'll save our chats again."
    if re.fullmatch(r'clear (?:our |my )?(?:chat )?(?:history|chats?)',low):c.execute('DELETE FROM chats');return "I cleared our chat history."
    if re.fullmatch(r'brain status|memory status|are you using ai|what are you connected to',low):
        nf=c.execute('SELECT COUNT(*) n FROM facts').fetchone()['n'];nl=c.execute('SELECT COUNT(*) n FROM taught').fetchone()['n'];nc=c.execute('SELECT COUNT(*) n FROM chats').fetchone()['n']
        return f"I know {nf} things about you, {nl} lessons, and I've saved {nc} chat lines. I'm running in offline learning mode; no external AI model is connected."
    return taught_reply(c,orig)

def process_message(c,text,state):
    if SECRET.search(text):return "That looks like a password, PIN or payment detail. I won't save it."
    if state.get('pending_teach'):
        trig=state.pop('pending_teach');
        if norm(text) in {'never mind','nevermind','cancel','skip','no','nah','nothing','forget it'}:return "Okay, no worries."
        if SECRET.search(text):return "I won't store passwords, PINs or card numbers. Try a different answer."
        save_lesson(c,trig,text.strip());return "Got it. Next time you say that, I'll say that."
    if state.get('pending_suggest'):
        pending=state.pop('pending_suggest');yes=bool(re.fullmatch(r'(?:yes|yeah|yep|yup|sure|do it|go ahead|yes please)',text.lower().strip().rstrip('!.? ')))
        c.execute('INSERT INTO suggest_log VALUES(?,?,?)',(time.time(),pending[1],'yes' if yes else 'no'))
        return "I can remember that suggestion was useful." if yes else "All right. I won't push it."
    low=text.lower().strip()
    result=brain_command(c,text,state)
    if result is not None:return result
    taught=taught_reply(c,text)
    if taught:return taught
    if re.fullmatch(r"what(?:'s| is) my name",low):
        r=c.execute("SELECT text FROM facts WHERE key='name'").fetchone();return r['text']+'.' if r else "I don't know your name yet. You can say 'my name is ...'."
    if re.fullmatch(r'(?:my name is|call me|you can call me|i am called)\s+(.+)',low):
        name=re.fullmatch(r'(?:my name is|call me|you can call me|i am called)\s+(.+)',low).group(1).title();save_fact(c,'name',f'Your name is {name}');return f'Nice to meet you, {name}. Say “forget my name” any time.'
    if re.fullmatch(r'forget (?:my name|me)',low):c.execute("DELETE FROM facts WHERE key='name'");return "I won't use your name anymore."
    mood=mood_of(text)
    if mood:return random.choice(MOOD_REPLIES[mood])
    if re.fullmatch(r'(?:hi|hello|hey|hiya|good morning|good afternoon|good evening)',low):return random.choice(["Hello. Good to hear from you.","Hi. What can I help with?","Hello. I'm here."])
    if re.search(r'\bhow are you\b|\bhow is it going\b|\bhow are things\b',low):return "Running smoothly. How are you doing?"
    if re.search(r'\b(?:thanks|thank you|thx)\b',low):return "You're welcome."
    if re.search(r'\bjoke\b',low):return random.choice(["Why do programmers prefer dark mode? Because light attracts bugs.","I would tell you a UDP joke, but you might not get it."])
    if re.fullmatch(r'(?:help|commands|what can you do)',low):return "I learn facts you tell me, remember corrections, follow phrase-to-response lessons, save chat history, notice repeated browser actions, and adapt to your expressed mood. Try: remember that ...; my favorite color is blue; when I say hello, reply hey; what do you know about me; what have you learned; my habits; brain status; forget that ...; stop learning my habits; forget everything. I don't connect to an external AI model."
    # Original brain asks the user to teach it whenever no model is connected.
    trig=norm(text)
    if len(trig)>=2:state['pending_teach']=trig;return "I don't know how to answer that yet, but I can learn. What should I say when you tell me that? (Say 'never mind' to skip.)"
    return "Could you rephrase that?"

def log_chat(c,user,reply):
    if setting(c,'save_chats','1')!='1' or mood_of(user)=='heavy' or SECRET.search(user):return
    now=time.time();c.execute('INSERT INTO chats(ts,role,text) VALUES(?,?,?)',(now,'user',user));c.execute('INSERT INTO chats(ts,role,text) VALUES(?,?,?)',(now,'assistant',reply));c.execute('DELETE FROM chats WHERE id <= (SELECT MAX(id) FROM chats)-1000')

@app.get('/health')
def health(): return {'ok':True,'brain':'offline-learning'}
@app.get('/')
def index(): return FileResponse(ROOT/'index.html')
@app.get('/style.css')
def stylesheet(): return FileResponse(ROOT/'style.css', media_type='text/css')
@app.get('/app.js')
def javascript(): return FileResponse(ROOT/'app.js', media_type='application/javascript')
@app.post('/api/chat')
def chat(body:ChatIn,x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key); c=db()
    try:
        state={}; pending=c.execute("SELECT value FROM settings WHERE key='pending_teach'").fetchone(); suggest=c.execute("SELECT value FROM settings WHERE key='pending_suggest'").fetchone(); wipe=c.execute("SELECT value FROM settings WHERE key='confirm_wipe'").fetchone(); last=c.execute("SELECT value FROM settings WHERE key='last_user'").fetchone()
        if pending:state['pending_teach']=pending['value']
        if suggest:
            try:state['pending_suggest']=__import__('json').loads(suggest['value'])
            except:pass
        if wipe:state['confirm_wipe']=wipe['value']=='1'
        if last:state['last_user']=last['value']
        answer=process_message(c,body.message,state)
        set_setting(c,'last_user',body.message[:8000])
        for k in ('pending_teach','pending_suggest','confirm_wipe'):
            if k in state:set_setting(c,k,__import__('json').dumps(state[k]) if isinstance(state[k],list) else ('1' if state[k] else '0'))
            else:c.execute('DELETE FROM settings WHERE key=?',(k,))
        log_chat(c,body.message,answer); c.commit();return {'reply':answer}
    finally:c.close()
@app.get('/api/memory')
def memory(x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key);c=db()
    try:return {'facts':[dict(r) for r in c.execute('SELECT key,text,ts FROM facts ORDER BY ts DESC')], 'lessons':[dict(r) for r in c.execute('SELECT phrase,reply,uses,ts FROM taught ORDER BY ts DESC')], 'habits':habit_summary(c), 'settings':{'save_chats':setting(c,'save_chats','1')=='1','habits':setting(c,'habits','1')=='1','suggest_on':setting(c,'suggest_on','1')=='1'}, 'personality':(c.execute("SELECT value FROM settings WHERE key='personality'").fetchone() or {'value':''})['value']}
    finally:c.close()
@app.post('/api/habit')
def add_habit(body:dict,x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key); kind=str(body.get('kind','')); target=str(body.get('target','')).strip().lower()
    if kind not in ('open','routine') or not target or len(target)>120: raise HTTPException(400,'Invalid habit event')
    c=db()
    try:
        if setting(c,'habits','1')=='1':
            c.execute('INSERT INTO habits VALUES(?,?,?)',(time.time(),kind,target))
            c.execute('DELETE FROM habits WHERE rowid <= (SELECT MAX(rowid) FROM habits)-5000')
        c.commit();return {'ok':True}
    finally:c.close()

@app.get('/api/history')
def history(x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key);c=db()
    try:return {'messages':[dict(r) for r in c.execute('SELECT id,ts,role,text FROM chats ORDER BY id DESC LIMIT 200')]}
    finally:c.close()
@app.put('/api/personality')
def personality(body:TextIn,x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key);c=db()
    try:set_setting(c,'personality',body.text[:12000]);c.commit();return {'ok':True}
    finally:c.close()
@app.put('/api/settings')
def settings(body:SettingIn,x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key);c=db()
    try:
        if body.key not in ('save_chats','habits','suggest_on'):raise HTTPException(400,'Unknown setting')
        set_setting(c,body.key,1 if body.value else 0);c.commit();return {'ok':True}
    finally:c.close()
@app.delete('/api/facts/{key}')
def delete_fact(key:str,x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key);c=db()
    try:c.execute('DELETE FROM facts WHERE key=?',(key,));c.commit();return {'ok':True}
    finally:c.close()
@app.delete('/api/lessons/{phrase}')
def delete_lesson(phrase:str,x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key);c=db()
    try:c.execute('DELETE FROM taught WHERE phrase=?',(norm(phrase),));c.commit();return {'ok':True}
    finally:c.close()
@app.delete('/api/history')
def clear_history(x_aethera_key:Optional[str]=Header(None)):
    auth(x_aethera_key);c=db()
    try:c.execute('DELETE FROM chats');c.commit();return {'ok':True}
    finally:c.close()

if __name__=='__main__':
    import uvicorn
    uvicorn.run('server:app',host='0.0.0.0',port=int(os.environ.get('PORT','8000')))
