
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "aethera.json");

fs.mkdirSync(DATA_DIR, { recursive: true });

const fresh = () => ({
  facts: [],
  taught: [],
  chats: [],
  habits: [],
  suggestions: [],
  settings: {
    llm: "off",
    save_chats: true,
    habits: true,
    suggest_on: true,
    personality: ""
  },
  profile: { name: null }
});

let db = fresh();

try {
  db = { ...fresh(), ...JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) };
} catch {}

function save() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

function norm(s) {
  return String(s).toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function safeText(s, max = 4000) {
  return String(s ?? "").trim().slice(0, max);
}

const secret = /\b(password|passcode|passphrase|pin(?: code| number)?|cvv|cvc|card number|credit card|iban|ssn|social security)\b|\b\d{12,19}\b/i;

const moodPatterns = [
  ["heavy", /\b(?:hurt myself|kill myself|suicid(?:e|al)|end my life)\b/i],
  ["stressed", /\b(?:stressed|overwhelmed|anxious|under pressure|panic(?:king)?)\b/i],
  ["tired", /\b(?:tired|exhausted|sleepy|drained|can't sleep)\b/i],
  ["angry", /\b(?:angry|furious|pissed|annoyed|mad)\b/i],
  ["down", /\b(?:sad|depressed|lonely|miserable|down|awful|terrible|not doing well)\b/i],
  ["excited", /\b(?:excited|can't wait|thrilled|hyped)\b/i],
  ["happy", /\b(?:happy|great|good|amazing|wonderful|fantastic)\b/i]
];

function detectMood(s) {
  for (const [m, p] of moodPatterns) {
    if (p.test(s)) return m;
  }
  return null;
}

function factFrom(s) {
  let m;
  let t = s.trim().replace(/[.!]+$/, "");

  if ((m = t.match(/^remember (?:that )?(.+)$/i))) {
    return { key: "note:" + norm(m[1]).slice(0, 80), text: "You told me: " + m[1] };
  }

  if ((m = t.match(/^my favou?rite ([\w ]+?) is (.+)$/i))) {
    return { key: "favorite " + norm(m[1]), text: `Your favorite ${m[1]} is ${m[2]}` };
  }

  if ((m = t.match(/^i (?:really |absolutely |totally )?(like|love|enjoy|hate|dislike|can't stand) (.+)$/i))) {
    if (
      m[2].split(/\s+/).length <= 6 &&
      !/^(you|it|this|that|them|him|her|when|how|being|the way|to|myself|my life)\b/i.test(m[2])
    ) {
      return {
        key: (/^(like|love|enjoy)$/.test(m[1]) ? "likes:" : "dislikes:") + m[2].toLowerCase(),
        text: `You ${m[1]} ${m[2]}`
      };
    }
  }

  if ((m = t.match(/^i live in (.+)$/i))) {
    return { key: "lives", text: `You live in ${m[1]}` };
  }

  if ((m = t.match(/^i(?:'m| am) from (.+)$/i))) {
    return { key: "from", text: `You're from ${m[1]}` };
  }

  if ((m = t.match(/^i study (.+)$/i))) {
    return { key: "study", text: `You study ${m[1]}` };
  }

  if ((m = t.match(/^my birthday is (.+)$/i))) {
    return { key: "birthday", text: `Your birthday is ${m[1]}` };
  }

  if ((m = t.match(/^my (dog|cat|bird|fish|rabbit|hamster)(?:'s name)? is (?:called |named )?(.+)$/i))) {
    return { key: "pet:" + m[1], text: `You have a ${m[1]} named ${m[2]}` };
  }

  return null;
}

function rememberFact(f) {
  db.facts = db.facts.filter(x => x.key !== f.key);
  db.facts.unshift({ ...f, ts: Date.now() });
  db.facts = db.facts.slice(0, 200);
}

function habit(kind, target) {
  if (!db.settings.habits) return;
  db.habits.push({ kind, target, ts: Date.now() });
  db.habits = db.habits.slice(-5000);
  save();
}

function weatherCode(c) {
  const m = {
    0: "clear sky",
    1: "mostly clear",
    2: "partly cloudy",
    3: "overcast",
    45: "fog",
    48: "freezing fog",
    51: "light drizzle",
    53: "drizzle",
    55: "heavy drizzle",
    61: "light rain",
    63: "rain",
    65: "heavy rain",
    71: "light snow",
    73: "snow",
    75: "heavy snow",
    80: "light showers",
    81: "showers",
    82: "heavy showers",
    95: "thunderstorm",
    96: "thunderstorm with hail",
    99: "thunderstorm with heavy hail"
  };

  return m[c] || "mixed weather";
}

async function getWeather(place, when) {
  const q = place || "Olomouc";

  const geo = await fetch(
    "https://geocoding-api.open-meteo.com/v1/search?" +
    new URLSearchParams({
      name: q,
      count: "1",
      language: "en",
      format: "json"
    })
  ).then(r => r.json());

  const loc = geo.results?.[0];

  if (!loc) return `I couldn't find a place called ${q}.`;

  const u = new URL("https://api.open-meteo.com/v1/forecast");

  u.search = new URLSearchParams({
    latitude: loc.latitude,
    longitude: loc.longitude,
    timezone: "auto",
    forecast_days: "7",
    current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"
  }).toString();

  const d = await fetch(u).then(r => r.json());
  const day = d.daily;
  const i = when === "tomorrow" ? 1 : 0;
  const deg = "°C";

  if (when === "week") {
    return "Forecast for " + loc.name + ":\n" +
      day.time.map((date, j) =>
        `${j === 0 ? "Today" : j === 1 ? "Tomorrow" : date}: ${weatherCode(day.weather_code[j])}, ${Math.round(day.temperature_2m_min[j])}° to ${Math.round(day.temperature_2m_max[j])}${deg}, ${day.precipitation_probability_max[j] || 0}% chance of precipitation`
      ).join("\n");
  }

  if (when === "tomorrow") {
    return `Tomorrow in ${loc.name}: ${weatherCode(day.weather_code[i])}, ${Math.round(day.temperature_2m_min[i])}° to ${Math.round(day.temperature_2m_max[i])}${deg}, ${day.precipitation_probability_max[i] || 0}% chance of precipitation.`;
  }

  return `Right now in ${loc.name}: ${Math.round(d.current.temperature_2m)}°C (feels like ${Math.round(d.current.apparent_temperature)}°C), ${weatherCode(d.current.weather_code)}, wind ${Math.round(d.current.wind_speed_10m)} km/h. Today: ${Math.round(day.temperature_2m_min[0])}° to ${Math.round(day.temperature_2m_max[0])}°C, ${day.precipitation_probability_max[0] || 0}% chance of precipitation.`;
}

function timeReply(q) {
  const d = new Date();
  const time = d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const date = d.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });

  if (/\b(date and time|time and date)\b/.test(q)) return `It's ${time} on ${date}.`;
  if (/\b(date|today)\b/.test(q)) return `It's ${date}.`;
  return `It's ${time}.`;
}

function calc(q) {
  const m = q.match(/(?:what is|calculate|calc)\s+([0-9+\-*/().% ]+)$/i);
  if (!m) return null;

  let expr = m[1].trim().replace(/(\d+(?:\.\d+)?)\s*%/g, "($1/100)");

  if (!/^[\d+\-*/().\s]+$/.test(expr)) return null;

  try {
    const val = Function(`"use strict"; return (${expr})`)();
    return Number.isFinite(val) ? String(val) : "That calculation isn't valid.";
  } catch {
    return "That calculation isn't valid.";
  }
}

// Gemini is the primary online model. Claude remains available as a fallback.
async function askGemini(user) {
  if (!process.env.GEMINI_API_KEY) return null;

  const history = db.settings.save_chats
    ? db.chats.slice(-10)
        .map(x => ({
          role: x.role === "assistant" ? "model" : "user",
          parts: [{ text: x.text }]
        }))
        .filter(x => x.role === "user" || x.role === "model")
    : [];

  const facts = db.facts.slice(0, 30).map(x => x.text).join("\n");

  const sys = `You are AETHERA, a friendly, slightly witty assistant. Keep replies concise (usually 1–3 sentences), natural, and don't claim capabilities the web app doesn't have. Current date: ${new Date().toDateString()}. Facts the user shared:\n${facts}\nPersonality notes:\n${db.settings.personality || "Be friendly, calm and helpful."}`;

  try {
    const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";

    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: [...history, { role: "user", parts: [{ text: user }] }],
          generationConfig: { maxOutputTokens: 500 }
        })
      }
    );

    if (!r.ok) {
      const detail = await r.text();
      console.error("Gemini API error:", r.status, detail.slice(0, 1000));
      return null;
    }

    const d = await r.json();

    return d.candidates?.[0]?.content?.parts
      ?.map(x => x.text || "")
      .join("")
      .trim() || null;
  } catch (e) {
    console.error("Gemini request failed:", e);
    return null;
  }
}

async function askClaude(user) {
  if (!process.env.ANTHROPIC_API_KEY) return null;

  const history = db.settings.save_chats
    ? db.chats.slice(-10)
        .map(x => ({ role: x.role, content: x.text }))
        .filter(x => x.role === "user" || x.role === "assistant")
    : [];

  const facts = db.facts.slice(0, 30).map(x => x.text).join("\n");

  const sys = `You are AETHERA, a friendly, slightly witty assistant. Keep replies concise (usually 1–3 sentences), natural, and don't claim capabilities the web app doesn't have. Current date: ${new Date().toDateString()}. Facts the user shared:\n${facts}\nPersonality notes:\n${db.settings.personality || "Be friendly, calm and helpful."}`;

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: process.env.CLAUDE_MODEL || "claude-3-5-haiku-latest",
        max_tokens: 350,
        system: sys,
        messages: [...history, { role: "user", content: user }]
      })
    });

    if (!r.ok) return null;

    const d = await r.json();

    return d.content
      ?.filter(x => x.type === "text")
      .map(x => x.text)
      .join("")
      .trim() || null;
  } catch {
    return null;
  }
}

const sites = {
  youtube: "https://youtube.com",
  google: "https://google.com",
  gmail: "https://mail.google.com",
  github: "https://github.com",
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
  let q = safeText(raw, 4000)
    .replace(/^\s*(?:hey\s+)?aethera[,:]?\s*/i, "")
    .trim();

  const low = q.toLowerCase();

  if (!q) return { reply: "Hello.", actions: [] };

  if (secret.test(q)) {
    return {
      reply: "That looks like a password, PIN or card number. I'd rather not see those, so I won't save it or send it anywhere.",
      actions: []
    };
  }

  if (/^forget everything$/i.test(low)) {
    db.facts = [];
    db.taught = [];
    db.chats = [];
    db.habits = [];
    db.suggestions = [];
    save();
    return { reply: "I've cleared AETHERA's learned facts, lessons, habits and saved chat history.", actions: [] };
  }

  if (/^what do you know about me$/.test(low)) {
    return {
      reply: db.facts.length
        ? db.facts.map(x => "• " + x.text).join("\n")
        : "I haven't learned any facts about you yet.",
      actions: []
    };
  }

  if (/^my habits$/.test(low)) {
    return {
      reply: db.habits.length
        ? `I've recorded ${db.habits.length} web actions. I only track the type of action and its label, not your search terms.`
        : "I haven't learned any web habits yet.",
      actions: []
    };
  }

  if (/^brain status$/.test(low)) {
    return {
      reply: `Chat model: ${process.env.GEMINI_API_KEY ? "Gemini connected" : process.env.ANTHROPIC_API_KEY ? "Claude connected" : "Offline / taught responses"}\nSaved chats: ${db.settings.save_chats ? "on" : "off"}\nHabit learning: ${db.settings.habits ? "on" : "off"}`,
      actions: []
    };
  }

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
    db.taught.unshift({
      phrase: norm(m[1]),
      reply: m[2].replace(/["']$/, "")
    });
    save();
    return { reply: "Understood. I'll use that response next time.", actions: [] };
  }

  if ((m = low.match(/^teach(?: you)?:\s*(.+?)\s*(?:=>|->|=)\s*(.+)$/))) {
    db.taught.unshift({ phrase: norm(m[1]), reply: m[2] });
    save();
    return { reply: "Lesson saved.", actions: [] };
  }

  const taught =
    db.taught.find(x => x.phrase === norm(q)) ||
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
    const when = /tomorrow/.test(low)
      ? "tomorrow"
      : /(this week|7 days|week forecast)/.test(low)
        ? "week"
        : "now";

    try {
      return { reply: await getWeather(place, when), actions: [] };
    } catch {
      return {
        reply: "I couldn't reach the weather service. Check the connection and try again.",
        actions: []
      };
    }
  }

  if (/\b(time|date)\b/.test(low) && /(what|current|today|now|time in)/.test(low)) {
    return { reply: timeReply(low), actions: [] };
  }

  if ((m = low.match(/^time in (.+)$/))) {
    return {
      reply: `For a world clock, open a world-clock search for ${m[1]}.`,
      actions: [{
        type: "open",
        url: `https://www.google.com/search?q=${encodeURIComponent("time in " + m[1])}`
      }]
    };
  }

  const c = calc(q);
  if (c) return { reply: c, actions: [] };

  if (/^(hi|hello|hey|hiya|good morning|good afternoon|good evening)( aethera)?$/.test(low)) {
    return {
      reply: `${new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 18 ? "Good afternoon" : "Good evening"}${db.profile.name ? ", " + db.profile.name : ""}.`,
      actions: []
    };
  }

  if (/\bhow are you\b|\bhow's it going\b|\bwhat's up\b/.test(low)) {
    return { reply: "Running smoothly. No crashes so far. How are you doing?", actions: [] };
  }

  if (/\b(joke|make me laugh)\b/.test(low)) {
    return { reply: "Why do programmers prefer dark mode? Because light attracts bugs.", actions: [] };
  }

  if (/\bwho are you\b|\bwhat are you\b|\bwhat's your name\b/.test(low)) {
    return {
      reply: "I'm AETHERA, a browser-based assistant. I can chat, learn facts and responses, check weather and time, calculate, search the web and manage your saved memory.",
      actions: []
    };
  }

  if (/^(help|commands|what can you do)$/.test(low)) {
    return {
      reply: "Try: remember that ... · my favorite color is ... · what do you know about me · teach: phrase => reply · forget that ... · weather tomorrow · weather in Prague · what time is it · time in Tokyo · calculate 15% of 80 · search for ... · play ... on YouTube · open YouTube · my habits · brain status · stop learning my habits · stop suggestions · help.",
      actions: []
    };
  }

  if ((m = low.match(/^(?:play|watch|put on)\s+(.+?)(?:\s+on youtube)?$/))) {
    return {
      reply: `Searching YouTube for ${m[1]}.`,
      actions: [{ type: "open", url: searchUrl("youtube", m[1]) }]
    };
  }

  if ((m = low.match(/^(?:search(?: for)?|look up|google)\s+(.+)$/))) {
    return {
      reply: `Searching Google for ${m[1]}.`,
      actions: [{ type: "open", url: searchUrl("google", m[1]) }]
    };
  }

  if ((m = low.match(/^(.+?)\s+on\s+(youtube|amazon|maps|google|wikipedia|reddit)$/))) {
    return {
      reply: `Searching ${m[2]} for ${m[1]}.`,
      actions: [{ type: "open", url: searchUrl(m[2], m[1]) }]
    };
  }

  if ((m = low.match(/^(?:open|go to|visit|launch)\s+(.+)$/))) {
    const target = m[1].trim();

    if (sites[target]) {
      habit("open", target);
      return {
        reply: `Opening ${target}.`,
        actions: [{ type: "open", url: sites[target] }]
      };
    }

    if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(target)) {
      habit("open", target);
      return {
        reply: `Opening ${target}.`,
        actions: [{
          type: "open",
          url: target.startsWith("http") ? target : "https://" + target
        }]
      };
    }
  }

  if (/^check mail$/.test(low)) {
    return {
      reply: "Opening Gmail.",
      actions: [{ type: "open", url: sites.gmail }]
    };
  }

  if (/^check messages$/.test(low)) {
    return {
      reply: "Opening Gmail, Discord and TikTok. Browser permissions may require separate tabs.",
      actions: [
        { type: "open", url: sites.gmail },
        { type: "open", url: sites.discord },
        { type: "open", url: sites.tiktok }
      ]
    };
  }

  if (/^timer\s+(\d+)\s*(seconds?|minutes?|hours?)$/.test(low)) {
    const z = low.match(/^timer\s+(\d+)\s*(seconds?|minutes?|hours?)$/);

    return {
      reply: `Timer set for ${z[1]} ${z[2]}.`,
      actions: [{
        type: "timer",
        ms: Number(z[1]) * ({
          second: 1000,
          seconds: 1000,
          minute: 60000,
          minutes: 60000,
          hour: 3600000,
          hours: 3600000
        }[z[2]])
      }]
    };
  }

  if (/\b(close|shut down|restart|lock|sleep my pc|skip ads|open app|launch app)\b/.test(low)) {
    return {
      reply: "That action requires access to your operating system or browser extension, which a normal website does not have. I can only perform actions inside this web app and open websites.",
      actions: []
    };
  }

  const ai = await askGemini(q)^(?:open|go to|visit|launch)\s+(.+)$/))) {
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
