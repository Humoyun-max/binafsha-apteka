const XLSX = require("xlsx");

function detectCategory(name) {
  const n = name.toLowerCase();
  if (/таб\.|таб |капс\.|капс |драже|пастилк|леденц/.test(n)) return "💊 Tabletka va kapsulalar";
  if (/р-р д\/ин|пор\. д\/ин|пор\. лиоф|лиоф|амп\.|шприц|система инф|катетер/.test(n)) return "💉 Ukol va eritmalar";
  if (/мазь|крем|гель|бальзам|линимент|пластыр/.test(n)) return "🧴 Maz, krem va gellar";
  if (/сироп|капли|капля|спрей|сусп\.|аэрозоль|р-р д\/приема/.test(n)) return "💧 Sirop, tomchi va sprey";
  if (/детск|бэби|беби|кидс|kids|baby|подгузник|памперс|прокладк|тампон|салфетк|соска|бутыл|каша|смесь|пюре|мыло|шампунь|зубн|дезодорант|антиперспирант/.test(n)) return "👶 Bolalar va gigiyena";
  if (/витамин|vitamin|омега|omega|магн|кальц|цинк|zinc|чай|фиточай|ф\/п|масло|саше|коллаген|мелатонин/.test(n)) return "🌿 Vitamin va choylar";
  return "🩹 Boshqa vositalar";
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 200, body: "Bot ishlamoqda!" };
  }

  const BOT_TOKEN = process.env.BOT_TOKEN;
  const GH_TOKEN = process.env.GH_TOKEN;
  const REPO = "Humoyun-max/binafsha-apteka";
  const SECRET_PASS = "binafsha2026";

  try {
    const update = JSON.parse(event.body || "{}");
    const msg = update.message;
    if (!msg) return { statusCode: 200, body: "OK" };

    const chatId = msg.chat.id;
    const userId = msg.from.id;

    const tgHost = ["api", "telegram", "org"].join(".");
    const ghHost = ["api", "github", "com"].join(".");
    const tgBase = "https://" + tgHost + "/bot" + BOT_TOKEN;
    const ghBase = "https://" + ghHost + "/repos/" + REPO + "/contents/";

    const sendReply = async (text) => {
      await fetch(tgBase + "/sendMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: text })
      });
    };

    const authRes = await fetch(ghBase + "auth.json", {
      headers: { Authorization: "Bearer " + GH_TOKEN, Accept: "application/vnd.github.v3+json" }
    });
    const authData = await authRes.json();
    let allowedUsers = [];
    if (authData.content) {
      allowedUsers = JSON.parse(Buffer.from(authData.content, "base64").toString("utf8"));
    }

    const isAuthorized = allowedUsers.includes(userId);

    if (!isAuthorized) {
      const text = (msg.text || "").trim();
      if (text === SECRET_PASS) {
        allowedUsers.push(userId);
        const newAuthBase64 = Buffer.from(JSON.stringify(allowedUsers)).toString("base64");
        await fetch(ghBase + "auth.json", {
          method: "PUT",
          headers: {
            Authorization: "Bearer " + GH_TOKEN,
            Accept: "application/vnd.github.v3+json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            message: "Yangi admin qo'shildi",
            content: newAuthBase64,
            sha: authData.sha
          })
        });

        await sendReply("✅ Bo'ldi, siz rejimga muvaffaqiyatli kirdingiz!");
        await sendReply(
          "Assalomu alaykum! Binafsha Apteka bazasini yangilash uchun menga Excel (.xlsx / .xls) fayl yuboring."
        );
      } else {
        await sendReply("🔐 Tizimga kirish uchun maxfiy parolni kiriting:");
      }
      return { statusCode: 200, body: "OK" };
    }

    if (msg.text === "/start") {
      await sendReply(
        "Assalomu alaykum! Binafsha Apteka bazasini yangilash uchun menga Excel (.xlsx / .xls) fayl yuboring."
      );
      return { statusCode: 200, body: "OK" };
    }

    if (!msg.document || !msg.document.file_name.match(/\.xlsx?$/i)) {
      await sendReply("Iltimos, faqat Excel (.xlsx yoki .xls) fayl yuboring!");
      return { statusCode: 200, body: "OK" };
    }

    await sendReply("⏳ Excel fayl o'qilmoqda va dorilar bo'limlarga ajratilmoqda...");

    const fileInfoRes = await fetch(tgBase + "/getFile?file_id=" + msg.document.file_id);
    const fileInfo = await fileInfoRes.json();
    const filePath = fileInfo.result.file_path;

    const tgFileUrl = "https://" + tgHost + "/file/bot" + BOT_TOKEN + "/" + filePath;
    const fileRes = await fetch(tgFileUrl);
    const arrayBuffer = await fileRes.arrayBuffer();

    const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: "buffer" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });

    const medicines = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row || !row[0]) continue;

      const name = String(row[0]).trim();
      const maker = String(row[1] ?? "").trim();

      if (name.toLowerCase().includes("наименование") || name.toLowerCase() === "всего") continue;

      let price = 0;
      if (typeof row[2] === "number") {
        price = Math.round(row[2]);
      } else {
        const cleaned = String(row[2] ?? "").replace(/\s+/g, "").replace(",", ".");
        price = Math.round(parseFloat(cleaned)) || 0;
      }

      if (price <= 0) continue;

      medicines.push({
        id: medicines.length + 1,
        name: name,
        category: detectCategory(name),
        price: price,
        stock: 99,
        desc: maker ? "🏭 " + maker : ""
      });
    }

    if (medicines.length === 0) {
      await sendReply("❌ Excel ichidan dorilar topilmadi. Ustunlarni tekshiring.");
      return { statusCode: 200, body: "OK" };
    }

    const getFileRes = await fetch(ghBase + "dorilar.json", {
      headers: { Authorization: "Bearer " + GH_TOKEN, Accept: "application/vnd.github.v3+json" }
    });
    const ghFileData = await getFileRes.json();

    const contentBase64 = Buffer.from(JSON.stringify(medicines, null, 2)).toString("base64");
    const putRes = await fetch(ghBase + "dorilar.json", {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + GH_TOKEN,
        Accept: "application/vnd.github.v3+json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message: "Excel orqali dorilar bo'limlarga ajratilib yangilandi",
        content: contentBase64,
        sha: ghFileData.sha
      })
    });

    if (putRes.ok) {
      await sendReply(
        "✅ Tayyor! Barcha " + medicines.length + " ta mahsulot 7 ta bo'limga avtomatik ajratilib saytga yuklandi.\n\nSayt 15–20 soniyada yangilanadi!"
      );
    } else {
      await sendReply("❌ GitHub'ga yozishda xatolik yuz berdi.");
    }
  } catch (err) {
    console.error(err);
  }

  return { statusCode: 200, body: "OK" };
};
