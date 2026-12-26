const cache = new Map();

module.exports = async function handler(req, res) {
  const name = String((req.query && req.query.name) || "").trim();
  if (!name) return res.status(400).json({ ok: false });

  const key = name.toLowerCase();
  if (cache.has(key)) return res.status(200).json({ ok: true, ...cache.get(key) });

  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return res.status(200).json({ ok: false, err: "NO_KEY" });

  try {
    const prompt = `Sen O'zbekistondagi tajribali farmatsevtsan. Quyidagi dori yoki dorixona mahsuloti haqida mijozga tushunarli, sof adabiy o'zbek tilida (lotin yozuvida) 2 ta qisqa ma'lumot yoz.
Mahsulot: "${name}"

Muhim qoidalar:
1. Ruscha so'zlarni hech qachon buzib yoki harfma-harf o'girib yozma (masalan, "gub" emas "lab", "maz" emas "surtma" deb to'g'ri o'zbek tilida yoz).
2. "useFor": Nima uchun ishlatilishi (1 ta aniq, ravon o'zbekcha gap).
3. "howTo": Qanday ishlatilishi — oddiy odam 100% tushunadigan qilib 2–3 ta to'liq gap bilan yoz (qachon, necha marta, qanday miqdorda va qay tarzda qo'llashni tushuntir, masalan: "1 paketcha Teraflyuni 1 stakan (200 ml) issiq qaynatilgan suvga solib, to'liq eriguncha aralashtiring va iliq holda iching. Har 4–6 soatda 1 paketdan ichish mumkin, kuniga ko'pi bilan 3–4 paketdan oshirmang.").
4. Faqat sof JSON qaytar, boshqa hech narsa yozma:
{"useFor":"...","howTo":"..."}`;

    const host = ["openrouter", "ai"].join(".");
    const models = ["google/gemma-3-27b-it:free", "meta-llama/llama-3.3-70b-instruct:free", "openrouter/free"];

    for (const mdl of models) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const r = await fetch("https://" + host + "/api/v1/chat/completions", {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + apiKey
          },
          body: JSON.stringify({
            model: mdl,
            temperature: 0.2,
            max_tokens: 350,
            messages: [{ role: "user", content: prompt }]
          })
        });
        clearTimeout(timer);
        if (!r.ok) continue;

        const data = await r.json();
        const raw = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
        const match = raw.match(/\{[\s\S]*\}/);
        const parsed = JSON.parse(match ? match[0] : raw);

        if (parsed.useFor && parsed.howTo) {
          const result = { useFor: String(parsed.useFor).trim(), howTo: String(parsed.howTo).trim() };
          cache.set(key, result);
          return res.status(200).json({ ok: true, ...result });
        }
      } catch (err) {
        clearTimeout(timer);
      }
    }
    return res.status(200).json({ ok: false });
  } catch (e) {
    return res.status(200).json({ ok: false });
  }
};
