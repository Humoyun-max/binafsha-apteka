export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false });
  }
  const { name, phone, msg } = req.body || {};
  const cleanName = String(name || "").trim();
  const cleanPhone = String(phone || "").trim();
  const cleanMsg = String(msg || "").trim();

  if (cleanName.length < 2 || cleanPhone.length < 9 || cleanMsg.length < 3) {
    return res.status(400).json({ ok: false });
  }

  const token = process.env.GH_ISSUE_TOKEN;
  if (!token) {
    return res.status(500).json({ ok: false });
  }

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = `👤 <b>Ism:</b> ${esc(cleanName)}\n📞 <b>Telefon raqam:</b> ${esc(cleanPhone)}\n💬 <b>Xati:</b> ${esc(cleanMsg)}`;
  const url = "https://api.github." + "com/repos/Humoyun-max/binafsha-apteka/issues";
  const ghRes = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "binafsha-apteka"
    },
    body: JSON.stringify({
      title: `Kamchilik: ${cleanName}`,
      body,
      labels: ["kamchilik"]
    })
  });

  if (!ghRes.ok) {
    return res.status(502).json({ ok: false });
  }
  return res.status(200).json({ ok: true });
}
