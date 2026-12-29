const mime={
  ".html":"text/html; charset=utf-8",
  ".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8",
  ".json":"application/json"
};

const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");

  if(req.method==="GET"&&url.pathname==="/api/state"){
    res.writeHead(200,{"content-type":"application/json"});
    res.end(JSON.stringify({
      db,
      ai:!!(process.env.GEMINI_API_KEY||process.env.ANTHROPIC_API_KEY),
      provider:process.env.GEMINI_API_KEY?"Gemini":process.env.ANTHROPIC_API_KEY?"Claude":"offline"
    }));
    return;
  }

  if(req.method==="POST"&&url.pathname==="/api/chat"){
    let body="";
    for await(const chunk of req) body+=chunk;
    try{
      const q=safeText(JSON.parse(body).text,4000);
      const out=await handleChat(q);
      sendChat(q,out.reply);
      res.writeHead(200,{"content-type":"application/json"});
      res.end(JSON.stringify(out));
    }catch(e){
      console.error("Chat handler error:",e);
      res.writeHead(500,{"content-type":"application/json"});
      res.end(JSON.stringify({
        reply:"Something went wrong while processing that message.",
        actions:[]
      }));
    }
    return;
  }

  if(req.method==="POST"&&url.pathname==="/api/settings"){
    let body="";
    for await(const chunk of req) body+=chunk;
    try{
      const patch=JSON.parse(body);
      db.settings={...db.settings,...patch};
      save();
      res.writeHead(200,{"content-type":"application/json"});
      res.end(JSON.stringify({ok:true,settings:db.settings}));
    }catch{
      res.writeHead(400);
      res.end("Bad request");
    }
    return;
  }

  if(req.method==="POST"&&url.pathname==="/api/clear-history"){
    db.chats=[];
    save();
    res.writeHead(200,{"content-type":"application/json"});
    res.end('{"ok":true}');
    return;
  }

  if(req.method==="POST"&&url.pathname==="/api/forget"){
    db.facts=[];
    db.taught=[];
    db.chats=[];
    db.habits=[];
    db.suggestions=[];
    db.profile={name:null};
    save();
    res.writeHead(200,{"content-type":"application/json"});
    res.end('{"ok":true}');
    return;
  }

  let file=path.join(
    __dirname,
    url.pathname==="/"?"index.html":decodeURIComponent(url.pathname)
  );

  if(!file.startsWith(__dirname)){
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(file,(err,data)=>{
    if(err){
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200,{
      "content-type":mime[path.extname(file)]||"application/octet-stream"
    });
    res.end(data);
  });
});

server.listen(PORT,"0.0.0.0",()=>{
  console.log(`AETHERA web listening on ${PORT}`);
});om",
  discord: "https://discord.com/app",
  tiktok: "https://tiktok.com",
  reddit: "https://reddit.com",
  netflix: "https://netflix.com",
  spotify: "https://open.spotify.com"
};

function searchUrl(engine, term) {
  const q = encodeURIComponent(term);
  return ({
    google: `https://www.google.com/search?q=${q}`,
    youtube: `https://www.youtube.com/results?search_query=${q}`,
    amazon: `https://www.amazon.com/s?k=${q}`,
    maps: `https://www.google.com/maps/search/${q}`,
    wikipedia: `https://en.wikipedia.org/w/index.php?search=${q}`,
    reddit: `https://www.reddit.com/search/?q=${q}`
  })[engine];
}

