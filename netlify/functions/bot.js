const XLSX = require("xlsx");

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
          "Assalomu alaykum! Binafsha Apteka bazasini yangilash uchun menga Excel (.xlsx / .xls) fayl yuboring.\n\nUstunlar tartibi:\n1-ustun: Наименование (Dori nomi)\n2-ustun: Производитель (Ishlab chiqaruvchi)\n3-ustun: Розничная цена (Narxi)"
        );
      } else {
        await sendReply("🔐 Tizimga kirish uchun maxfiy parolni kiriting:");
      }
      return { statusCode: 200, body: "OK" };
    }

    if (msg.text === "/start") {
      await sendReply(
        "Assalomu alaykum! Binafsha Apteka bazasini yangilash uchun menga Excel (.xlsx / .xls) fayl yuboring.\n\nUstunlar tartibi:\n1-ustun: Наименование (Dori nomi)\n2-ustun: Производитель (Ishlab chiqaruvchi)\n3-ustun: Розничная цена (Narxi)"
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

    const tgFileUrl = "https://" + tgHost + "/file/bot" + BOT_TOKEN + "/" + filePath;
    const fileRes = await fetch(tgFileUrl);
    const arrayBuffer = await fileRes.arrayBuffer();

    const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: "buffer" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });

    const uniqueMap = new Map();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row || !row[0]) continue;

      const name = String(row[0]).trim();
      const maker = String(row[1] ?? "").trim();
      const rawPrice = String(row[2] ?? "").replace(/[^\d.]/g, "");

      // Sarlavha va "Всего" qatorlarini tashlab o'tish
      if (name.toLowerCase().includes("наименование") || name.toLowerCase() === "всего") continue;
      if (!rawPrice && isNaN(Number(row[2]))) continue;

      const price = Number(rawPrice) || 0;
      if (price <= 0) continue;

      // Bir xil nomdagi dorilarni yangilash (takrorlanishni oldini olish)
      const key = name.toLowerCase();
      uniqueMap.set(key, {
        name: name,
        category: "Barchasi",
        price: price,
        stock: 99,
        desc: maker ? "🏭 " + maker : "Dorixonada mavjud"
      });
    }

    const medicines = Array.from(uniqueMap.values()).map((item, idx) => ({
      id: idx + 1,
      ...item
    }));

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
      await sendReply(
        "✅ Tayyor! Jami " + medicines.length + " xil dori saytga yuklandi (takroriy qatorlar tozalandi).\n\nSayt 15–20 soniyada yangilanadi!"
      );
    } else {
      await sendReply("❌ GitHub'ga yozishda xatolik yuz berdi.");
    }
  } catch (err) {
    console.error(err);
  }

  return { statusCode: 200, body: "OK" };
};
