module.exports = async function handler(req, res) {
  const username = typeof req.query.username === "string" ? req.query.username : "";

  if (!/^[A-Za-z0-9_]{1,16}$/.test(username)) {
    return res.status(400).send("Invalid Minecraft username");
  }

  try {
    // Use Crafty's documented default bust endpoint. The direct URL works
    // without query parameters, so do not append width, height or size here.
    const upstream = await fetch(
      `https://render.crafty.gg/3d/bust/${encodeURIComponent(username)}`,
      {
        headers: {
          "Accept": "image/avif,image/webp,image/png,image/*,*/*;q=0.8",
          "User-Agent": "CATTIERS/1.0 (+https://cattiers.vercel.app)"
        }
      }
    );

    if (!upstream.ok) {
      console.error("Crafty returned HTTP", upstream.status, "for", username);
      return res.status(502).send(`Crafty upstream returned HTTP ${upstream.status}`);
    }

    const image = Buffer.from(await upstream.arrayBuffer());
    const contentType = upstream.headers.get("content-type") || "image/webp";
    if (!contentType.startsWith("image/")) {
      console.error("Crafty returned non-image content:", contentType);
      return res.status(502).send("Crafty did not return an image");
    }

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(image);
  } catch (error) {
    console.error("CATTIERS bust proxy error:", error);
    return res.status(502).send("Could not retrieve player bust");
  }
};
