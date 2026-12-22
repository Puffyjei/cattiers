module.exports = async function handler(req, res) {
  const username = typeof req.query.username === "string" ? req.query.username.trim() : "";
  if (!/^[A-Za-z0-9_]{1,16}$/.test(username)) {
    return res.status(400).send("Invalid Minecraft username");
  }

  try {
    // Resolve the current Mojang profile first, then render its exact skin hash.
    const lookup = await fetch(
      `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`,
      { headers: { "Accept": "application/json" }, cache: "no-store" }
    );
    if (!lookup.ok) {
      return res.status(lookup.status === 404 ? 404 : 502).send("Minecraft profile could not be found");
    }

    const player = await lookup.json();
    const uuid = String(player.id || "").replace(/-/g, "").toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(uuid)) {
      return res.status(502).send("Mojang returned an invalid player UUID");
    }

    const profileResponse = await fetch(
      `https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`,
      { headers: { "Accept": "application/json" }, cache: "no-store" }
    );
    if (!profileResponse.ok) {
      return res.status(502).send("Could not load the current Minecraft skin");
    }

    const profile = await profileResponse.json();
    const property = Array.isArray(profile.properties)
      ? profile.properties.find(item => item.name === "textures")
      : null;
    if (!property || !property.value) {
      return res.status(404).send("No Minecraft skin texture was found");
    }

    const decoded = JSON.parse(Buffer.from(property.value, "base64").toString("utf8"));
    const skinUrl = decoded?.textures?.SKIN?.url || "";
    // Accept Mojang texture URLs with either HTTP scheme and optional URL suffixes.
    let textureHash = "";
    try {
      const parsedSkinUrl = new URL(skinUrl);
      if (parsedSkinUrl.hostname.toLowerCase() === "textures.minecraft.net") {
        const textureMatch = parsedSkinUrl.pathname.match(/^\/texture\/([0-9a-f]{64})\/?$/i);
        textureHash = textureMatch?.[1] || "";
      }
    } catch {}
    if (!textureHash) {
      console.error("Mojang returned an unexpected skin URL format:", skinUrl);
      return res.status(404).send("The Minecraft profile has no valid skin texture");
    }

    // Crafty caches by immutable texture hash, so each new skin gets a new render.
    const upstream = await fetch(`https://render.crafty.gg/3d/bust/${textureHash}`, {
      cache: "no-store",
      headers: {
        "Accept": "image/avif,image/webp,image/png,image/*,*/*;q=0.8",
        "User-Agent": "CATTIERS/1.0 (+https://cattiers.vercel.app)"
      }
    });
    if (!upstream.ok) {
      console.error("Crafty returned HTTP", upstream.status, "for texture", textureHash);
      return res.status(502).send("Crafty skin renderer is unavailable");
    }

    const image = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get("content-type") || "image/webp";
    if (!contentType.startsWith("image/")) {
      return res.status(502).send("Crafty did not return an image");
    }

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(image);
  } catch (error) {
    console.error("CATTIERS current skin bust error:", error);
    return res.status(502).send("Could not retrieve the current Minecraft skin");
  }
};