async function handleChat(raw) {
  let q = safeText(raw, 4000).replace(/^\s*(?:hey\s+)?aethera[,:]?\s*/i, "").trim();
  let low = q.toLowerCase();

  if (!q) return { reply: "Hello.", actions: [] };

  if (secret.test(q))
    return { reply: "That looks like a password, PIN or card number. I'd rather not see those, so I won't save it or send it anywhere.", actions: [] };

  if (/^forget everything$/i.test(low)) {
    db.facts = [];
    db.taught = [];
    db.chats = [];
    db.habits = [];
    db.suggestions = [];
    save();
    return { reply: "I've cleared AETHERA's learned facts, lessons, habits and saved chat history.", actions: [] };
  }

  if (/^what do you know about me$/.test(low))
    return { reply: db.facts.length ? db.facts.map(x => "• " + x.text).join("\n") : "I haven't learned any facts about you yet.", actions: [] };

  if (/^my habits$/.test(low))
    return { reply: db.habits.length ? `I've recorded ${db.habits.length} web actions. I only track the type of action and its label, not your search terms.` : "I haven't learned any web habits yet.", actions: [] };

  if (/^brain status$/.test(low))
    return {
      reply: `Chat model: ${process.env.GEMINI_API_KEY ? "Gemini connected" : process.env.ANTHROPIC_API_KEY ? "Claude connected" : "Offline / taught responses"}\nSaved chats: ${db.settings.save_chats ? "on" : "off"}\nHabit learning: ${db.settings.habits ? "on" : "off"}`,
      actions: []
    };

  if (/^stop learning my habits$/.test(low)) {
    db.settings.habits = false;
    save();
    return { reply: "Habit learning is off.", actions: [] };
  }

  if (/^start learning my habits$/.test(low)) {
    db.settings.habits = true;
    save();
    return { reply: "Habit learning is on.", actions: [] };
  }

  if (/^stop suggestions$/.test(low)) {
    db.settings.suggest_on = false;
    save();
    return { reply: "Suggestions are off.", actions: [] };
  }

  if (/^start suggestions$/.test(low)) {
    db.settings.suggest_on = true;
    save();
    return { reply: "Suggestions are on.", actions: [] };
  }

  if (/^forget my name$/.test(low)) {
    db.profile.name = null;
    save();
    return { reply: "All right. I've forgotten your name.", actions: [] };
  }

  let m;

  if ((m = low.match(/^call me (.+)$/))) {
    db.profile.name = m[1].slice(0, 60);
    save();
    return { reply: `Nice to meet you, ${db.profile.name}.`, actions: [] };
  }

  if ((m = low.match(/^forget that (.+)$/))) {
    const n = norm(m[1]);
    const old = db.facts.find(x => norm(x.text).includes(n) || norm(x.key).includes(n));

    if (old) {
      db.facts = db.facts.filter(x => x !== old);
      save();
      return { reply: `All right. I've forgotten: ${old.text}.`, actions: [] };
    }

    return { reply: "I couldn't find a matching fact to forget.", actions: [] };
  }

  if ((m = low.match(/^when i say ["']?(.+?)["']?,?\s+(?:then )?(?:you )?(?:should )?(?:say|reply|respond)(?: with)?\s*["']?(.+)$/))) {
    db.taught = db.taught.filter(x => x.phrase !== norm(m[1]));
    db.taught.unshift({ phrase: norm(m[1]), reply: m[2].replace(/["']$/, "") });
    save();
    return { reply: "Understood. I'll use that response next time.", actions: [] };
  }

  if ((m = low.match(/^teach(?: you)?:\s*(.+?)\s*(?:=>|->|=)\s*(.+)$/))) {
    db.taught.unshift({ phrase: norm(m[1]), reply: m[2] });
    save();
    return { reply: "Lesson saved.", actions: [] };
  }

  const taught = db.taught.find(x => x.phrase === norm(q)) ||
    db.taught.find(x => norm(q).length > 4 && norm(q).includes(x.phrase) && x.phrase.length > 4);

  if (taught) return { reply: taught.reply, actions: [] };

  const f = factFrom(q);
  if (f) {
    rememberFact(f);
    save();
    return { reply: `Got it. I'll remember: ${f.text}.`, actions: [] };
  }

  if (/\b(weather|forecast|rain|umbrella)\b/.test(low)) {
    const place = (low.match(/\b(?:in|for)\s+([a-zA-ZÀ-ž .'-]+?)(?:\s+tomorrow|\s+this week|\s+next week|\?|$)/) || [])[1]?.trim();
    const when = /tomorrow/.test(low) ? "tomorrow" : /(this week|7 days|week forecast)/.test(low) ? "week" : "now";

    try {
      return { reply: await getWeather(place, when), actions: [] };
    } catch {
      return { reply: "I couldn't reach the weather service. Check the connection and try again.", actions: [] };
    }
  }

  if (/\b(time|date)\b/.test(low) && /(what|current|today|now|time in)/.test(low))
    return { reply: timeReply(low), actions: [] };

  if ((m = low.match(/^time in (.+)$/)))
    return { reply: `For a world clock, open a world-clock search for ${m[1]}.`, actions: [{ type: "open", url: `https://www.google.com/search?q=${encodeURIComponent("time in " + m[1])}` }] };

  const c = calc(q);
  if (c) return { reply: c, actions: [] };

  if (/^(hi|hello|hey|hiya|good morning|good afternoon|good evening)( aethera)?$/.test(low))
    return { reply: `${new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 18 ? "Good afternoon" : "Good evening"}${db.profile.name ? ", " + db.profile.name : ""}.`, actions: [] };

  if (/\bhow are you\b|\bhow's it going\b|\bwhat's up\b/.test(low))
    return { reply: "Running smoothly. No crashes so far. How are you doing?", actions: [] };

  if (/\b(joke|make me laugh)\b/.test(low))
    return { reply: "Why do programmers prefer dark mode? Because light attracts bugs.", actions: [] };

  if (/\bwho are you\b|\bwhat are you\b|\bwhat's your name\b/.test(low))
    return { reply: "I'm AETHERA, a browser-based assistant. I can chat, learn facts and responses, check weather and time, calculate, search the web and manage your saved memory.", actions: [] };

  if (/^(help|commands|what can you do)$/.test(low))
    return { reply: "Try: remember that ... · my favorite color is ... · what do you know about me · teach: phrase => reply · forget that ... · weather tomorrow · weather in Prague · what time is it · time in Tokyo · calculate 15% of 80 · search for ... · play ... on YouTube · open YouTube · my habits · brain status · stop learning my habits · stop suggestions · help.", actions: [] };

  if ((m = low.match(/^(?:play|watch|put on)\s+(.+?)(?:\s+on youtube)?$/)))
    return { reply: `Searching YouTube for ${m[1]}.`, actions: [{ type: "open", url: searchUrl("youtube", m[1]) }] };

  if ((m = low.match(/^(?:search(?: for)?|look up|google)\s+(.+)$/)))
    return { reply: `Searching Google for ${m[1]}.`, actions: [{ type: "open", url: searchUrl("google", m[1]) }] };

  if ((m = low.match(/^(.+?)\s+on\s+(youtube|amazon|maps|google|wikipedia|reddit)$/)))
    return { reply: `Searching ${m[2]} for ${m[1]}.`, actions: [{ type: "open", url: searchUrl(m[2], m[1]) }] };

  if ((m = low.match(/^(?:open|go to|visit|launch)\s+(.+)$/))) {
    const target = m[1].trim();

    if (sites[target]) {
      habit("open", target);
      return { reply: `Opening ${target}.`, actions: [{ type: "open", url: sites[target] }] };
    }

    if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(target)) {
      habit("open", target);
      return { reply: `Opening ${target}.`, actions: [{ type: "open", url: target.startsWith("http") ? target : "https://" + target }] };
    }
  }

  if (/^check mail$/.test(low))
    return { reply: "Opening Gmail.", actions: [{ type: "open", url: sites.gmail }] };

  if (/^check messages$/.test(low))
    return { reply: "Opening Gmail, Discord and TikTok. Browser permissions may require separate tabs.", actions: [{ type: "open", url: sites.gmail }, { type: "open", url: sites.discord }, { type: "open", url: sites.tiktok }] };

  if (/^timer\s+(\d+)\s*(seconds?|minutes?|hours?)$/.test(low)) {
    const z = low.match(/^timer\s+(\d+)\s*(seconds?|minutes?|hours?)$/);
    return {
      reply: `Timer set for ${z[1]} ${z[2]}.`,
      actions: [{
        type: "timer",
        ms: Number(z[1]) * ({
          second: 1000, seconds: 1000,
          minute: 60000, minutes: 60000,
          hour: 3600000, hours: 3600000
        }[z[2]])
      }]
    };
  }

  if (/\b(close|shut down|restart|lock|sleep my pc|skip ads|open app|launch app)\b/.test(low))
    return { reply: "That action requires access to your operating system or browser extension, which a normal website does not have. I can only perform actions inside this web app and open websites.", actions: [] };

  const ai = await askGemini(q) || await askClaude(q);
  if (ai) return { reply: ai, actions: [] };

  const mood = detectMood(q);
  const moodReplies = {
    tired: "That sounds tiring. Try not to demand too much of yourself at once.",
    down: "I'm sorry things feel difficult right now. You don't have to solve everything at once.",
    stressed: "One thing at a time. What's the most pressing part?",
    angry: "Sounds frustrating. Do you want to tell me what happened?",
    excited: "That's exciting. What are you looking forward to?",
    happy: "I'm glad to hear that."
  };

  if (mood) return { reply: moodReplies[mood] || "I'm listening.", actions: [] };

  return {
    reply: "I don't know how to answer that yet, but I can learn. What should I say when you tell me that? (Use: teach: your phrase => my response.)",
    actions: []
  };
}

function sendChat(q, reply) {
  if (db.settings.save_chats) {
    db.chats.push(
      { ts: Date.now(), role: "user", text: q },
      { ts: Date.now(), role: "assistant", text: reply }
    );
    db.chats = db.chats.slice(-1000);
  }
  save();
}

const mime = {
  ".html": "text/
