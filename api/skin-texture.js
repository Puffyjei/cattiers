module.exports = async function handler(req, res) {
  const rawUuid = typeof req.query.uuid === "string" ? req.query.uuid : "";
  const username = typeof req.query.username === "string" ? req.query.username.trim() : "";
  let uuid = rawUuid.replace(/-/g, "").toLowerCase();

  try {
    if (!uuid && /^[A-Za-z0-9_]{1,16}$/.test(username)) {
      const lookup = await fetch(
        `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`,
        { headers: { "Accept": "application/json" } }
      );
      if (!lookup.ok) {
        return res.status(lookup.status === 404 ? 404 : 502)
          .json({ error: "Minecraft profile could not be found" });
      }
      const profile = await lookup.json();
      uuid = String(profile.id || "").replace(/-/g, "").toLowerCase();
    }

    if (!/^[0-9a-f]{32}$/.test(uuid)) {
      return res.status(400).json({ error: "Provide a valid Minecraft UUID or username" });
    }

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
    if (!skinUrl || !/^https?:\/\/textures\.minecraft\.net\/texture\//.test(skinUrl)) {
      return res.status(404).json({ error: "Minecraft profile has no skin texture" });
    }

    const slim = decoded.textures.SKIN.metadata?.model === "slim";
    const body = { skinUrl, slim };

    // Con ?embed=1 mandamos también el PNG, así el navegador no depende de CORS.
    if (req.query.embed === "1") {
      const png = await fetch(skinUrl.replace(/^http:/, "https:"));
      if (!png.ok) {
        return res.status(502).json({ error: "Could not download the skin" });
      }
      body.texture = "data:image/png;base64," + Buffer.from(await png.arrayBuffer()).toString("base64");
    }

    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
    return res.status(200).json(body);
  } catch (error) {
    console.error("CATTIERS skin texture lookup failed:", error);
    return res.status(502).json({ error: "Could not retrieve Minecraft skin texture" });
  }
};
