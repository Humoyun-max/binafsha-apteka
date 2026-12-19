const fs = require("fs");
const XLSX = require("xlsx");

const BOT_TOKEN = (process.env.BOT_TOKEN || "").trim();
const BOT_PASSWORD = (process.env.BOT_PASSWORD || "").trim();
const ADMIN_ID = (process.env.ADMIN_ID || "").trim();
const FILE_PATH = "baza.json";
const OFFSET_FILE = ".last_update_id";
const AUTH_FILE = ".auth_users.json";
const TG_API = "https://" + "api.telegram.org/bot" + BOT_TOKEN;
const TG_FILE = "https://" + "api.telegram.org/file/bot" + BOT_TOKEN;

function detectCategory(name) {
  const s = name.toLowerCase();

  if (
    /(глюкометр|тест-полоск|перчатк|шприц|катетер|бинт|вата|марл|лейкопластыр|пластыр|термометр|градусник|тонометр|небулайзер|бандаж|воротник|шина|корректор осанки|тутор|костыл|трость|молокоотсос|бутыл|соск|пустыш|зубогрыз|прорезывател|тест для определения|тест на беременност|тест бб|бахил|шапочк|маска лицевая|медицинская маска|шпатель|пипетк|жгут|напальчник|набор гинекологическ|спринц|клизм)/.test(
      s
    )
  ) {
    return "Tibbiy asboblar";
  }

  if (
    /(прокладк|ежедневк|тампон|подгузник|памперс|салфетк|ватные палочки|ватные подушечки|ватные диски|шампунь|гель для душа|мицеллярн|мыло|совун|зубная паста|зубная щетка|зубная нить|дезодорант|антиперспирант|бальзам для губ|крем для рук|крем детский|присыпк|презерватив|гель-смазка|гель смазка|спрей-пролонгатор|интимн|бумажные полотенца|освежитель|порошок детс|ср-во моющее|вкладыши лактацион)/.test(
      s
    )
  ) {
    return "Gigiyena";
  }

  if (
    /(витамин|vitamin|аскорбин|аевит|ревит|ундевит|омега|omega|кальци|calcium|магний|магне|magnesium|цинк|zinc|селен|selenium|йодомарин|йодофол|фолиев|мелатонин|melatonin|коллаген|collagen|коэнзим|спирулина|ashwagandha|berberine|chromium|gaba|ginkgo|inositol|l-arginine|l-carnitine|l-glutamine|lecithin|maca|taurine|psyllium|аквадетрим|д-вит|вигантол|коледан|элевит|компливит|алфавит|пиковит|супрадин|витрум|витарич|мультивит)/.test(
      s
    )
  ) {
    return "Vitaminlar";
  }

  return "Dori vositalari";
}

function cleanPrice(raw) {
  const digits = String(raw ?? "").replace(/[^\d]/g, "");
  return digits ? Number(digits) : 0;
}

function parseBufferToProducts(buffer) {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
  const uniqueMap = new Map();

  for (const row of rows) {
    const name = String(
      row["Наименование"] || row["Nomi"] || row["name"] || ""
    ).trim();
    const manufacturer = String(
      row["Производитель"] || row["Ishlab chiqaruvchi"] || row["manufacturer"] || ""
    ).trim();
    const price = cleanPrice(
      row["Розничная цена"] ?? row["Narx"] ?? row["price"]
    );

    if (!name || /^всего$/i.test(name) || price <= 0) continue;

    uniqueMap.set(name.toLowerCase(), {
      name,
      manufacturer,
      price,
      category: detectCategory(name),
    });
  }

  return Array.from(uniqueMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, "ru")
  );
}

async function sendMsg(chatId, text) {
  const r = await fetch(TG_API + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  console.log("sendMsg javobi:", JSON.stringify(await r.json()));
}

function loadAuthUsers() {
  if (!fs.existsSync(AUTH_FILE)) return new Set();
  try {
    return new Set(JSON.parse(fs.readFileSync(AUTH_FILE, "utf8")));
  } catch {
    return new Set();
  }
}

async function main() {
  console.log("BOT_TOKEN uzunligi:", BOT_TOKEN.length);
  await fetch(TG_API + "/deleteWebhook");

  const lastOffset = fs.existsSync(OFFSET_FILE)
    ? Number(fs.readFileSync(OFFSET_FILE, "utf8").trim()) || 0
    : 0;

  const res = await fetch(TG_API + "/getUpdates?offset=" + lastOffset);
  const data = await res.json();
  console.log("TG javobi:", JSON.stringify(data));
  if (!data.ok || !data.result.length) return;

  const authUsers = loadAuthUsers();
  let nextOffset = lastOffset;
  let latestDoc = null;
  let latestChatId = null;

  for (const upd of data.result) {
    nextOffset = upd.update_id + 1;
    const msg = upd.message;
    if (!msg || !msg.chat) continue;

    const userId = String(msg.from?.id || "");
    const chatId = msg.chat.id;
    const text = String(msg.text || "").trim();

    if (ADMIN_ID && userId !== String(ADMIN_ID)) {
      await sendMsg(chatId, "Sizda bu botdan foydalanish huquqi yoʻq.");
      continue;
    }

    if (BOT_PASSWORD && !authUsers.has(userId)) {
      if (text === BOT_PASSWORD) {
        authUsers.add(userId);
        await sendMsg(
          chatId,
          "Parol toʻgʻri! Endi dorilar roʻyxati bor .csv yoki .xlsx faylni yuborishingiz mumkin."
        );
      } else {
        await sendMsg(chatId, "Parolni kiriting. Maxfiy parolni kiriting:");
      }
      continue;
    }

    if (msg.document) {
      latestDoc = msg.document;
      latestChatId = chatId;
    } else if (text === "/start") {
      await sendMsg(
        chatId,
        "Siz tizimdasiz. Yangilash uchun .csv yoki .xlsx fayl yuboring."
      );
    }
  }

  fs.writeFileSync(OFFSET_FILE, String(nextOffset));
  fs.writeFileSync(AUTH_FILE, JSON.stringify(Array.from(authUsers)), "utf8");
  if (!latestDoc) return;

  const infoRes = await fetch(TG_API + "/getFile?file_id=" + latestDoc.file_id);
  const info = await infoRes.json();
  const fileUrl = TG_FILE + "/" + info.result.file_path;
  const fileRes = await fetch(fileUrl);
  const buffer = Buffer.from(await fileRes.arrayBuffer());

  const products = parseBufferToProducts(buffer);
  if (!products.length) {
    await sendMsg(
      latestChatId,
      "Faylda mos ustunlar (Наименование, Производитель, Розничная цена) topilmadi."
    );
    return;
  }

  fs.writeFileSync(FILE_PATH, JSON.stringify(products, null, 2), "utf8");

  const counts = products.reduce((acc, p) => {
    acc[p.category] = (acc[p.category] || 0) + 1;
    return acc;
  }, {});

  await sendMsg(
    latestChatId,
    `Baza yangilandi! Jami: ${products.length} ta.\n` +
      `Dori vositalari: ${counts["Dori vositalari"] || 0}\n` +
      `Vitaminlar: ${counts["Vitaminlar"] || 0}\n` +
      `Tibbiy asboblar: ${counts["Tibbiy asboblar"] || 0}\n` +
      `Gigiyena: ${counts["Gigiyena"] || 0}`
  );
}

main();
