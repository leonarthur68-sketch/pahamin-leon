let cachedModels = null;
let cacheTimestamp = 0;

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: { message: "Method not allowed" } });
  }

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

  const shuffledKeys = [...apiKeys].sort(() => Math.random() - 0.5);

  // Deteksi otomatis daftar model Gemini Flash aktif di akun ini (cache 10 menit)
  const getActiveFlashModels = async (key) => {
    if (cachedModels && Date.now() - cacheTimestamp < 10 * 60 * 1000) {
      return cachedModels;
    }
    try {
      const listResp = await fetch("https://generativelanguage.googleapis.com/v1beta/models", {
        headers: { "x-goog-api-key": key }
      });
      const listData = await listResp.json().catch(() => ({}));
      const valid = (listData.models || [])
        .filter(
          (m) =>
            Array.isArray(m.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes("generateContent") &&
            /gemini/i.test(m.name) &&
            !/embedding|imagen|veo|tts|audio|robotics|computer-use|deep-research/i.test(m.name)
        )
        .map((m) => m.name.replace(/^models\//, ""));

      const flashModels = valid.filter((n) => /flash/i.test(n));
      flashModels.sort((a, b) => {
        const score = (name) => {
          if (/gemini-3.*flash-lite/i.test(name)) return 2;
          if (/gemini-3.*flash/i.test(name)) return 1;
          if (/gemini-flash-latest/i.test(name)) return 3;
          if (/gemini-2\.5-flash-lite/i.test(name)) return 5;
          if (/gemini-2\.5-flash/i.test(name)) return 4;
          return 6;
        };
        return score(a) - score(b);
      });

      const resultList = flashModels.length > 0 ? flashModels : valid;
      if (resultList.length > 0) {
        cachedModels = resultList;
        cacheTimestamp = Date.now();
        return resultList;
      }
    } catch (e) {
      console.error("Model list error:", e.message);
    }
    return ["gemini-flash-latest", "gemini-2.5-flash"];
  };

  const callGemini = async (modelName, apiKey, bodyObj, useThinkingBudget) => {
    const cleanModel = modelName.replace(/^models\//, "");
    const payload = JSON.parse(JSON.stringify(bodyObj));
    if (useThinkingBudget) {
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
    const candidateModels = await getActiveFlashModels(shuffledKeys[0]);

    let lastResult = { status: 429, data: { error: { message: "Kuota API sedang penuh, mencoba ulang..." } } };
    let attempts = 0;

    for (const key of shuffledKeys) {
      for (const model of candidateModels) {
        if (attempts >= 8) break;
        attempts++;

        let result = await callGemini(model, key, parsed, true);
        if (result.status === 400) {
          result = await callGemini(model, key, parsed, false);
        }

        if (result.status === 200) {
          return res.status(200).json(result.data);
        }
        lastResult = result;

        if (result.status !== 429 && result.status !== 404 && result.status !== 503) {
          console.error(`Gemini API Error (${model}):`, result.status, JSON.stringify(result.data));
          return res.status(result.status).json(result.data);
        }
      }
    }

    console.error("Gemini API Fallback Exhausted:", lastResult.status, JSON.stringify(lastResult.data));
    return res.status(lastResult.status).json(lastResult.data);
  } catch (err) {
    console.error("Server Error:", err.message);
    return res.status(500).json({ error: { message: err.message } });
  }
};
