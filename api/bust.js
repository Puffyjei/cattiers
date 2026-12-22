const crypto = require("crypto");

module.exports = async function handler(req, res) {
  const username = typeof req.query.username === "string" ? req.query.username.trim() : "";
  if (!/^[A-Za-z0-9_]{1,16}$/.test(username)) {
    return res.status(400).send("Invalid Minecraft username");
  }

  try {
    // Resolve the stable Minecraft UUID, then use NameMC's currently displayed skin.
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

    const nameMcResponse = await fetch(`https://namemc.com/profile/${uuid}`, {
      headers: {
        "Accept": "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; CATTIERS/1.0; +https://cattiers.vercel.app)"
      },
      cache: "no-store"
    });
    if (!nameMcResponse.ok) {
      console.error("NameMC profile request failed:", nameMcResponse.status, uuid);
      return res.status(502).send("NameMC profile could not be loaded");
    }

    const html = await nameMcResponse.text();

    // Prefer the active skin viewer hash, not older skins shown in the profile history.
    const activeViewer = html.match(/data-skin-hash=["']([0-9a-f]{16})["']/i);
    const activeRender = html.match(/render\.namemc\.com\/skin\/3d\/body\.png\?[^"'<>]*?skin=([0-9a-f]{16})/i);
    const skinId = activeViewer?.[1] || activeRender?.[1];
    if (!skinId) {
      console.error("Could not find the active NameMC skin hash for", uuid);
      return res.status(502).send("NameMC did not expose the active skin texture");
    }

    // NameMC stores its skin PNGs under a path derived from the 16-character skin ID.
    const textureUrl = `https://texture.namemc.com/${skinId.slice(0, 2)}/${skinId.slice(2, 4)}/${skinId}.png`;
    const textureResponse = await fetch(textureUrl, {
      headers: { "Accept": "image/png,image/*" },
      cache: "no-store"
    });
    if (!textureResponse.ok) {
      console.error("NameMC texture request failed:", textureResponse.status, skinId);
      return res.status(502).send("NameMC skin texture could not be downloaded");
    }

    const textureBytes = Buffer.from(await textureResponse.arrayBuffer());
    if (!textureBytes.length || textureBytes.length > 2_000_000) {
      return res.status(502).send("NameMC returned an invalid skin texture");
    }

    // Crafty accepts the SHA-256 content hash of the original Minecraft skin PNG.
    const textureHash = crypto.createHash("sha256").update(textureBytes).digest("hex");
    const upstream = await fetch(`https://render.crafty.gg/3d/bust/${textureHash}`, {
      headers: {
        "Accept": "image/avif,image/webp,image/png,image/*,*/*;q=0.8",
        "User-Agent": "CATTIERS/1.0 (+https://cattiers.vercel.app)"
      },
      cache: "no-store"
    });
    if (!upstream.ok) {
      console.error("Crafty returned HTTP", upstream.status, "for NameMC skin", skinId);
      return res.status(502).send("Crafty could not render the NameMC skin texture");
    }

    const image = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get("content-type") || "image/webp";
    if (!contentType.startsWith("image/")) {
      return res.status(502).send("Crafty did not return an image");
    }

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(image);
  } catch (error) {
    console.error("CATTIERS NameMC skin bust error:", error);
    return res.status(502).send("Could not retrieve the current NameMC skin");
  }
};
