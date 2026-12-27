const REPO = process.env.GH_REPO || "Humoyun-max/binafsha-apteka";
const GH_TOKEN = process.env.GH_ISSUE_TOKEN;
const BOT_TOKEN = process.env.STATS_BOT_TOKEN;
const BOT_PASS = process.env.STATS_BOT_PASSWORD;
const GH_API = "https://api." + "github.com";
const TG_API = "https://api." + "telegram.org";
const IGNORED_PHONES = [];

const MAIN_MENU = {
  inline_keyboard: [
    [{ text: "👥 Registratsiyalar", callback_data: "m_regs" }, { text: "💵 Bugungi savdo", callback_data: "m_day" }],
    [{ text: "💰 Oylik savdo", callback_data: "m_month" }, { text: "💎 Yillik savdo", callback_data: "m_year" }],
    [{ text: "🔥 Top dorilar", callback_data: "m_top" }, { text: "📦 Oxirgi buyurtmalar", callback_data: "m_recent" }],
    [{ text: "👑 Doimiy mijozlar", callback_data: "m_clients" }]
  ]
};

const BACK_MENU = {
  inline_keyboard: [
    [{ text: "⬅️ Orqaga", callback_data: "m_back" }]
  ]
};

async function ghGet(path) {
  const r = await fetch(`${GH_API}/repos/${REPO}/contents/${path}?t=${Date.now()}`, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Cache-Control": "no-cache",
      "User-Agent": "binafsha-stats"
    }
  });
  if (!r.ok) return { data: [], sha: null };
  const j = await r.json();
  let txt = "";
  if (j.content) {
    txt = Buffer.from(j.content, "base64").toString("utf8").trim();
  } else if (j.sha) {
    const rb = await fetch(`${GH_API}/repos/${REPO}/git/blobs/${j.sha}`, {
      headers: {
        Authorization: `Bearer ${GH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "binafsha-stats"
      }
    });
    if (rb.ok) {
      const jb = await rb.json();
      txt = Buffer.from(jb.content || "", "base64").toString("utf8").trim();
    }
  }
  let data = [];
  try {
    data = txt ? JSON.parse(txt) : [];
    if (Array.isArray(data)) data = data.filter(x => !String(x.phone || "").includes("("));
  } catch {
    data = [];
  }
  return { data: Array.isArray(data) ? data : [], sha: j.sha };
}

async function ghPut(path, data, sha, message) {
  const body = {
    message,
    content: Buffer.from(JSON.stringify(data, null, 2), "utf8").toString("base64")
  };
  if (sha) body.sha = sha;
  await fetch(`${GH_API}/repos/${REPO}/contents/${path}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "binafsha-stats"
    },
    body: JSON.stringify(body)
  });
}

