module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: { message: "Method not allowed" } });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: { message: "GEMINI_API_KEY belum diatur di Vercel." } });
  }

  const callModel = async (modelName, bodyObj, useThinkingBudget) => {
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

    let result = await callModel("gemini-2.5-flash", parsed, true);

    if (result.status === 404) {
      const listResp = await fetch("https://generativelanguage.googleapis.com/v1beta/models", {
        headers: { "x-goog-api-key": apiKey }
      });
      const listData = await listResp.json().catch(() => ({}));
      const validModels = (listData.models || []).filter(
        (m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent")
      );

      const picked =
        validModels.find((m) => /gemini-3.*flash/i.test(m.name)) ||
        validModels.find((m) => /gemini-2\.5.*flash/i.test(m.name)) ||
        validModels.find((m) => /flash/i.test(m.name)) ||
        validModels[0];

      if (picked) {
        const useBudget = /2\.5|3/.test(picked.name);
        result = await callModel(picked.name, parsed, useBudget);
        if (result.status === 400 && useBudget) {
          result = await callModel(picked.name, parsed, false);
        }
      }
    }

    if (result.status >= 400) {
      console.error("Gemini API Error:", result.status, JSON.stringify(result.data));
    }

    return res.status(result.status).json(result.data);
  } catch (err) {
    console.error("Server Error:", err.message);
    return res.status(500).json({ error: { message: err.message } });
  }
};
