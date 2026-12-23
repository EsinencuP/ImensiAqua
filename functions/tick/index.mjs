// Neon Function called by a schedule trigger every 15 minutes. All work happens in the site's /api/tick.
export default {
  async fetch(request) {
    // Neon strips this header from outside requests.
    if (!request.headers.get("x-neon-trigger-invocation-id")) return new Response(null, { status: 401 });
    const response = await fetch(process.env.TICK_URL, {
      method: "POST", headers: { Authorization: `Bearer ${process.env.TICK_SECRET}` }, signal: AbortSignal.timeout(70_000),
    });
    console.log(`tick ${response.status} ${await response.text()}`);
    return new Response(null, { status: response.ok ? 200 : 502 });
  },
};