async function tgCall(method, payload) {
  await fetch(`${TG_API}/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

async function tgSend(chatId, text, replyMarkup = null) {
  const payload = { chat_id: chatId, text };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  await tgCall("sendMessage", payload);
}

async function tgEdit(chatId, messageId, text, replyMarkup = BACK_MENU) {
  const safeText = text.length > 4000 ? text.slice(0, 3980) + "\n..." : text;
  await tgCall("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: safeText,
    reply_markup: replyMarkup
  });
}

const fmtSum = (n) => `${Number(n || 0).toLocaleString("en-US")} soʻm`;

function formatReg(r, idx) {
  const prefix = idx !== null ? `${idx + 1}. ` : "";
  const dev = r.device ? `\nGadjet: ${r.device}` : "";
  return `${prefix}Ism: ${r.name}\nTel: ${r.phone}${dev}\nVaqti: ${r.date} ${r.time}`;
}

function getUniqueRegistrations(regList, visitList) {
  const map = new Map();
  const addRow = (row) => {
    const name = String(row.name || "").trim();
    const phone = String(row.phone || "").trim();
    if (!name || !phone || name === "Mehmon (Guest mode)" || phone === "Kiritilmagan") return;
    const digits = phone.replace(/\D/g, "");
    if (!digits.startsWith("998") || digits.length !== 12) return;
    if (IGNORED_PHONES.some((p) => digits.endsWith(p))) return;
    const key = digits.length >= 9 ? digits.slice(-9) : `${name.toLowerCase()}_${phone}`;
    if (!map.has(key)) {
      map.set(key, {
        name,
        phone,
        device: row.device || "",
        date: row.date || "",
        time: row.time || ""
      });
    } else if (row.device && !map.get(key).device) {
      map.get(key).device = row.device;
    }
  };
  for (const r of regList) addRow(r);
  for (const v of visitList) addRow(v);
  return [...map.values()];
}

function buildListText(header, items, formatter) {
  if (!items.length) return `${header}\n\nHozircha maʼlumot yoʻq.`;
  let buf = `${header}\n\n`;
  for (let i = 0; i < items.length; i++) {
    const line = `${formatter(items[i], i)}\n\n`;
    if (buf.length + line.length > 3900) break;
    buf += line;
  }
  return buf.trim();
}

function tashkentNow() {
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tashkent",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(now);
  return { date, time };
}

async function getSectionText(action) {
  const { date } = tashkentNow();
  const curMonth = date.slice(0, 7);
  const curYear = date.slice(0, 4);

  if (action === "m_regs") {
    const [regsFile, visitsFile] = await Promise.all([
      ghGet("registrations.json"),
      ghGet("visits.json")
    ]);
    const uniqueList = getUniqueRegistrations(regsFile.data, visitsFile.data);
    return buildListText(
      `👥 Jami registratsiya qilganlar: ${uniqueList.length} ta`,
      uniqueList,
      formatReg
    );
  }

  if (action === "m_day") {
    const ordersFile = await ghGet("orders.json");
    const list = ordersFile.data.filter((o) => String(o.date || "") === date);
    const totalSum = list.reduce((s, o) => s + (Number(o.sum) || 0), 0);
    return buildListText(
      `💵 Bugungi (${date}) savdo:\nBuyurtmalar: ${list.length} ta\nJami summa: ${fmtSum(totalSum)}`,
      list,
      (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar: ${o.items}\n   Vaqt: ${o.time}`
    );
  }

  if (action === "m_month") {
    const ordersFile = await ghGet("orders.json");
    const list = ordersFile.data.filter((o) => String(o.date || "").startsWith(curMonth));
    const totalSum = list.reduce((s, o) => s + (Number(o.sum) || 0), 0);
    return buildListText(
      `💰 Shu oyda (${curMonth}) savdo:\nBuyurtmalar: ${list.length} ta\nJami summa: ${fmtSum(totalSum)}`,
      list,
      (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar: ${o.items}\n   Vaqt: ${o.date} ${o.time}`
    );
  }

  if (action === "m_year") {
    const ordersFile = await ghGet("orders.json");
    const list = ordersFile.data.filter((o) => String(o.date || "").startsWith(curYear));
    const totalSum = list.reduce((s, o) => s + (Number(o.sum) || 0), 0);
    return buildListText(
      `💎 Shu yilda (${curYear}) savdo:\nBuyurtmalar: ${list.length} ta\nJami summa: ${fmtSum(totalSum)}`,
      list,
      (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar: ${o.items}\n   Vaqt: ${o.date} ${o.time}`
    );
  }

  if (action === "m_top") {
    const ordersFile = await ghGet("orders.json");
    const counts = new Map();
    for (const o of ordersFile.data) {
      const lines = String(o.items || "").split(/\n+/);
      for (const raw of lines) {
        const cleaned = raw
          .replace(/^-\s*/, "")
          .replace(/\s*[—–-]\s*\d+.*$/, "")
          .trim();
        if (cleaned.length >= 2) {
          counts.set(cleaned, (counts.get(cleaned) || 0) + 1);
        }
      }
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    return buildListText(
      `🔥 Eng koʻp sotilgan Top-${top.length} dorilar:`,
      top,
      (item, i) => `${i + 1}. ${item[0]} — ${item[1]} marta`
    );
  }

  if (action === "m_recent") {
    const ordersFile = await ghGet("orders.json");
    const recent = [...ordersFile.data].reverse().slice(0, 10);
    return buildListText(
      `📦 Eng soʻnggi ${recent.length} ta buyurtma:`,
      recent,
      (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar: ${o.items}\n   Vaqt: ${o.date} ${o.time}`
    );
  }

  if (action === "m_clients") {
    const ordersFile = await ghGet("orders.json");
    const clients = new Map();
    for (const o of ordersFile.data) {
      const name = String(o.name || "").trim();
      const phone = String(o.phone || "").trim();
      if (!phone) continue;
      const digits = phone.replace(/\D/g, "");
      const key = digits.length >= 9 ? digits.slice(-9) : phone;
      const prev = clients.get(key) || { name, phone, count: 0, total: 0 };
      prev.name = name || prev.name;
      prev.count += 1;
      prev.total += Number(o.sum) || 0;
      clients.set(key, prev);
    }
    const topClients = [...clients.values()]
      .sort((a, b) => b.count - a.count || b.total - a.total)
      .slice(0, 10);
    return buildListText(
      `👑 Eng faol Top-${topClients.length} doimiy mijozlar:`,
      topClients,
      (c, i) => `${i + 1}. ${c.name} (${c.phone})\n   Buyurtmalar: ${c.count} marta\n   Jami xarid: ${fmtSum(c.total)}`
    );
  }

  return "📊 Binafsha Apteka — Statistika menyusi:";
}

module.exports = async function handler(req, res) {
  if (req.method === "GET") {
    try {
      const repo = process.env.GITHUB_REPO || "Humoyun-max/binafsha-apteka";
      const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
      const gh = await fetch(`${GH_API}/repos/${repo}/contents/orders.json`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          Accept: "application/vnd.github+json"
        }
      });
      const data = gh.ok ? await gh.json() : null;
      const orders = data && data.content
        ? JSON.parse(Buffer.from(data.content, "base64").toString("utf8"))
        : [];
      const counts = {};
      for (const o of orders) {
        if (o.status === "cancelled") continue;
        for (const it of (o.items || [])) {
          const name = String(it.name || "").trim();
          if (!name) continue;
          counts[name] = (counts[name] || 0) + (Number(it.qty) || 1);
        }
      }
      const top = Object.entries(counts)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
      return res.status(200).json({ ok: true, top });
    } catch (e) {
      return res.status(200).json({ ok: true, top: [] });
    }
  }
  if (req.method !== "POST") {
    return res.status(200).json({ ok: true });
  }

  try {
    let body = req.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        body = {};
      }
    }
    body = body || {};

    if (body.callback_query && body.callback_query.message) {
      const cb = body.callback_query;
      const chatId = cb.message.chat.id;
      const messageId = cb.message.message_id;
      const action = String(cb.data || "");

      await tgCall("answerCallbackQuery", { callback_query_id: cb.id });

      const authFile = await ghGet("stats-auth.json");
      if (!authFile.data.includes(chatId)) {
        await tgSend(chatId, "Botdan foydalanish uchun parolni kiriting:");
        return res.status(200).json({ ok: true });
      }

      if (action === "m_back") {
        await tgEdit(chatId, messageId, "📊 Binafsha Apteka — Statistika menyusi:", MAIN_MENU);
        return res.status(200).json({ ok: true });
      }

      const sectionText = await getSectionText(action);
      await tgEdit(chatId, messageId, sectionText, BACK_MENU);
      return res.status(200).json({ ok: true });
    }

    if (body.message && body.message.chat) {
      const chatId = body.message.chat.id;
      const text = String(body.message.text || "").trim();

      const authFile = await ghGet("stats-auth.json");
      const isAuth = authFile.data.includes(chatId);

      if (!isAuth) {
        if (text && BOT_PASS && text === BOT_PASS) {
          await tgCall("deleteMessage", { chat_id: chatId, message_id: body.message.message_id });
          authFile.data.push(chatId);
          await ghPut("stats-auth.json", authFile.data, authFile.sha, "Authorize stats chat");
          await tgSend(chatId, "✅ Parol toʻgʻri.", { remove_keyboard: true });
          await tgSend(chatId, "📊 Binafsha Apteka — Statistika menyusi:", MAIN_MENU);
        } else {
          await tgSend(chatId, "Botdan foydalanish uchun parolni kiriting:");
        }
        return res.status(200).json({ ok: true });
      }

      const legacyMap = {
        "👥 Registratsiyalar": "m_regs",
        "💵 Bugungi savdo": "m_day",
        "💰 Oylik savdo": "m_month",
        "💎 Yillik savdo": "m_year",
        "🔥 Top dorilar": "m_top",
        "📦 Oxirgi buyurtmalar": "m_recent",
        "👑 Doimiy mijozlar": "m_clients"
      };

      if (legacyMap[text]) {
        await tgSend(chatId, "⌨️ Pastki menyu yopildi.", { remove_keyboard: true });
        const sectionText = await getSectionText(legacyMap[text]);
        await tgSend(chatId, sectionText, BACK_MENU);
        return res.status(200).json({ ok: true });
      }

      await tgSend(chatId, "📊 Binafsha Apteka — Statistika menyusi:", MAIN_MENU);
      return res.status(200).json({ ok: true });
    }

    const isGuest = body.guest === true;
    const name = isGuest ? "Mehmon (Guest mode)" : String(body.name || "").trim().slice(0, 80);
    const phone = isGuest ? "Kiritilmagan" : String(body.phone || "").trim().slice(0, 40);
    const device = String(body.device || "").trim().slice(0, 40);
    if (!isGuest && (!name || !phone || name === "Mehmon" || phone === "Kiritilmagan")) {
      return res.status(200).json({ ok: true, skipped: "empty" });
    }

    const digits = phone.replace(/\D/g, "");
        if (!isGuest && (!digits.startsWith("998") || digits.length !== 12)) {
      return res.status(200).json({ ok: true, skipped: "incomplete_phone" });
    }
    if (!isGuest && IGNORED_PHONES.some((p) => digits.endsWith(p))) {
      return res.status(200).json({ ok: true, skipped: "owner" });
    }

    const { date, time } = tashkentNow();
    const entry = { name, phone, ...(device ? { device } : {}), date, time };

    const authFile = await ghGet("stats-auth.json");
    let alertText = "";

    if (!isGuest) {
      const [regsFile, visitsFile] = await Promise.all([
        ghGet("registrations.json"),
        ghGet("visits.json")
      ]);
      const phoneKey = digits.length >= 9 ? digits.slice(-9) : phone;
      const alreadyExists =
        regsFile.data.some((r) => String(r.phone || "").replace(/\D/g, "").endsWith(phoneKey)) ||
        visitsFile.data.some((v) => String(v.phone || "").replace(/\D/g, "").endsWith(phoneKey));

      if (!alreadyExists) {
        regsFile.data.push(entry);
        await ghPut("registrations.json", regsFile.data, regsFile.sha, "Log new registration");
        alertText = `🆕 Yangi registratsiya:\n\n${formatReg(entry, null)}`;
      }
    }

    const visitsFile = await ghGet("visits.json");
    visitsFile.data.push(entry);
    await ghPut("visits.json", visitsFile.data, visitsFile.sha, "Log site visit");

    if (alertText) {
      for (const cid of authFile.data) {
        await tgSend(cid, alertText);
        await tgSend(cid, "📊 Binafsha Apteka — Statistika menyusi:", MAIN_MENU);
      }
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(200).json({ ok: false, error: String((err && err.message) || err) });
  }
};
