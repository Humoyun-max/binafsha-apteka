const REPO = process.env.GH_REPO || "Humoyun-max/binafsha-apteka";
const GH_TOKEN = process.env.GH_ISSUE_TOKEN;
const BOT_TOKEN = process.env.KAMCHILIK_BOT_TOKEN;
const BOT_PASS = process.env.KAMCHILIK_BOT_PASSWORD || process.env.STATS_BOT_PASSWORD;
const GH_API = "https://api." + "github.com";
const TG_API = "https://api." + "telegram.org";

async function ghGetState() {
  const r = await fetch(`${GH_API}/repos/${REPO}/contents/.kamchilik_state.json?t=${Date.now()}`, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Cache-Control": "no-cache",
      "User-Agent": "binafsha-kamchilik"
    }
  });
  if (!r.ok) return { state: { adminChatId: null, waiting: [] }, sha: null };
  const j = await r.json();
  try {
    const txt = Buffer.from(j.content || "", "base64").toString("utf8").trim();
    const parsed = txt ? JSON.parse(txt) : {};
    return {
      state: { adminChatId: parsed.adminChatId || null, waiting: Array.isArray(parsed.waiting) ? parsed.waiting : [] },
      sha: j.sha
    };
  } catch {
    return { state: { adminChatId: null, waiting: [] }, sha: j.sha };
  }
}

async function ghPutState(state, sha, message) {
  const body = {
    message,
    content: Buffer.from(JSON.stringify(state, null, 2), "utf8").toString("base64")
  };
  if (sha) body.sha = sha;
  await fetch(`${GH_API}/repos/${REPO}/contents/.kamchilik_state.json`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "binafsha-kamchilik"
    },
    body: JSON.stringify(body)
  });
}

async function tgCall(method, payload) {
  if (!BOT_TOKEN) return;
  await fetch(`${TG_API}/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  // 1. Telegram botdan kelgan xabar (/start yoki parol)
  if (body.message && body.message.chat && BOT_TOKEN) {
    const chatId = body.message.chat.id;
    const text = String(body.message.text || "").trim();
    const { state, sha } = await ghGetState();
    const isAdmin = state.adminChatId && String(state.adminChatId) === String(chatId);

    if (isAdmin) {
      if (text === "/start") {
        // Stiker + xabar
        await tgCall("sendSticker", {
          chat_id: chatId,
          sticker: "CAACAgIAAxkBAAEL5xpmxX7bK7q3m8Y9L2vQ4zR1wN0pAAIBAQACVp29CiK-Nw64BVY0BA"
        });
        await tgCall("sendMessage", {
          chat_id: chatId,
          text: "✅ Siz allaqachon tizimdasiz! Saytdan kelgan barcha kamchiliklar shu yerga yuboriladi."
        });
      }
      return res.status(200).json({ ok: true });
    }

    if (text && BOT_PASS && text === BOT_PASS) {
      await tgCall("deleteMessage", { chat_id: chatId, message_id: body.message.message_id });
      state.adminChatId = chatId;
      state.waiting = state.waiting.filter((id) => String(id) !== String(chatId));
      await ghPutState(state, sha, "Authorize kamchilik admin");
      await tgCall("sendMessage", {
        chat_id: chatId,
        text: "✅ Parol toʻgʻri! Siz tizimga kirdingiz."
      });
    } else {
      if (!state.waiting.includes(chatId)) {
        state.waiting.push(chatId);
        await ghPutState(state, sha, "Add waiting user");
      }
      await tgCall("sendMessage", {
        chat_id: chatId,
        text: "🔐 Tizimga kirish uchun parolni kiriting:"
      });
    }
    return res.status(200).json({ ok: true });
  }

  // 2. Saytdan kelgan kamchilik xabari
  const { name, phone, msg, image } = body;
  const cleanName = String(name || "").trim();
  const cleanPhone = String(phone || "").trim();
  const cleanMsg = String(msg || "").trim();

  if (cleanName.length < 2 || cleanPhone.length < 9 || (cleanMsg.length < 3 && !image)) {
    return res.status(400).json({ ok: false });
  }

  if (!GH_TOKEN) return res.status(500).json({ ok: false });

  const ghHeaders = {
    Authorization: `Bearer ${GH_TOKEN}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "binafsha-apteka"
  };

  let imgUrl = "";
  if (typeof image === "string" && image.startsWith("data:image/")) {
    const m = image.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (m && m[2].length < 4_500_000) {
      const ext = m[1] === "jpeg" ? "jpg" : m[1];
      const filePath = `kamchilik-rasmlar/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
      const putRes = await fetch(`${GH_API}/repos/${REPO}/contents/${filePath}`, {
        method: "PUT",
        headers: ghHeaders,
        body: JSON.stringify({ message: `Kamchilik rasmi: ${cleanName}`, content: m[2] })
      });
      if (putRes.ok) {
        const putData = await putRes.json();
        imgUrl = (putData && putData.content && putData.content.download_url) || "";
      }
    }
  }

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let issueBody = `👤 <b>Ism:</b> ${esc(cleanName)}\n📞 <b>Telefon raqam:</b> ${esc(cleanPhone)}\n💬 <b>Xati:</b> ${esc(cleanMsg || "(faqat rasm)")}`;
  if (imgUrl) issueBody += `\n🖼️ <b>Rasm:</b> ${imgUrl}`;

  const ghRes = await fetch(`${GH_API}/repos/${REPO}/issues`, {
    method: "POST",
    headers: ghHeaders,
    body: JSON.stringify({ title: `Kamchilik: ${cleanName}`, body: issueBody, labels: ["kamchilik"] })
  });

  if (!ghRes.ok) return res.status(502).json({ ok: false });
  return res.status(200).json({ ok: true });
}
