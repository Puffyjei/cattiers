module.exports = async function handler(req, res) {
  const uuid = typeof req.query.uuid === "string"
    ? req.query.uuid.replace(/-/g, "").toLowerCase()
    : "";

  if (!/^[0-9a-f]{32}$/.test(uuid)) {
    return res.status(400).json({ error: "Invalid Minecraft UUID" });
  }

  try {
    const response = await fetch(
      `https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`,
      { headers: { "Accept": "application/json" } }
    );

    if (!response.ok) {
      return res.status(response.status === 404 ? 404 : 502)
        .json({ error: "Minecraft profile could not be loaded" });
    }

    const profile = await response.json();
    const property = Array.isArray(profile.properties)
      ? profile.properties.find(item => item.name === "textures")
      : null;

    if (!property || !property.value) {
      return res.status(404).json({ error: "No skin texture was found" });
    }

    const decoded = JSON.parse(Buffer.from(property.value, "base64").toString("utf8"));
    const skinUrl = decoded && decoded.textures && decoded.textures.SKIN
      ? decoded.textures.SKIN.url
      : null;

    if (!skinUrl || !skinUrl.startsWith("http://textures.minecraft.net/texture/") &&
        !skinUrl.startsWith("https://textures.minecraft.net/texture/")) {
      return res.status(404).json({ error: "Minecraft profile has no skin texture" });
    }

    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    return res.status(200).json({ skinUrl });
  } catch (error) {
    console.error("CATTIERS skin texture lookup failed:", error);
    return res.status(502).json({ error: "Could not retrieve Minecraft skin texture" });
  }
};
