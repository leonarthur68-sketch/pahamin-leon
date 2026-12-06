module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: { message: "Method not allowed" } });
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({ error: { message: "GEMINI_API_KEY belum diatur di Vercel." } });
  }

  try {
    const parsed = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    parsed.generationConfig = {
      ...(parsed.generationConfig || {}),
      thinkingConfig: { thinkingBudget: 0 }
    };

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify(parsed)
      }
    );

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (err) {
    return res.status(500).json({ error: { message: err.message } });
  }
};
