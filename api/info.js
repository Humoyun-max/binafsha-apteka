const cache = new Map();

module.exports = async function handler(req, res) {
  const name = String((req.query && req.query.name) || "").trim();
  if (!name) return res.status(400).json({ ok: false });

  const key = name.toLowerCase();
  if (cache.has(key)) return res.status(200).json({ ok: true, ...cache.get(key) });

  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return res.status(200).json({ ok: false, err: "NO_KEY" });

  try {
    const prompt = `Sen tajribali farmatsevtsan. Quyidagi dori yoki dorixona mahsuloti uchun o'zbek tilida (lotin yozuvida) juda qisqa, aniq va tushunarli 2 ta ma'lumot ber.
Mahsulot: "${name}"

Qoidalar:
1. "useFor": Nima uchun ishlatilishi (1 ta qisqa gap).
2. "howTo": Qanday ishlatilishi — aniq misol bilan (masalan: "1 paketcha Teraflyuni 1 stakan issiq suvda eritib iching (har 4–6 soatda, kuniga ko'pi bilan 3–4 ta)." yoki "Kattalarga 1 tabletkadan kuniga 2–3 marta ovqatdan keyin suv bilan ichiladi.").
3. Faqat sof JSON qaytar, boshqa hech narsa yozma:
{"useFor":"...","howTo":"..."}`;

    const isExpress = apiKey.startsWith("AQ.");
    const host = isExpress
      ? ["aiplatform", "googleapis", "com"].join(".")
      : ["generativelanguage", "googleapis", "com"].join(".");
    const path = isExpress
      ? "/v1beta1/publishers/google/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(apiKey)
      : "/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(apiKey);

    const r = await fetch("https://" + host + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" }
      })
    });

    const txt = await r.text();
    if (!txt) return res.status(200).json({ ok: false, status: r.status, err: "EMPTY_BODY" });

    const data = JSON.parse(txt);
    if (!r.ok) return res.status(200).json({ ok: false, status: r.status, err: data });

    const raw = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text) || "";
    const clean = raw.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean);

    if (parsed.useFor && parsed.howTo) {
      const result = { useFor: String(parsed.useFor), howTo: String(parsed.howTo) };
      cache.set(key, result);
      return res.status(200).json({ ok: true, ...result });
    }
    return res.status(200).json({ ok: false, raw: clean });
  } catch (e) {
    return res.status(200).json({ ok: false, err: String(e) });
  }
};
