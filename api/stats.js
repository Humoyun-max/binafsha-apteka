const REPO = process.env.GH_REPO || "Humoyun-max/binafsha-apteka";
const GH_TOKEN = process.env.GH_ISSUE_TOKEN;
const BOT_TOKEN = process.env.STATS_BOT_TOKEN;
const BOT_PASS = process.env.STATS_BOT_PASSWORD;
const GH_API = "https://api." + "github.com";
const TG_API = "https://api." + "telegram.org";
const IGNORED_PHONES = ["939368020"];

async function ghGet(path) {
  const r = await fetch(`${GH_API}/repos/${REPO}/contents/${path}`, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "binafsha-stats"
    }
  });
  if (!r.ok) return { data: [], sha: null };
  const j = await r.json();
  const txt = Buffer.from(j.content || "", "base64").toString("utf8").trim();
  let data = [];
  try {
    data = txt ? JSON.parse(txt) : [];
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

async function tgSend(chatId, text, withMenu = false) {
  const payload = { chat_id: chatId, text };
  if (withMenu) {
    payload.reply_markup = {
      keyboard: [
        [{ text: "📅 Oyda kirganlar" }, { text: "📆 Yilda kirganlar" }],
        [{ text: "💰 Oylik savdo" }, { text: "💎 Yillik savdo" }],
        [{ text: "📊 Statistika" }]
      ],
      resize_keyboard: true
    };
  }
  await fetch(`${TG_API}/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

const fmtSum = (n) => `${Number(n || 0).toLocaleString("en-US")} soʻm`;

function formatVisit(v, idx) {
  const prefix = idx !== null ? `${idx + 1}. ` : "";
  return `${prefix}Ism: ${v.name}\nTel: ${v.phone}\nKirgan vaqti: ${v.date} ${v.time}`;
}

async function sendChunked(chatId, header, items, formatter = formatVisit) {
  if (!items.length) {
    await tgSend(chatId, `${header}\n\nHozircha maʼlumot yoʻq.`, true);
    return;
  }
  let buf = `${header}\n\n`;
  for (let i = 0; i < items.length; i++) {
    const line = `${formatter(items[i], i)}\n\n`;
    if (buf.length + line.length > 3500) {
      await tgSend(chatId, buf.trim(), true);
      buf = "";
    }
    buf += line;
  }
  if (buf.trim()) await tgSend(chatId, buf.trim(), true);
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

module.exports = async function handler(req, res) {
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

    if (body.message && body.message.chat) {
      const chatId = body.message.chat.id;
      const text = String(body.message.text || "").trim();

      const authFile = await ghGet("stats-auth.json");
      const isAuth = authFile.data.includes(chatId);

      if (!isAuth) {
        if (text && BOT_PASS && text === BOT_PASS) {
          authFile.data.push(chatId);
          await ghPut("stats-auth.json", authFile.data, authFile.sha, "Authorize stats chat");
          await tgSend(chatId, "Parol toʻgʻri. Quyidagi menyudan tanlang:", true);
        } else {
          await tgSend(chatId, "Botdan foydalanish uchun parolni kiriting:");
        }
        return res.status(200).json({ ok: true });
      }

      const { date } = tashkentNow();
      const curMonth = date.slice(0, 7);
      const curYear = date.slice(0, 4);

      if (text === "📅 Oyda kirganlar") {
        const visitsFile = await ghGet("visits.json");
        const list = visitsFile.data.filter((v) => String(v.date || "").startsWith(curMonth));
        await sendChunked(chatId, `📅 Shu oyda (${curMonth}) kirganlar soni: ${list.length}`, list);
        return res.status(200).json({ ok: true });
      }

      if (text === "📆 Yilda kirganlar") {
        const visitsFile = await ghGet("visits.json");
        const list = visitsFile.data.filter((v) => String(v.date || "").startsWith(curYear));
        await sendChunked(chatId, `📆 Shu yilda (${curYear}) kirganlar soni: ${list.length}`, list);
        return res.status(200).json({ ok: true });
      }

      if (text === "💰 Oylik savdo") {
        const ordersFile = await ghGet("orders.json");
        const list = ordersFile.data.filter((o) => String(o.date || "").startsWith(curMonth));
        const totalSum = list.reduce((s, o) => s + (Number(o.sum) || 0), 0);
        await sendChunked(
          chatId,
          `💰 Shu oyda (${curMonth}) savdo:\nBuyurtmalar: ${list.length} ta\nJami summa: ${fmtSum(totalSum)}`,
          list,
          (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar: ${o.items}\n   Vaqt: ${o.date} ${o.time}`
        );
        return res.status(200).json({ ok: true });
      }

      if (text === "💎 Yillik savdo") {
        const ordersFile = await ghGet("orders.json");
        const list = ordersFile.data.filter((o) => String(o.date || "").startsWith(curYear));
        const totalSum = list.reduce((s, o) => s + (Number(o.sum) || 0), 0);
        await sendChunked(
          chatId,
          `💎 Shu yilda (${curYear}) savdo:\nBuyurtmalar: ${list.length} ta\nJami summa: ${fmtSum(totalSum)}`,
          list,
          (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar: ${o.items}\n   Vaqt: ${o.date} ${o.time}`
        );
        return res.status(200).json({ ok: true });
      }

      if (text === "📊 Statistika") {
        const visitsFile = await ghGet("visits.json");
        const rows = visitsFile.data;
        if (!rows.length) {
          await tgSend(chatId, "📊 Statistika\n\nHozircha tashriflar yoʻq.", true);
          return res.status(200).json({ ok: true });
        }

        const people = new Map();
        const hours = new Map();
        let guestCount = 0;

        for (const v of rows) {
          const vName = String(v.name || "").trim();
          const vPhone = String(v.phone || "").trim();
          if (vName === "Mehmon (Guest mode)" || vPhone === "Kiritilmagan") {
            guestCount++;
          } else if (vName || vPhone) {
            const pKey = `${vName}|||${vPhone}`;
            people.set(pKey, (people.get(pKey) || 0) + 1);
          }

          const hMatch = String(v.time || "").match(/^(\d{1,2}):/);
          if (hMatch) {
            const h = parseInt(hMatch[1], 10);
            if (h >= 0 && h <= 23) hours.set(h, (hours.get(h) || 0) + 1);
          }
        }

        let topPersonLine = "Hozircha yoʻq";
        let topPersonCount = 0;
        for (const [k, cnt] of people.entries()) {
          if (cnt > topPersonCount) {
            topPersonCount = cnt;
            const [n, p] = k.split("|||");
            topPersonLine = `${n} (${p}) — ${cnt} marta`;
          }
        }

        let topHourLine = "Aniqlanmadi";
        let topHourCount = 0;
        for (const [h, cnt] of hours.entries()) {
          if (cnt > topHourCount) {
            topHourCount = cnt;
            const start = String(h).padStart(2, "0") + ":00";
            const end = String((h + 1) % 24).padStart(2, "0") + ":00";
            topHourLine = `${start} dan ${end} gacha (${cnt} marta)`;
          }
        }

        const statMsg =
          `📊 Sayt statistikasi\n\n` +
          `Jami tashriflar: ${rows.length} ta\n` +
          `Mehmon rejimida: ${guestCount} ta\n` +
          `Eng koʻp kirgan odam: ${topPersonLine}\n` +
          `Eng koʻp kirilgan vaqt: ${topHourLine}`;

        await tgSend(chatId, statMsg, true);
        return res.status(200).json({ ok: true });
      }

      await tgSend(chatId, "Menyudan tanlang:", true);
      return res.status(200).json({ ok: true });
    }

    if (body.type === "order") {
      const name = String(body.name || "").trim().slice(0, 80);
      const phone = String(body.phone || "").trim().slice(0, 40);
      const sum = Math.max(0, Number(body.sum) || 0);
      const items = String(body.items || "").trim().slice(0, 800);
      if (!name || !phone || sum <= 0) {
        return res.status(200).json({ ok: true, skipped: "bad_order" });
      }
      const digits = phone.replace(/\D/g, "");
      if (IGNORED_PHONES.some((p) => digits.endsWith(p))) {
        return res.status(200).json({ ok: true, skipped: "owner" });
      }
      const { date, time } = tashkentNow();
      const ordersFile = await ghGet("orders.json");
      ordersFile.data.push({ name, phone, sum, items, date, time });
      await ghPut("orders.json", ordersFile.data, ordersFile.sha, "Log order sale");
      return res.status(200).json({ ok: true });
    }

    const isGuest = body.guest === true;
    const name = isGuest ? "Mehmon (Guest mode)" : String(body.name || "").trim().slice(0, 80);
    const phone = isGuest ? "Kiritilmagan" : String(body.phone || "").trim().slice(0, 40);
    if (!isGuest && (!name || !phone || name === "Mehmon" || phone === "Kiritilmagan")) {
      return res.status(200).json({ ok: true, skipped: "empty" });
    }

    const digits = phone.replace(/\D/g, "");
    if (!isGuest && IGNORED_PHONES.some((p) => digits.endsWith(p))) {
    const digits = phone.replace(/\D/g, "");
    if (!isGuest && IGNORED_PHONES.some((p) => digits.endsWith(p))) {
      return res.status(200).json({ ok: true, skipped: "owner" });
    }

    const { date, time } = tashkentNow();
    const entry = { name, phone, date, time };

    const visitsFile = await ghGet("visits.json");
    visitsFile.data.push(entry);
    await ghPut("visits.json", visitsFile.data, visitsFile.sha, "Log site visit");

    const authFile = await ghGet("stats-auth.json");
    const alertText = formatVisit(entry, null);
    for (const cid of authFile.data) {
      await tgSend(cid, alertText);
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(200).json({ ok: false, error: String((err && err.message) || err) });
  }
};
