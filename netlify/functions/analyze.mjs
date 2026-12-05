const MODEL = "gemini-3.8-flash";
const MAX_BODY = 12_000_000;
const MAX_IMAGES = 8;

export default async (request) => {
  if (request.method !== "POST") return json({ error: "طريقة الطلب غير مسموحة." }, 405);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json({ error: "لم يضبط مسؤول الموقع مفتاح Gemini بعد." }, 503);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: "حجم الصور كبير جداً. جرّب صوراً أقل أو أصغر." }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "تعذّر قراءة البيانات المرسلة." }, 400);
  }

  const requiredCode = process.env.SITE_ACCESS_CODE;
  if (requiredCode && body.accessCode !== requiredCode) return json({ error: "رمز الدخول غير صحيح." }, 401);
  if (!Array.isArray(body.images) || body.images.length < 1 || body.images.length > MAX_IMAGES) {
    return json({ error: "ارفع من صورة واحدة إلى 8 صور في المرة الواحدة." }, 400);
  }
  if (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 12_000) {
    return json({ error: "تعليمات التحليل غير صالحة." }, 400);
  }

  const parts = [];
  for (const item of body.images) {
    const data = item?.source?.data;
    const mimeType = item?.source?.media_type;
    if (item?.type !== "image" || !["image/jpeg", "image/png", "image/webp"].includes(mimeType) ||
        typeof data !== "string" || data.length > 8_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      return json({ error: "إحدى الصور غير صالحة أو حجمها كبير." }, 400);
    }
    parts.push({ inlineData: { mimeType, data } });
  }
  parts.push({ text: body.prompt });

  try {
    const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 2200, responseMimeType: "application/json" }
      })
    });
    const result = await upstream.json();
    if (!upstream.ok) {
      const upstreamMessage = result?.error?.message || "تعذّر الاتصال بخدمة Gemini.";
      if (upstream.status === 429) return json({ error: "تم بلوغ حد الاستخدام المجاني مؤقتاً. انتظر حتى تتجدد الحصة ثم حاول مجدداً." }, 429);
      if (upstream.status === 400 || upstream.status === 404) return json({ error: "رفضت خدمة Gemini الطلب. تحقق من المفتاح أو إعدادات النموذج." }, upstream.status);
      return json({ error: upstreamMessage }, upstream.status >= 500 ? 502 : upstream.status);
    }
    const text = (result?.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("\n").trim();
    if (!text) return json({ error: "لم يُرجع Gemini نصاً. جرّب صوراً أوضح." }, 502);
    return json({ text });
  } catch {
    return json({ error: "حدث خطأ في الاتصال بالخادم. حاول مرة أخرى." }, 502);
  }
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}
