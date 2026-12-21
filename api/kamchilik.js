export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false });
  }
  const { name, phone, msg, image } = req.body || {};
  const cleanName = String(name || "").trim();
  const cleanPhone = String(phone || "").trim();
  const cleanMsg = String(msg || "").trim();

  if (cleanName.length < 2 || cleanPhone.length < 9 || (cleanMsg.length < 3 && !image)) {
    return res.status(400).json({ ok: false });
  }

  const token = process.env.GH_ISSUE_TOKEN;
  if (!token) {
    return res.status(500).json({ ok: false });
  }

  const ghHeaders = {
    Authorization: `Bearer ${token}`,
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
      const putUrl = "https://api.github." + "com/repos/Humoyun-max/binafsha-apteka/contents/" + filePath;
      const putRes = await fetch(putUrl, {
        method: "PUT",
        headers: ghHeaders,
        body: JSON.stringify({
          message: `Kamchilik rasmi: ${cleanName}`,
          content: m[2]
        })
      });
      if (putRes.ok) {
        const putData = await putRes.json();
        imgUrl = (putData && putData.content && putData.content.download_url) || "";
      }
    }
  }

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let body = `👤 <b>Ism:</b> ${esc(cleanName)}\n📞 <b>Telefon raqam:</b> ${esc(cleanPhone)}\n💬 <b>Xati:</b> ${esc(cleanMsg || "(faqat rasm)")}`;
  if (imgUrl) {
    body += `\n🖼️ <b>Rasm:</b> ${imgUrl}`;
  }

  const issueUrl = "https://api.github." + "com/repos/Humoyun-max/binafsha-apteka/issues";
  const ghRes = await fetch(issueUrl, {
    method: "POST",
    headers: ghHeaders,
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
