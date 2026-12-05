const XLSX = require("xlsx");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 200, body: "Bot ishlamoqda!" };
  }

  const BOT_TOKEN = process.env.BOT_TOKEN;
  const GH_TOKEN = process.env.GH_TOKEN;
  const REPO = "Humoyun-max/binafsha-apteka";
  const SECRET_PASS = "binafsha2026"; // <-- MAXFIY PAROL (xohlaganingizga o'zgartiring)

  try {
    const update = JSON.parse(event.body || "{}");
    const msg = update.message;
    if (!msg) return { statusCode: 200, body: "OK" };

    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const tgBase = ["https://", "api.telegram.org/bot", BOT_TOKEN].join("");
    const ghBase = ["https://", "https://github.com", REPO, "/contents/"].join("");

    const sendReply = async (text) => {
      await fetch(tgBase + "/sendMessage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: text })
      });
    };

    // GitHub'dan ruxsat berilgan foydalanuvchilar ro'yxatini (auth.json) o'qish
    const authRes = await fetch(ghBase + "auth.json", {
      headers: { Authorization: "Bearer " + GH_TOKEN, Accept: "application/vnd.github.v3+json" }
    });
    const authData = await authRes.json();
    let allowedUsers = [];
    if (authData.content) {
      allowedUsers = JSON.parse(Buffer.from(authData.content, "base64").toString("utf8"));
    }

    const isAuthorized = allowedUsers.includes(userId);

    // 1. Agar foydalanuvchi hali parol kiritmagan bo'lsa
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
          "Assalomu alaykum! Binafsha Apteka bazasini yangilash uchun menga Excel (.xlsx) fayl yuboring.\n\nUstunlar tartibi:\n1-ustun: Dori nomi\n2-ustun: Narxi\n3-ustun: Qolgani soni"
        );
      } else {
        await sendReply("🔐 Tizimga kirish uchun maxfiy parolni kiriting:");
      }
      return { statusCode: 200, body: "OK" };
    }

    // 2. Parol kiritib bo'lgan foydalanuvchi uchun asosiy menyu
    if (msg.text === "/start") {
      await sendReply(
        "Assalomu alaykum! Binafsha Apteka bazasini yangilash uchun menga Excel (.xlsx) fayl yuboring.\n\nUstunlar tartibi:\n1-ustun: Dori nomi\n2-ustun: Narxi\n3-ustun: Qolgani soni"
      );
      return { statusCode: 200, body: "OK" };
    }

    if (!msg.document || !msg.document.file_name.match(/\.xlsx?$/i)) {
      await sendReply("Iltimos, faqat Excel (.xlsx yoki .xls) fayl yuboring!");
      return { statusCode: 200, body: "OK" };
    }

    await sendReply("⏳ Excel fayl o'qilmoqda va sayt yangilanmoqda...");

    const fileInfoRes = await fetch(tgBase + "/getFile?file_id=" + msg.document.file_id);
    const fileInfo = await fileInfoRes.json();
    const filePath = fileInfo.result.file_path;

    const tgFileUrl = ["https://", "api.telegram.org/file/bot", BOT_TOKEN, "/", filePath].join("");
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
      const rawPrice = String(row[1] ?? "").replace(/[^\d.]/g, "");
      const rawStock = String(row[2] ?? "").replace(/[^\d]/g, "");

      if (i === 0 && !rawPrice && isNaN(Number(row[1]))) continue;

      const price = Number(rawPrice) || 0;
      const stock = rawStock !== "" ? Number(rawStock) : 0;

      medicines.push({
        id: i + 1,
        name: name,
        category: "Barchasi",
        price: price,
        stock: stock,
        desc: stock > 0 ? "Omborda mavjud: " + stock + " dona" : "Sotuvda tugagan"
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
        message: "Excel orqali dorilar yangilandi",
        content: contentBase64,
        sha: ghFileData.sha
      })
    });

    if (putRes.ok) {
      const outCount = medicines.filter(m => m.stock <= 0).length;
      await sendReply(
        "✅ Tayyor! Jami " + medicines.length + " ta dori saytga yuklandi.\n🔴 Tugagan (SOLD OUT): " + outCount + " ta\n\nSayt 15–20 soniyada yangilanadi!"
      );
    } else {
      await sendReply("❌ GitHub'ga yozishda xatolik yuz berdi.");
    }
  } catch (err) {
    console.error(err);
  }

  return { statusCode: 200, body: "OK" };
};
