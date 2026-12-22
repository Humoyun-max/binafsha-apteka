const REPO = process.env.GH_REPO || "Humoyun-max/binafsha-apteka";
const GH_TOKEN = process.env.GH_ISSUE_TOKEN;
const ZAKAZ_TOKEN = process.env.ZAKAZ_BOT_TOKEN;
const BOT_PASS = process.env.STATS_BOT_PASSWORD;
const GH_API = "https://api." + "github.com";
const TG_API = "https://api." + "telegram.org";

async function ghGet(path) {
  const r = await fetch(`${GH_API}/repos/${REPO}/contents/${path}`, {
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "binafsha-zakaz"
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
      "User-Agent": "binafsha-zakaz"
    },
    body: JSON.stringify(body)
  });
}

async function tgCall(method, payload) {
  await fetch(`${TG_API}/bot${ZAKAZ_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

const fmtSum = (n) => `${Number(n || 0).toLocaleString("en-US")} soʻm`;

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

function buildOrderCaption(o, statusLine = "") {
  return (
    `🆕 Yangi buyurtma (#${o.id})\n\n` +
    `👤 Ism: ${o.name}\n` +
    `📞 Tel: ${o.phone}\n` +
    `🚚 Usul: ${o.delivery || "Dostavka"}\n` +
    `💊 Dorilar:\n${o.items}\n` +
    `💰 Jami: ${fmtSum(o.sum)}\n` +
    `📍 Manzil: ${o.addr}` +
    (o.loc ? `\n🗺️ Lokatsiya: ${o.loc}` : "") +
    `\n🕒 Vaqt: ${o.date} ${o.time}` +
    (statusLine ? `\n\n${statusLine}` : "")
  );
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

    if (body.callback_query) {
      const cq = body.callback_query;
      const chatId = cq.message && cq.message.chat && cq.message.chat.id;
      const msgId = cq.message && cq.message.message_id;
      const dataStr = String(cq.data || "");

      const authFile = await ghGet("zakaz-auth.json");
      if (!authFile.data.includes(chatId)) {
        await tgCall("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: "Avval botga parol kiriting (/start)",
          show_alert: true
        });
        return res.status(200).json({ ok: true });
      }

      const m = dataStr.match(/^(ok|no)_(\d+)$/);
      if (!m) {
        await tgCall("answerCallbackQuery", { callback_query_id: cq.id });
        return res.status(200).json({ ok: true });
      }

      const action = m[1];
      const orderId = m[2];
      const pendingFile = await ghGet("pending-orders.json");
      const idx = pendingFile.data.findIndex((x) => String(x.id) === orderId);

      if (idx === -1) {
        await tgCall("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: "Buyurtma topilmadi",
          show_alert: true
        });
        return res.status(200).json({ ok: true });
      }

      const order = pendingFile.data[idx];
      if (order.status !== "pending") {
        await tgCall("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: order.status === "confirmed" ? "Allaqachon tasdiqlangan" : "Allaqachon bekor qilingan"
        });
        return res.status(200).json({ ok: true });
      }

      if (action === "ok") {
        order.status = "confirmed";
        await ghPut("pending-orders.json", pendingFile.data, pendingFile.sha, `Confirm order ${orderId}`);

        const ordersFile = await ghGet("orders.json");
        ordersFile.data.push({
          id: order.id,
          name: order.name,
          phone: order.phone,
          sum: order.sum,
          items: order.items,
          addr: order.addr,
          date: order.date,
          time: order.time
        });
        await ghPut("orders.json", ordersFile.data, ordersFile.sha, `Save confirmed sale ${orderId}`);

        await tgCall("editMessageText", {
          chat_id: chatId,
          message_id: msgId,
          text: buildOrderCaption(order, "✅ HOLAT: TASDIQLANDI (Savdoga qoʻshildi)")
        });
        await tgCall("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: "✅ Tasdiqlandi va savdoga qoʻshildi!"
        });
      } else {
        order.status = "cancelled";
        await ghPut("pending-orders.json", pendingFile.data, pendingFile.sha, `Cancel order ${orderId}`);

        await tgCall("editMessageText", {
          chat_id: chatId,
          message_id: msgId,
          text: buildOrderCaption(order, "❌ HOLAT: BEKOR QILINDI")
        });
        await tgCall("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: "❌ Buyurtma bekor qilindi"
        });
      }
      return res.status(200).json({ ok: true });
    }

    if (body.message && body.message.chat) {
      const chatId = body.message.chat.id;
      const text = String(body.message.text || "").trim();

      const authFile = await ghGet("zakaz-auth.json");
      const isAuth = authFile.data.includes(chatId);

      if (!isAuth) {
        if (text && BOT_PASS && text === BOT_PASS) {
          authFile.data.push(chatId);
          await ghPut("zakaz-auth.json", authFile.data, authFile.sha, "Authorize zakaz chat");
          await tgCall("sendMessage", {
            chat_id: chatId,
            text: "✅ Parol toʻgʻri! Saytdan tushgan barcha buyurtmalar shu yerga keladi."
          });
        } else {
          await tgCall("sendMessage", {
            chat_id: chatId,
            text: "Buyurtmalar botidan foydalanish uchun parolni kiriting:"
          });
        }
        return res.status(200).json({ ok: true });
      }

      await tgCall("sendMessage", {
        chat_id: chatId,
        text: "Bot faol. Yangi buyurtma tushganda avtomatik xabar keladi."
      });
      return res.status(200).json({ ok: true });
    }

    const name = String(body.name || "").trim().slice(0, 80);
    const phone = String(body.phone || "").trim().slice(0, 40);
    const items = String(body.items || "").trim().slice(0, 1500);
    const delivery = String(body.delivery || "Dostavka").trim().slice(0, 40);
    const isPickup = /olib ket/i.test(delivery);
    const addr = String(body.addr || (isPickup ? "Oʻzim olib ketaman (Aptekadan)" : "")).trim().slice(0, 300);
    const loc = isPickup ? "" : String(body.loc || "").trim().slice(0, 200);
    const sum = Math.max(0, Number(body.sum) || 0);

    if (!name || !phone || !items || (!isPickup && !addr) || sum <= 0) {
      return res.status(200).json({ ok: false, error: "incomplete_order" });
    }

    const { date, time } = tashkentNow();
    const id = String(Date.now()).slice(-6);
    const order = { id, name, phone, delivery, items, sum, addr, loc, date, time, status: "pending" };

    const pendingFile = await ghGet("pending-orders.json");
    pendingFile.data.push(order);
    await ghPut("pending-orders.json", pendingFile.data, pendingFile.sha, `New order ${id}`);

    const authFile = await ghGet("zakaz-auth.json");
    const caption = buildOrderCaption(order);
    const reply_markup = {
      inline_keyboard: [
        [
          { text: "✅ Tasdiqlash", callback_data: `ok_${id}` },
          { text: "❌ Bekor qilish", callback_data: `no_${id}` }
        ]
      ]
    };

    for (const cid of authFile.data) {
      await tgCall("sendMessage", {
        chat_id: cid,
        text: caption,
        reply_markup
      });
    }

    return res.status(200).json({ ok: true, id });
  } catch (err) {
    return res.status(200).json({ ok: false, error: String((err && err.message) || err) });
  }
};
