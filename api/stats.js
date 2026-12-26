const REPO = process.env.GH_REPO || "Humoyun-max/binafsha-apteka";
const GH_TOKEN = process.env.GH_ISSUE_TOKEN;
const BOT_TOKEN = process.env.STATS_BOT_TOKEN;
const BOT_PASS = process.env.STATS_BOT_PASSWORD;
const GH_API = "https://api." + "github.com";
const TG_API = "https://api." + "telegram.org";
const IGNORED_PHONES = [];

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

async function tgSend(chatId, text, withMenu = false) {
  const payload = { chat_id: chatId, text };
  if (withMenu) {
    payload.reply_markup = {
      keyboard: [
        [{ text: "👥 Registratsiyalar" }, { text: "💵 Bugungi savdo" }],
        [{ text: "💰 Oylik savdo" }, { text: "💎 Yillik savdo" }],
        [{ text: "🔥 Top dorilar" }, { text: "📦 Oxirgi buyurtmalar" }],
        [{ text: "👑 Doimiy mijozlar" }]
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
  if (req.method === "GET") {
    try {
      const repo = process.env.GITHUB_REPO || "Humoyun-max/binafsha-apteka";
      const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
      const gh = await fetch(`https://github.com{repo}/contents/orders.json`, {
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

      if (text === "👥 Registratsiyalar") {
        const [regsFile, visitsFile] = await Promise.all([
          ghGet("registrations.json"),
          ghGet("visits.json")
        ]);
        const uniqueList = getUniqueRegistrations(regsFile.data, visitsFile.data);
        await sendChunked(
          chatId,
          `👥 Jami registratsiya qilganlar: ${uniqueList.length} ta`,
          uniqueList,
          formatReg
        );
        return res.status(200).json({ ok: true });
      }

            if (text === "💵 Bugungi savdo") {
        const ordersFile = await ghGet("orders.json");
        const list = ordersFile.data.filter((o) => String(o.date || "") === date);
        const totalSum = list.reduce((s, o) => s + (Number(o.sum) || 0), 0);
        await sendChunked(
          chatId,
          `💵 Bugungi (${date}) savdo:\nBuyurtmalar: ${list.length} ta\nJami summa: ${fmtSum(totalSum)}`,
          list,
          (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar: ${o.items}\n   Vaqt: ${o.time}`
        );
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

            if (text === "📦 Oxirgi buyurtmalar") {
        const ordersFile = await ghGet("orders.json");
        const recent = [...ordersFile.data].reverse().slice(0, 10);
        await sendChunked(
          chatId,
          `📦 Eng soʻnggi ${recent.length} ta buyurtma:`,
          recent,
          (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar: ${o.items}\n   Vaqt: ${o.date} ${o.time}`
        );
        return res.status(200).json({ ok: true });
      }

      if (text === "👑 Doimiy mijozlar") {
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
        await sendChunked(
          chatId,
          `👑 Eng faol Top-${topClients.length} doimiy mijozlar:`,
          topClients,
          (c, i) => `${i + 1}. ${c.name} (${c.phone})\n   Buyurtmalar: ${c.count} marta\n   Jami xarid: ${fmtSum(c.total)}`
        );
        return res.status(200).json({ ok: true });
      }

      if (text === "🔥 Top dorilar") {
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
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
        await sendChunked(
          chatId,
          `🔥 Eng koʻp sotilgan Top-${top.length} dorilar:`,
          top,
          (item, i) => `${i + 1}. ${item[0]} — ${item[1]} marta`
        );
        return res.status(200).json({ ok: true });
      }

      if (text === "📦 Oxirgi buyurtmalar") {
        const ordersFile = await ghGet("orders.json");
        const recent = [...ordersFile.data].reverse().slice(0, 5);
        await sendChunked(
          chatId,
          `📦 Eng soʻnggi ${recent.length} ta buyurtma:`,
          recent,
          (o, i) => `${i + 1}. ${o.name} (${o.phone})\n   Summa: ${fmtSum(o.sum)}\n   Dorilar:\n${o.items}\n   Vaqt: ${o.date} ${o.time}`
        );
        return res.status(200).json({ ok: true });
      }

      if (text === "👑 Doimiy mijozlar") {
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
          .slice(0, 3);
        await sendChunked(
          chatId,
          `👑 Eng faol Top-${topClients.length} doimiy mijozlar:`,
          topClients,
          (c, i) => `${i + 1}. ${c.name} (${c.phone})\n   Buyurtmalar: ${c.count} marta\n   Jami xarid: ${fmtSum(c.total)}`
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

    const isGuest = body.guest === true;
    const name = isGuest ? "Mehmon (Guest mode)" : String(body.name || "").trim().slice(0, 80);
    const phone = isGuest ? "Kiritilmagan" : String(body.phone || "").trim().slice(0, 40);
    const device = String(body.device || "").trim().slice(0, 40);
    if (!isGuest && (!name || !phone || name === "Mehmon" || phone === "Kiritilmagan")) {
      return res.status(200).json({ ok: true, skipped: "empty" });
    }

    const digits = phone.replace(/\D/g, "");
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
      }
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(200).json({ ok: false, error: String((err && err.message) || err) });
  }
};
