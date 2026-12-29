const REPO = process.env.GH_REPO || "Humoyun-max/binafsha-apteka";
const GH_TOKEN = process.env.GH_ISSUE_TOKEN;
const BOT_TOKEN = process.env.KAMCHILIK_BOT_TOKEN;
const BOT_PASS = process.env.KAMCHILIK_BOT_PASSWORD || process.env.STATS_BOT_PASSWORD;
const GEMINI_KEY = process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY;
const OWNER_PHONE_SUFFIX = "939368020";
const GH_API = "https://api." + "github.com";
const TG_API = "https://api." + "telegram.org";

async function ghGetJson(path, fallback) {
  const r = await fetch(`${GH_API}/repos/${REPO}/contents/${path}?t=${Date.now()}`, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Cache-Control": "no-cache",
      "User-Agent": "binafsha-kamchilik"
    }
  });
  if (!r.ok) return { data: fallback, sha: null };
  const j = await r.json();
  try {
    const txt = Buffer.from(j.content || "", "base64").toString("utf8").trim();
    return { data: txt ? JSON.parse(txt) : fallback, sha: j.sha };
  } catch {
    return { data: fallback, sha: j.sha };
  }
}

async function ghPutJson(path, data, sha, message) {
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

async function moderateWithGemini(text, base64Image) {
  const clean = String(text || "").trim();
  // Tezkor lokal tekshiruv: oddiy salomlashish yoki juda qisqa bekorchi so'zlar
  const SPAM_RE = /^(salom|assalomu\s*alaykum|privet|привет|здравствуйте|hello|hi|hey|yo|qalesan|qalaysiz|nima\s*gap|kak\s*dela|как\s*дела|test|тест|ok|хм|hm+|\d+|[a-z]{1,3})[!?. ]*$/i;
  const TOXIC_RE = /(jalab|qotoq|qo'toq|sik|kot|ko't|dalbayob|yeban|chich|suka|сука|бля|блять|пизд|хуй|ебан|нахуй|fuck|shit|bitch|asshole|what\s+the\s+heck|wtf|stfu|idiot|stupid)/i;

  if (SPAM_RE.test(clean.trim())) return { status: "spam", censored: clean, reason: "spam" };
  if (TOXIC_RE.test(clean)) return { status: "spam", censored: clean, reason: "toxic_ignored" };
  if (!GEMINI_KEY) return { status: "valid", censored: clean, reason: "" };

async function moderateWithGemini(text, base64Image) {
  const clean = String(text || "").trim();
  const SPAM_RE = /^(salom|assalomu\s*alaykum|privet|привет|hello|hi|hey|yo|qalesan|qalaysiz|nima\s*gap|kak\s*dela|как\s*дела|test|тест|ok|xm|hm|\d+|[a-z]{1,3})[!?. ]*$/i;

  if (SPAM_RE.test(clean)) return { status: "spam", censored: clean, reason: "spam" };
  if (!GEMINI_KEY) return { status: "valid", censored: clean, reason: "" };

  try {
    const prompt = `Sen Binafsha Apteka saytining qat'iy moderatorisan. Foydalanuvchi yuborgan matn va rasmni 3 toifadan biriga ajrat:
1) "spam" — salomlashish, test, ma'nosiz gaplar YOKI dorixona, dori, retsept, chek va sayt xatosiga umuman aloqasi yo'q bekorchi rasmlar (kod skrinshotlari, memlar, oddiy suratlar va h.k.).
2) "bad" — har qanday tildagi so'kinishlar, haqoratlar, kamsitishlar, tahdidlar, tanishuv yoki 18+/behayo/erotik matn va rasmlar.
3) "valid" — FAQAT sayt xatosi skrinshoti, dori qutisi/retsept/chek rasmi, narx, dostavka yoki dorixona xizmatini yaxshilash bo'yicha haqiqiy taklif va shikoyat.

Faqat sof JSON qaytar: {"status":"spam|bad|valid","censored":"***","reason":"..."}
Xabar: ${JSON.stringify(clean || "(faqat rasm)")}`;

    const parts = [{ text: prompt }];
    if (typeof base64Image === "string" && base64Image.startsWith("data:image/")) {
      const m = base64Image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
    }

    const gemHost = ["https://generativelanguage", ".googleapis.com", "/v1beta/models/gemini-2.5-flash:generateContent?key="].join("");
    const r = await fetch(gemHost + GEMINI_KEY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        safetySettings: [
          { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_LOW_AND_ABOVE" },
          { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_LOW_AND_ABOVE" },
          { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_LOW_AND_ABOVE" },
          { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_LOW_AND_ABOVE" }
        ],
        generationConfig: { responseMimeType: "application/json" }
      })
    });
    const j = await r.json();

    // Agar Gemini xabarni xavfsizlik filtri bilan bloklasa — demak 100% behayo yoki haqoratli xabar
    const blockReason = j?.promptFeedback?.blockReason || j?.candidates?.[0]?.finishReason || "";
    if (/SAFETY|PROHIBITED|BLOCKLIST|OTHER/i.test(blockReason)) {
      return { status: "bad", censored: "***", reason: "Nomaqbul yoki haqoratli mazmun" };
    }

    const raw = (j?.candidates?.[0]?.content?.parts?.[0]?.text || "{}")
      .replace(/```json/gi, "").replace(/```/g, "").trim();
    const parsed = JSON.parse(raw);
    const st = ["valid", "irrelevant", "bad", "toxic"].includes(parsed.status)
      ? (parsed.status === "toxic" ? "bad" : parsed.status)
      : "valid";
    return {
      status: st,
      censored: String(parsed.censored || clean),
      reason: String(parsed.reason || "Nomaqbul mazmun")
    };
  } catch (e) {
    return { status: "valid", censored: clean, reason: "" };
  }
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const phoneDigits = String(req.query.phone || "").replace(/\D/g, "");
      if (!phoneDigits || phoneDigits.endsWith(OWNER_PHONE_SUFFIX)) {
        return res.status(200).json({ banned: false });
      }
      const { data: bans } = await ghGetJson(".kamchilik_bans.json", {});
      const key = phoneDigits.slice(-9);
      const entry = bans[key];
      if (entry && entry.until > Date.now()) {
        return res.status(200).json({ banned: true, until: entry.until, reason: entry.reason || "" });
      }
      return res.status(200).json({ banned: false });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ ok: false });
    }

    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    body = body || {};

    if (body.callback_query && body.callback_query.message) {
      const cb = body.callback_query;
      const chatId = cb.message.chat.id;
      const messageId = cb.message.message_id;
      const data = String(cb.data || "");

      await tgCall("answerCallbackQuery", { callback_query_id: cb.id });

      if (data.startsWith("ban_")) {
        const phoneKey = data.replace("ban_", "");
        const until = Date.now() + 7 * 24 * 60 * 60 * 1000;
        const { data: bans, sha } = await ghGetJson(".kamchilik_bans.json", {});
        bans[phoneKey] = { until, reason: "Nomaqbul xabar yuborilgani uchun" };
        await ghPutJson(".kamchilik_bans.json", bans, sha, `Ban user ${phoneKey} for 7 days`);

        const isOwner = phoneKey.endsWith(OWNER_PHONE_SUFFIX);
        await tgCall("sendSticker", {
          chat_id: chatId,
          sticker: "CAACAgIAAxkBAAEL5xpmxX7bK7q3m8Y9L2vQ4zR1wN0pAAIBAQACVp29CiK-Nw64BVY0BA"
        });
        await tgCall("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: messageId,
          reply_markup: { inline_keyboard: [[{ text: isOwner ? "🛡️ Bloklandi (Admin himoyasi faol)" : "🚫 7 kunga bloklandi", callback_data: "noop" }]] }
        });
        return res.status(200).json({ ok: true });
      }

      if (data.startsWith("forgive_")) {
        await tgCall("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: messageId,
          reply_markup: { inline_keyboard: [[{ text: "✅ Kechirildi (Ban berilmadi)", callback_data: "noop" }]] }
        });
        return res.status(200).json({ ok: true });
      }

      return res.status(200).json({ ok: true });
    }

    if (body.message && body.message.chat && BOT_TOKEN) {
      const chatId = body.message.chat.id;
      const text = String(body.message.text || "").trim();
      const { data: state, sha } = await ghGetJson(".kamchilik_state.json", { adminChatId: null, waiting: [] });
      const isAdmin = state.adminChatId && String(state.adminChatId) === String(chatId);

      if (isAdmin) {
        if (text === "/start") {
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
        state.waiting = (state.waiting || []).filter((id) => String(id) !== String(chatId));
        await ghPutJson(".kamchilik_state.json", state, sha, "Authorize kamchilik admin");
        await tgCall("sendMessage", {
          chat_id: chatId,
          text: "✅ Parol toʻgʻri! Siz tizimga kirdingiz."
        });
      } else {
        if (!state.waiting.includes(chatId)) {
          state.waiting.push(chatId);
          await ghPutJson(".kamchilik_state.json", state, sha, "Add waiting user");
        }
        await tgCall("sendMessage", {
          chat_id: chatId,
          text: "🔐 Tizimga kirish uchun parolni kiriting:"
        });
      }
      return res.status(200).json({ ok: true });
    }

    const { name, phone, msg, image } = body;
    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").trim();
    const cleanMsg = String(msg || "").trim();

    if (cleanName.length < 2 || cleanPhone.length < 9 || (cleanMsg.length < 3 && !image)) {
      return res.status(400).json({ ok: false });
    }

    const digits = cleanPhone.replace(/\D/g, "");
    const phoneKey = digits.slice(-9);

    if (!digits.endsWith(OWNER_PHONE_SUFFIX)) {
      const { data: bans } = await ghGetJson(".kamchilik_bans.json", {});
      if (bans[phoneKey] && bans[phoneKey].until > Date.now()) {
        return res.status(403).json({ ok: false, banned: true });
      }
    }

    const mod = await moderateWithGemini(cleanMsg, image);
    if (mod.status === "irrelevant") {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const { data: state } = await ghGetJson(".kamchilik_state.json", { adminChatId: null, waiting: [] });

    if (mod.status === "bad" && state.adminChatId && BOT_TOKEN) {
      const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const warnText =
        `⚠️ <b>Nomaqbul xabar aniqlandi (AI filtri)!</b>\n\n` +
        `👤 <b>Ism:</b> ${esc(cleanName)}\n` +
        `📞 <b>Telefon:</b> ${esc(cleanPhone)}\n` +
        `🚫 <b>Sabab:</b> ${esc(mod.reason)}\n` +
        `💬 <b>Xat (yashirilgan):</b> <i>${esc(mod.censored || "(yashirilgan rasm)")}</i>`;

      await tgCall("sendMessage", {
        chat_id: state.adminChatId,
        text: warnText,
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              { text: "🚫 Bloklash (7 kun)", callback_data: `ban_${phoneKey}` },
              { text: "✅ Kechirish", callback_data: `forgive_${phoneKey}` }
            ]
          ]
        }
      });
      return res.status(200).json({ ok: true, flagged: true });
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
  } catch (err) {
    return res.status(200).json({ ok: false, error: String((err && err.message) || err) });
  }
};
