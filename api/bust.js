module.exports = async function handler(req, res) {
  const username = typeof req.query.username === "string" ? req.query.username : "";

  // Only accept valid Minecraft usernames; never accept arbitrary URLs.
  if (!/^[A-Za-z0-9_]{1,16}$/.test(username)) {
    return res.status(400).send("Invalid Minecraft username");
  }

  try {
    const upstream = await fetch(
      `https://render.crafty.gg/3d/bust/${encodeURIComponent(username)}?size=128`
    );

    if (!upstream.ok) {
      return res.status(upstream.status).send("Crafty skin render unavailable");
    }

    const image = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "image/webp");
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    return res.status(200).send(image);
  } catch (error) {
    console.error("CATTIERS bust proxy error:", error);
    return res.status(502).send("Could not retrieve player bust");
  }
};
