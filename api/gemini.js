module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: { message: "Method not allowed" } });
  }

  // Kumpulkan semua API Key yang tersedia (utama + cadangan)
  const apiKeys = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GEMINI_API_KEY_4,
    process.env.GEMINI_API_KEY_5
  ]
    .map((k) => (k || "").trim())
    .filter(Boolean);

  if (apiKeys.length === 0) {
    return res.status(500).json({ error: { message: "GEMINI_API_KEY belum diatur di Vercel." } });
  }

  // Acak urutan key agar beban terbagi rata saat diakses banyak pengguna
  const shuffledKeys = [...apiKeys].sort(() => Math.random() - 0.5);

  // Tiap model punya kuota limit per menit (RPM) yang terpisah
  const candidateModels = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash"
  ];

  const callGemini = async (modelName, apiKey, bodyObj) => {
    const cleanModel = modelName.replace(/^models\//, "");
    const payload = JSON.parse(JSON.stringify(bodyObj));
    if (/2\.5|3/.test(cleanModel)) {
      payload.generationConfig = {
        ...(payload.generationConfig || {}),
        thinkingConfig: { thinkingBudget: 0 }
      };
    }

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify(payload)
      }
    );
    const data = await resp.json().catch(() => ({}));
    return { status: resp.status, data };
  };

  try {
    const parsed = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    let lastResult = { status: 429, data: { error: { message: "Kuota API sedang penuh, mencoba ulang..." } } };
    let attempts = 0;

    for (const key of shuffledKeys) {
      for (const model of candidateModels) {
        if (attempts >= 6) break;
        attempts++;

        const result = await callGemini(model, key, parsed);
        if (result.status === 200) {
          return res.status(200).json(result.data);
        }
        lastResult = result;

        // Jika error bukan limit (429/503) dan bukan model tidak ditemukan (404), langsung kembalikan
        if (result.status !== 429 && result.status !== 404 && result.status !== 503) {
          console.error("Gemini API Error:", result.status, JSON.stringify(result.data));
          return res.status(result.status).json(result.data);
        }
      }
    }

    console.error("Gemini API Rate Limit:", lastResult.status, JSON.stringify(lastResult.data));
    return res.status(lastResult.status).json(lastResult.data);
  } catch (err) {
    console.error("Server Error:", err.message);
    return res.status(500).json({ error: { message: err.message } });
  }
};
